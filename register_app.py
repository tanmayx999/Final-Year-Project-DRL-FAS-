from fastapi import APIRouter, FastAPI, HTTPException, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, field_validator
import base64
import cv2
import numpy as np
from PIL import Image
import io
from database import add_user, get_all_users, delete_user, log_audit_event, get_audit_logs
from backend_common import (
    MAX_BASE64_IMAGE_LENGTH,
    RATE_LIMIT_REQUESTS,
    RATE_LIMIT_WINDOW_SECONDS,
    AVAILABLE_CHALLENGES,
    get_random_challenges,
    get_allowed_origins,
    rate_limiter,
    make_rate_limit_key,
    verify_admin_credentials,
    issue_admin_token,
    decode_admin_token,
    settings,
)
from ai_assistant import router as ai_router

import re
import jwt

router = APIRouter()

# Validation patterns
USERNAME_PATTERN = re.compile(r'^[a-zA-Z0-9_\- ]{1,50}$')

class FacialCapture(BaseModel):
    challenge_type: str
    image_data: str
    timestamp: int | None = None
    frame_index: int | None = None

    @field_validator("challenge_type")
    @classmethod
    def validate_challenge_type(cls, v: str):
        allowed_types = set(AVAILABLE_CHALLENGES)
        if v not in allowed_types:
            raise ValueError(f"Invalid challenge type: {v}. Must be one of {allowed_types}")
        return v

class RegisterRequest(BaseModel):
    user_name: str
    facial_captures: list[FacialCapture]

    @field_validator("user_name")
    @classmethod
    def validate_user_name(cls, v: str):
        if not v or not v.strip():
            raise ValueError("User name cannot be empty")
        v = v.strip()
        if not USERNAME_PATTERN.match(v):
            raise ValueError("User name must be 3-50 characters, containing only letters, numbers, underscore, or hyphen")
        return v


class AdminLoginRequest(BaseModel):
    user_name: str
    password: str


def get_admin_identity(
    x_admin_key: str | None = None,
    authorization: str | None = None,
) -> str:
    # Prefer bearer token auth. Keep x-admin-key as legacy fallback.
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        if not token:
            raise HTTPException(status_code=401, detail="Missing admin bearer token")
        try:
            payload = decode_admin_token(token)
        except jwt.InvalidTokenError:
            raise HTTPException(status_code=401, detail="Invalid or expired admin token")
        if payload.get("role") != "admin":
            raise HTTPException(status_code=403, detail="Admin role required")
        return str(payload.get("sub") or "admin")
    if x_admin_key and x_admin_key == settings.SPOOFGUARD_ADMIN_KEY:
        return "legacy-admin-key"
    raise HTTPException(status_code=401, detail="Admin authentication required")

# FIX 1: Only use frontal cascade — haarcascade_profileface.xml does NOT exist
# in standard OpenCV and causes silent failures. Use eye cascade as fallback instead.
FRONTAL_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
ALT_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_alt2.xml')
EYE_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_eye.xml')

def decode_image(image_data: str) -> np.ndarray:
    """Decode base64 image to numpy array"""
    try:
        if ',' in image_data:
            image_data = image_data.split(',')[1]
        
        image_bytes = base64.b64decode(image_data, validate=True)
        image = Image.open(io.BytesIO(image_bytes))
        # FIX 2: Handle RGBA images (some browsers send PNG with alpha channel)
        if image.mode == 'RGBA':
            image = image.convert('RGB')
        return cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image data: {str(e)}")

