import sqlite3
import json
import os
import threading
from datetime import datetime
import base64

from cryptography.fernet import Fernet, InvalidToken
from backend_common import settings

DATABASE_FILE = os.getenv("SPOOFGUARD_DB_FILE", settings.SPOOFGUARD_DB_FILE)
LEGACY_JSON_FILE = os.getenv("SPOOFGUARD_STORAGE_FILE", settings.SPOOFGUARD_STORAGE_FILE)
LEGACY_AUDIT_FILE = os.getenv("SPOOFGUARD_AUDIT_LOG_FILE", settings.SPOOFGUARD_AUDIT_LOG_FILE)

db_lock = threading.Lock()

_cipher: Fernet | None = None
_raw_key = settings.SPOOFGUARD_DATA_ENCRYPTION_KEY.strip()
if _raw_key:
    try:
        normalized_key = _raw_key.encode("utf-8")
        # Support plain secret by deriving deterministic Fernet-safe key.
        if len(normalized_key) != 44:
            normalized_key = base64.urlsafe_b64encode(normalized_key.ljust(32, b"0")[:32])
        _cipher = Fernet(normalized_key)
    except Exception as exc:
        print(f"Encryption key invalid; falling back to plaintext storage: {exc}")
        _cipher = None


def _encrypt_image_data(image_data: str) -> str:
    if not _cipher:
        return image_data
    return _cipher.encrypt(image_data.encode("utf-8")).decode("utf-8")


def _decrypt_image_data(image_data: str) -> str:
    if not _cipher:
        return image_data
    try:
        return _cipher.decrypt(image_data.encode("utf-8")).decode("utf-8")
    except (InvalidToken, ValueError):
        # Backward compatibility: plaintext rows from older versions.
        return image_data

def get_connection():
    # check_same_thread=False is needed if we share across FastAPI workers, 
    # but we will use connection pooling or local connections.
    conn = sqlite3.connect(DATABASE_FILE, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    # FIX 1: Enable foreign key enforcement — SQLite does NOT enforce FK by default
    # Without this, ON DELETE CASCADE on facial_captures never fires
    conn.execute("PRAGMA foreign_keys = ON")
    # FIX 2: WAL mode for better concurrent read/write performance
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 5000")
    return conn

def init_db():
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        # Create Users table
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_name TEXT UNIQUE NOT NULL COLLATE NOCASE,
            registered_at TEXT NOT NULL
        )
        ''')
        
        # Create Facial Captures table
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS facial_captures (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            challenge_type TEXT NOT NULL,
            image_data TEXT NOT NULL,
            captured_at TEXT,
            frame_index INTEGER DEFAULT 0,
            quality_score REAL DEFAULT 0,
            FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
        )
        ''')
        
        # Create Audit Logs table
        cursor.execute('''
        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            user_name TEXT NOT NULL,
            event_type TEXT NOT NULL,
            status TEXT NOT NULL,
            details TEXT
        )
        ''')
        conn.commit()

        cursor.execute("PRAGMA table_info(facial_captures)")
        existing_columns = {row["name"] for row in cursor.fetchall()}
        migrations = {
            "captured_at": "ALTER TABLE facial_captures ADD COLUMN captured_at TEXT",
            "frame_index": "ALTER TABLE facial_captures ADD COLUMN frame_index INTEGER DEFAULT 0",
            "quality_score": "ALTER TABLE facial_captures ADD COLUMN quality_score REAL DEFAULT 0",
        }
        for column, statement in migrations.items():
            if column not in existing_columns:
                cursor.execute(statement)
        conn.commit()

        # FIX 3: Add indexes for faster lookups
        cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_users_user_name ON users(user_name)
        ''')
        cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_facial_captures_user_id ON facial_captures(user_id)
        ''')
        cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_facial_captures_user_challenge ON facial_captures(user_id, challenge_type)
        ''')
        cursor.execute('''
        CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(timestamp)
        ''')
        
        conn.commit()
        conn.close()

def migrate_legacy_data():
    """Migrate JSON to SQLite if JSON exists and DB is empty"""
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        
        # Check if users exist
        cursor.execute('SELECT COUNT(*) FROM users')
        if cursor.fetchone()[0] == 0:
            if os.path.exists(LEGACY_JSON_FILE):
                try:
                    with open(LEGACY_JSON_FILE, 'r') as f:
                        data = json.load(f)
                        for user_name, user_info in data.items():
                            cursor.execute('INSERT INTO users (user_name, registered_at) VALUES (?, ?)', 
                                         (user_name, user_info.get('registered_at', datetime.utcnow().isoformat())))
                            user_id = cursor.lastrowid
                            
                            for index, capture in enumerate(user_info.get('facial_captures', [])):
                                cursor.execute('''
                                    INSERT INTO facial_captures
                                    (user_id, challenge_type, image_data, captured_at, frame_index, quality_score)
                                    VALUES (?, ?, ?, ?, ?, ?)
                                ''', (
                                    user_id,
                                    capture.get('challenge_type'),
                                    _encrypt_image_data(capture.get('image_data', '')),
                                    capture.get('captured_at'),
                                    capture.get('frame_index', index),
                                    capture.get('quality_score', 0),
                                ))
                    print(f"Migrated {len(data)} users from JSON to SQLite")
                except Exception as e:
                    print(f"Failed to migrate users: {e}")
            
            if os.path.exists(LEGACY_AUDIT_FILE):
                try:
                    with open(LEGACY_AUDIT_FILE, 'r') as f:
                        logs = json.load(f)
                        for log in logs:
                            cursor.execute('''INSERT INTO audit_logs (timestamp, user_name, event_type, status, details) 
                                            VALUES (?, ?, ?, ?, ?)''', 
                                         (log.get('timestamp'), log.get('user_name'), log.get('event_type'), log.get('status'), log.get('details')))
                    print(f"Migrated {len(logs)} audit logs from JSON to SQLite")
                except Exception as e:
                    print(f"Failed to migrate audit logs: {e}")
        
        conn.commit()
        conn.close()

# User Management Functions
def add_user(user_name: str, captures: list):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        try:
            cursor.execute('INSERT INTO users (user_name, registered_at) VALUES (?, ?)', 
                         (user_name, datetime.utcnow().isoformat()))
            user_id = cursor.lastrowid
            
            for index, capture in enumerate(captures):
                cursor.execute('''
                    INSERT INTO facial_captures
                    (user_id, challenge_type, image_data, captured_at, frame_index, quality_score)
                    VALUES (?, ?, ?, ?, ?, ?)
                ''', (
                    user_id,
                    capture['challenge_type'],
                    _encrypt_image_data(capture['image_data']),
                    capture.get('captured_at'),
                    capture.get('frame_index', index),
                    capture.get('quality_score', 0),
                ))
            conn.commit()
            return True
        except sqlite3.IntegrityError:
            # FIX 4: Rollback on integrity error to prevent partial writes
            conn.rollback()
            return False
        except Exception as e:
            conn.rollback()
            print(f"add_user error: {e}")
            return False
        finally:
            conn.close()

def get_user_captures(user_name: str):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT fc.challenge_type, fc.image_data, fc.captured_at, fc.frame_index, fc.quality_score
        FROM facial_captures fc
        JOIN users u ON u.id = fc.user_id
        WHERE u.user_name = ? COLLATE NOCASE
        ORDER BY fc.challenge_type, fc.frame_index, fc.id
    ''', (user_name,))
    
    rows = cursor.fetchall()
    conn.close()
    
    if not rows:
        return None
    
    return [
        {
            "challenge_type": row["challenge_type"],
            "image_data": _decrypt_image_data(row["image_data"]),
            "captured_at": row["captured_at"],
            "frame_index": row["frame_index"],
            "quality_score": row["quality_score"],
        }
        for row in rows
    ]

