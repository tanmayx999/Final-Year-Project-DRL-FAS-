import os
import time
import random
from collections import defaultdict
from threading import Lock
from datetime import datetime, timedelta, timezone

import jwt
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

try:
    import redis
except Exception:
    redis = None

DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:8080",
    "http://localhost:8081",
    "http://localhost:8082",
    "http://localhost:8083",
    "http://127.0.0.1:8080",
    "http://127.0.0.1:8081",
    "http://127.0.0.1:8082",
    "http://127.0.0.1:8083",
]

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    SPOOFGUARD_STORAGE_FILE: str = "user_data.json"
    SPOOFGUARD_DB_FILE: str = "spoofguard.db"
    SPOOFGUARD_AUDIT_LOG_FILE: str = "audit_log.json"
    SPOOFGUARD_ADMIN_KEY: str = "changeme-admin-key"
    SPOOFGUARD_ADMIN_USER: str = "admin"
    SPOOFGUARD_ADMIN_PASSWORD: str = "changeme-admin-password"
    SPOOFGUARD_ADMIN_TOKEN_SECRET: str = "change-this-jwt-secret-in-env"
    SPOOFGUARD_ADMIN_TOKEN_TTL_MINUTES: int = 120
    SPOOFGUARD_ALLOWED_ORIGINS: str = ""
    SPOOFGUARD_MAX_IMAGE_BASE64_LENGTH: int = 3_000_000
    SPOOFGUARD_RATE_LIMIT_REQUESTS: int = 30
    SPOOFGUARD_RATE_LIMIT_WINDOW_SECONDS: int = 60
    SPOOFGUARD_RATE_LIMIT_REDIS_URL: str = ""
    OPENAI_API_KEY: str = ""
    SPOOFGUARD_DATA_ENCRYPTION_KEY: str = ""


settings = Settings()

STORAGE_FILE = settings.SPOOFGUARD_STORAGE_FILE
ADMIN_API_KEY = settings.SPOOFGUARD_ADMIN_KEY
MAX_BASE64_IMAGE_LENGTH = settings.SPOOFGUARD_MAX_IMAGE_BASE64_LENGTH
RATE_LIMIT_REQUESTS = settings.SPOOFGUARD_RATE_LIMIT_REQUESTS
RATE_LIMIT_WINDOW_SECONDS = settings.SPOOFGUARD_RATE_LIMIT_WINDOW_SECONDS

# Available challenges for random selection
AVAILABLE_CHALLENGES = [
    "blink",
    "turn-left",
    "turn-right",
    "smile",
    "raise-eyebrows",
    "open-mouth",
    "look-up",
    "look-down",
]

_last_challenge_sequence: tuple[str, ...] | None = None

def get_random_challenges(count: int | None = None) -> list:
    """Get a randomized challenge sequence for the current session request."""
    global _last_challenge_sequence

    if count is None:
        count = random.randint(3, 5)
    target_count = max(3, min(count, min(5, len(AVAILABLE_CHALLENGES))))

    max_attempts = 6
    for _ in range(max_attempts):
        selected = random.sample(AVAILABLE_CHALLENGES, k=target_count)
        sequence = tuple(selected)
        if _last_challenge_sequence != sequence:
            _last_challenge_sequence = sequence
            return selected

    fallback = random.sample(AVAILABLE_CHALLENGES, k=target_count)
    _last_challenge_sequence = tuple(fallback)
    return fallback

def get_allowed_origins():
    raw = settings.SPOOFGUARD_ALLOWED_ORIGINS
    if not raw.strip():
        return DEFAULT_ALLOWED_ORIGINS
    return [origin.strip() for origin in raw.split(",") if origin.strip()]


class InMemoryRateLimiter:
    def __init__(self):
        self._data = defaultdict(list)
        self._lock = Lock()

    def check(self, key: str, limit: int, window_seconds: int) -> bool:
        now = time.time()
        with self._lock:
            history = [ts for ts in self._data[key] if now - ts <= window_seconds]
            allowed = len(history) < limit
            if allowed:
                history.append(now)
            self._data[key] = history
            return allowed


class RedisRateLimiter:
    def __init__(self, redis_url: str):
        if not redis or not redis_url.strip():
            raise RuntimeError("Redis client unavailable or URL missing")
        self.client = redis.from_url(redis_url, decode_responses=True)

    def check(self, key: str, limit: int, window_seconds: int) -> bool:
        now = int(time.time())
        pipeline = self.client.pipeline()
        pipeline.zremrangebyscore(key, 0, now - window_seconds)
        pipeline.zcard(key)
        _, current_count = pipeline.execute()
        if int(current_count) >= limit:
            return False
        member = f"{now}-{random.randint(1000, 9999)}"
        pipeline = self.client.pipeline()
        pipeline.zadd(key, {member: now})
        pipeline.expire(key, window_seconds + 5)
        pipeline.execute()
        return True


def _build_rate_limiter():
    redis_url = settings.SPOOFGUARD_RATE_LIMIT_REDIS_URL.strip()
    if redis_url:
        try:
            limiter = RedisRateLimiter(redis_url)
            limiter.client.ping()
            return limiter
        except Exception as exc:
            print(f"Redis limiter unavailable, falling back to in-memory: {exc}")
    return InMemoryRateLimiter()


def make_rate_limit_key(action: str, identifier: str) -> str:
    safe_identifier = identifier or "anonymous"
    return f"{action}:{safe_identifier}"


def verify_admin_credentials(user_name: str, password: str) -> bool:
    return (
        user_name == settings.SPOOFGUARD_ADMIN_USER
        and password == settings.SPOOFGUARD_ADMIN_PASSWORD
    )


def issue_admin_token(subject: str) -> str:
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=max(5, settings.SPOOFGUARD_ADMIN_TOKEN_TTL_MINUTES))
    payload = {
        "sub": subject,
        "role": "admin",
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, settings.SPOOFGUARD_ADMIN_TOKEN_SECRET, algorithm="HS256")


def decode_admin_token(token: str) -> dict:
    return jwt.decode(
        token,
        settings.SPOOFGUARD_ADMIN_TOKEN_SECRET,
        algorithms=["HS256"],
    )


rate_limiter = _build_rate_limiter()