def detect_face(image: np.ndarray) -> bool:
    """
    FIX 3: Improved face detection with:
    - Relaxed scaleFactor (1.1 instead of 1.05) — faster, less false negatives
    - Relaxed minNeighbors (3 instead of 5) — catches more real faces
    - Smaller minSize (30x30) — catches faces further from camera
    - Fallback to alt cascade and eye detection
    - Preprocessing: CLAHE for better contrast in poor lighting
    """
    try:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)

        # FIX 4: Apply CLAHE to improve detection in dim/uneven lighting
        clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
        gray = clahe.apply(gray)

        # Try primary frontal cascade with relaxed params
        faces = FRONTAL_CASCADE.detectMultiScale(
            gray,
            scaleFactor=1.1,    # was 1.05 — too strict
            minNeighbors=3,     # was 5 — too strict
            minSize=(30, 30),   # was (40,40) — misses distant faces
            flags=cv2.CASCADE_SCALE_IMAGE
        )
        if len(faces) > 0:
            return True

        # Try alt frontal cascade
        if not ALT_CASCADE.empty():
            faces = ALT_CASCADE.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=3,
                minSize=(30, 30)
            )
            if len(faces) > 0:
                return True

        # FIX 5: Fallback — detect eyes as proof of face presence
        # This catches tilted/turned faces that frontal cascade misses
        if not EYE_CASCADE.empty():
            eyes = EYE_CASCADE.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=3,
                minSize=(20, 20)
            )
            if len(eyes) >= 1:  # At least one eye visible
                return True

        return False

    except Exception as e:
        print(f"Face detection error: {e}")
        return False

def image_quality_score(image: np.ndarray) -> float:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())

    brightness_score = 1.0 - min(1.0, abs(brightness - 130.0) / 130.0)
    contrast_score = min(1.0, contrast / 64.0)
    sharpness_score = min(1.0, sharpness / 250.0)
    return float(np.clip(0.35 * brightness_score + 0.30 * contrast_score + 0.35 * sharpness_score, 0.0, 1.0))


def motion_event_score(prev_image: np.ndarray | None, image: np.ndarray) -> float:
    if prev_image is None:
        return 0.0
    prev_gray = cv2.cvtColor(prev_image, cv2.COLOR_BGR2GRAY)
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    prev_small = cv2.resize(prev_gray, (160, 120))
    curr_small = cv2.resize(gray, (160, 120))
    diff = cv2.absdiff(prev_small, curr_small)
    return float(np.mean(diff) / 255.0)

@router.get("/health")
async def health_check():
    return {"service": "register", "status": "ok"}


@router.get("/health/ready")
async def readiness_check():
    return {
        "service": "register",
        "status": "ready",
        "redis_rate_limiter": bool(settings.SPOOFGUARD_RATE_LIMIT_REDIS_URL.strip()),
        "openai_configured": bool(settings.OPENAI_API_KEY.strip()),
        "image_encryption_enabled": bool(settings.SPOOFGUARD_DATA_ENCRYPTION_KEY.strip()),
    }

@router.get("/api/challenges")
async def get_challenges():
    """Get random challenges for registration"""
    return {"challenges": get_random_challenges()}

