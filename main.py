import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import logging

from backend_common import get_allowed_origins
from backend_common import settings
from database import init_db, migrate_legacy_data

# Import routers
from register_app import router as register_router, decode_image, detect_face
from verify_app import router as verify_router, decode_image as decode_image_v, detect_face as detect_face_v, build_face_signature, extract_face_roi, calculate_similarity
from ai_assistant import router as ai_router
from pydantic import BaseModel
from database import add_user, get_user_captures, log_audit_event

# Configure structured logging
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler("spoofguard_server.log"),
        logging.StreamHandler()
    ]
)
logger = logging.getLogger("SpoofGuardAPI")

# Initialize database
logger.info("Initializing SQLite database...")
init_db()
migrate_legacy_data()

app = FastAPI(
    title="SpoofGuard Production API",
    description="Unified Backend API for Biometric Registration, Verification, and AI Assistance",
    version="2.0.0"
)

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins() + [
        "http://localhost:5173", 
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include sub-routers
app.include_router(register_router, tags=["Registration"])
app.include_router(verify_router, tags=["Verification"])
app.include_router(ai_router, tags=["AI Assistant"])

@app.get("/")
async def root():
    return {
        "message": "SpoofGuard API Gateway is running!",
        "version": "2.0.0",
        "endpoints": {
            "register": "/api/register",
            "verify": "/api/verify",
            "challenges": "/api/challenges"
        }
    }


@app.get("/health/live")
async def health_live():
    return {"status": "alive", "service": "SpoofGuard API Gateway"}


@app.get("/health/ready")
async def health_ready():
    return {
        "status": "ready",
        "db_file": settings.SPOOFGUARD_DB_FILE,
        "openai_configured": bool(settings.OPENAI_API_KEY.strip()),
        "redis_rate_limiter": bool(settings.SPOOFGUARD_RATE_LIMIT_REDIS_URL.strip()),
    }

if __name__ == "__main__":
    logger.info("Starting production server on port 8000...")
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False, workers=1)