def get_all_users():
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT
            u.user_name,
            u.registered_at,
            COUNT(fc.id) AS captures_count,
            MIN(fc.image_data) AS preview_image_data
        FROM users u
        LEFT JOIN facial_captures fc ON fc.user_id = u.id
        GROUP BY u.id, u.user_name, u.registered_at
        ORDER BY u.registered_at DESC
    ''')
    rows = cursor.fetchall()
    conn.close()
    return [
        {
            "user_name": row["user_name"],
            "registered_at": row["registered_at"],
            "captures_count": int(row["captures_count"] or 0),
            "preview_image_data": _decrypt_image_data(row["preview_image_data"]) if row["preview_image_data"] else None,
        }
        for row in rows
    ]

def delete_user(user_name: str):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        # PRAGMA foreign_keys=ON means facial_captures cascade-delete automatically
        cursor.execute('DELETE FROM users WHERE user_name = ? COLLATE NOCASE', (user_name,))
        deleted = cursor.rowcount > 0
        conn.commit()
        conn.close()
        return deleted

# Audit Logging
def log_audit_event(user_name: str, event_type: str, status: str, details: str = ""):
    with db_lock:
        conn = get_connection()
        cursor = conn.cursor()
        cursor.execute('''
            INSERT INTO audit_logs (timestamp, user_name, event_type, status, details) 
            VALUES (?, ?, ?, ?, ?)
        ''', (datetime.utcnow().isoformat(), user_name, event_type, status, details))
        conn.commit()
        conn.close()

def get_audit_logs(limit: int = 100):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute('''
        SELECT timestamp, user_name, event_type, status, details 
        FROM audit_logs 
        ORDER BY id DESC LIMIT ?
    ''', (limit,))
    rows = cursor.fetchall()
    conn.close()
    return [dict(row) for row in rows]

# Initialize on import
init_db()
migrate_legacy_data()