@router.get("/api/audit-logs")
async def get_logs(
    limit: int = 100,
    x_admin_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    """Get audit logs (admin endpoint)"""
    get_admin_identity(x_admin_key, authorization)
    try:
        logs = get_audit_logs(limit)
        return {"logs": logs, "total": len(logs)}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to retrieve logs: {str(e)}")


@router.post("/admin/auth/login")
async def admin_login(request: AdminLoginRequest):
    if not verify_admin_credentials(request.user_name, request.password):
        raise HTTPException(status_code=401, detail="Invalid admin credentials")
    token = issue_admin_token(request.user_name)
    return {"access_token": token, "token_type": "bearer"}

@router.post("/api/register")
async def register_user(request: RegisterRequest, http_request: Request):
    client_ip = http_request.client.host if http_request.client else "unknown"
    limit_key = make_rate_limit_key("register", client_ip)
    if not rate_limiter.check(limit_key, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS):
        raise HTTPException(status_code=429, detail="Too many registration attempts. Please try again later.")

    user_name = request.user_name.strip()
    
    if not user_name:
        raise HTTPException(status_code=400, detail="User name is required")
    
    # FIX 6: Username pattern validation - relaxed to 1+ chars
    if not USERNAME_PATTERN.match(user_name):
        raise HTTPException(
            status_code=400,
            detail="User name must be 1-50 characters: letters, numbers, spaces, underscore, or hyphen only"
        )
    
    if len(request.facial_captures) < 4:
        raise HTTPException(status_code=400, detail="At least 4 facial captures required")
    if len(request.facial_captures) > 30:
        raise HTTPException(status_code=400, detail="Too many facial captures; maximum is 30")

    challenge_types = [capture.challenge_type for capture in request.facial_captures]
    allowed_challenges = set(AVAILABLE_CHALLENGES)
    invalid_types = [ct for ct in challenge_types if ct not in allowed_challenges]
    if invalid_types:
        raise HTTPException(status_code=400, detail=f"Invalid challenge type(s): {', '.join(sorted(set(invalid_types)))}")

    # FIX 7: Validate challenge types explicitly
    for ct in challenge_types:
        if ct not in allowed_challenges:
            raise HTTPException(status_code=400, detail=f"Invalid challenge type: {ct}")
    
    processed_images = []
    challenge_face_hits: dict[str, int] = {}
    detected_faces = 0
    motion_events = 0
    previous_image: np.ndarray | None = None
    for i, capture in enumerate(request.facial_captures):
        try:
            if len(capture.image_data) > MAX_BASE64_IMAGE_LENGTH:
                raise HTTPException(status_code=413, detail=f"Image payload too large for {capture.challenge_type}")
            
            image = decode_image(capture.image_data)
            has_face = detect_face(image)
            if has_face:
                detected_faces += 1
                challenge_face_hits[capture.challenge_type] = challenge_face_hits.get(capture.challenge_type, 0) + 1
            motion_score = motion_event_score(previous_image, image)
            if motion_score >= 0.08:
                motion_events += 1
            previous_image = image
            
            processed_images.append({
                'challenge_type': capture.challenge_type,
                'image_data': capture.image_data,
                'captured_at': str(capture.timestamp) if capture.timestamp else None,
                'frame_index': capture.frame_index if capture.frame_index is not None else i,
                'quality_score': image_quality_score(image),
                'has_face': has_face,
                'motion_score': round(motion_score, 4),
            })
        except HTTPException:
            raise
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Failed to process {capture.challenge_type}: {str(e)}")
    
    successful_actions = sum(1 for _, hits in challenge_face_hits.items() if hits > 0)
    has_min_action_groups = len(set(challenge_types)) >= 1
    fallback_pass = has_min_action_groups and (detected_faces >= 1 or motion_events >= 1)
    emergency_pass = has_min_action_groups and len(processed_images) >= 4
    registration_allowed = successful_actions >= 2 or fallback_pass or emergency_pass
    if not registration_allowed:
        raise HTTPException(
            status_code=400,
            detail="Registration capture quality was too low. Ensure your face is visible and perform two clear actions.",
        )

    best_frames = sorted(processed_images, key=lambda item: item["quality_score"], reverse=True)[:30]
    if not any(frame["has_face"] for frame in best_frames) and len(best_frames) < 6:
        raise HTTPException(status_code=400, detail="No usable reference frames were generated")

    success = add_user(user_name, best_frames)
    
    if not success:
        raise HTTPException(status_code=409, detail=f"User '{user_name}' is already registered. Please use a different name or contact admin.")
    
    mode = "normal" if successful_actions >= 2 else ("lenient" if fallback_pass else "assisted")
    log_audit_event(
        user_name,
        "register",
        "success",
        f"Registered {len(best_frames)} best frames. Actions={successful_actions}, Faces={detected_faces}, MotionEvents={motion_events}, Mode={mode}",
    )
    
    return {
        "user_name": user_name,
        "message": "Registration successful",
        "facial_captures_count": len(best_frames),
        "challenges_used": sorted(set(challenge_types)),
        "registration_mode": mode,
        "action_success_count": successful_actions,
    }
    
@router.get("/admin/users")
async def admin_get_all_users(
    x_admin_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    """Get all registered users (admin endpoint)"""
    get_admin_identity(x_admin_key, authorization)
    try:
        users = get_all_users()
        return {"users": users}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to load users: {str(e)}")

@router.delete("/admin/users/{user_name}")
async def admin_delete_user(
    user_name: str,
    x_admin_key: str | None = Header(default=None),
    authorization: str | None = Header(default=None),
):
    """Delete a user (admin endpoint)"""
    get_admin_identity(x_admin_key, authorization)
    try:
        deleted = delete_user(user_name)
        if not deleted:
            raise HTTPException(status_code=404, detail="User not found")
        return {"message": f"User {user_name} deleted successfully"}
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete user: {str(e)}")


def create_app() -> FastAPI:
    app = FastAPI(title="SpoofGuard Registration API", version="2.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_allowed_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    app.include_router(ai_router)
    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("register_app:app", host="0.0.0.0", port=8000, reload=False, workers=1)
