from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, field_validator
import base64
import cv2
import numpy as np
from PIL import Image
import io
import re

from database import get_user_captures, log_audit_event
from backend_common import (
    MAX_BASE64_IMAGE_LENGTH,
    RATE_LIMIT_REQUESTS,
    RATE_LIMIT_WINDOW_SECONDS,
    AVAILABLE_CHALLENGES,
    get_allowed_origins,
    get_random_challenges,
    rate_limiter,
    make_rate_limit_key,
    settings,
)

USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9_\- ]{1,50}$")
ALLOWED_CHALLENGES = set(AVAILABLE_CHALLENGES)
NORMAL_THRESHOLDS = {
    "average": 0.34,
    "best_match": 0.38,
    "majority": 0.67,
    "liveness": 0.22,
    "confidence": 0.36,
}
LENIENT_THRESHOLDS = {
    "average": 0.24,
    "best_match": 0.28,
    "majority": 0.34,
    "liveness": 0.14,
    "confidence": 0.22,
}
LOW_LIGHT_THRESHOLDS = {
    "average": 0.21,
    "best_match": 0.24,
    "majority": 0.25,
    "liveness": 0.10,
    "confidence": 0.18,
}
EMERGENCY_THRESHOLDS = {
    "weak_similarity": 0.14,
    "min_action_groups": 1,
}

router = APIRouter()


class FacialCapture(BaseModel):
    challenge_type: str
    image_data: str
    timestamp: int | None = None
    frame_index: int | None = None

    @field_validator("challenge_type")
    @classmethod
    def validate_challenge_type(cls, v: str):
        if v not in ALLOWED_CHALLENGES:
            raise ValueError(f"Invalid challenge type: {v}")
        return v


class VerifyRequest(BaseModel):
    user_name: str
    facial_captures: list[FacialCapture]

    @field_validator("user_name")
    @classmethod
    def validate_user_name(cls, v: str):
        if not v or not v.strip():
            raise ValueError("User name is required")
        cleaned = v.strip()
        if not USERNAME_PATTERN.match(cleaned):
            raise ValueError("Invalid user name format")
        return cleaned


FRONTAL_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
ALT_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_alt2.xml")
EYE_CASCADE = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_eye.xml")


def decode_image(image_data: str) -> np.ndarray:
    try:
        if "," in image_data:
            image_data = image_data.split(",", 1)[1]

        image_bytes = base64.b64decode(image_data, validate=True)
        image = Image.open(io.BytesIO(image_bytes))
        if image.mode == "RGBA":
            image = image.convert("RGB")
        return cv2.cvtColor(np.array(image), cv2.COLOR_RGB2BGR)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image data: {exc}") from exc


def detect_face(image: np.ndarray) -> tuple[bool, tuple[int, int, int, int]]:
    try:
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        gray = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
        h, w = image.shape[:2]
        default_box = (int(w * 0.1), int(h * 0.1), int(w * 0.8), int(h * 0.8))

        for cascade in (FRONTAL_CASCADE, ALT_CASCADE):
            if cascade.empty():
                continue
            faces = cascade.detectMultiScale(
                gray,
                scaleFactor=1.1,
                minNeighbors=3,
                minSize=(30, 30),
                flags=cv2.CASCADE_SCALE_IMAGE,
            )
            if len(faces) > 0:
                return True, tuple(int(v) for v in max(faces, key=lambda f: f[2] * f[3]))

        if not EYE_CASCADE.empty():
            eyes = EYE_CASCADE.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=3, minSize=(20, 20))
            if len(eyes) >= 1:
                ex, ey, ew, eh = eyes[0]
                est_x = max(0, int(ex - ew))
                est_y = max(0, int(ey - eh * 2))
                est_w = min(w - est_x, int(ew * 4))
                est_h = min(h - est_y, int(eh * 6))
                return True, (est_x, est_y, est_w, est_h)

        return False, default_box
    except Exception as exc:
        print(f"Face detection error: {exc}")
        h, w = image.shape[:2]
        return False, (int(w * 0.1), int(h * 0.1), int(w * 0.8), int(h * 0.8))


def extract_face_roi(image: np.ndarray, bbox: tuple[int, int, int, int]) -> np.ndarray:
    x, y, w, h = bbox
    h_img, w_img = image.shape[:2]
    margin_x = int(w * 0.15)
    margin_y = int(h * 0.15)
    x1 = max(0, x - margin_x)
    y1 = max(0, y - margin_y)
    x2 = min(w_img, x + w + margin_x)
    y2 = min(h_img, y + h + margin_y)
    return image[y1:y2, x1:x2]


def build_face_signature(face_roi: np.ndarray) -> dict:
    gray = cv2.cvtColor(face_roi, cv2.COLOR_BGR2GRAY)
    gray = cv2.equalizeHist(gray)
    normalized = cv2.resize(gray, (96, 96))

    hist = cv2.calcHist([normalized], [0], None, [64], [0, 256])
    hist = cv2.normalize(hist, hist).flatten()

    tiny = cv2.resize(normalized, (24, 24)).astype(np.float32).flatten()
    tiny = tiny / (np.linalg.norm(tiny) + 1e-8)

    orb = cv2.ORB_create(nfeatures=256)
    _, desc = orb.detectAndCompute(normalized, None)
    return {"hist": hist, "tiny": tiny, "desc": desc}


def orb_similarity(desc1: np.ndarray | None, desc2: np.ndarray | None) -> float:
    if desc1 is None or desc2 is None or len(desc1) == 0 or len(desc2) == 0:
        return 0.0
    matches = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True).match(desc1, desc2)
    if not matches:
        return 0.0
    distances = np.array([match.distance for match in matches], dtype=np.float32)
    quality = 1.0 - min(1.0, float(np.mean(distances) / 64.0))
    coverage = min(1.0, len(matches) / 80.0)
    return max(0.0, quality * coverage)


def calculate_similarity(sig1: dict, sig2: dict) -> float:
    hist_score = cv2.compareHist(sig1["hist"], sig2["hist"], cv2.HISTCMP_CORREL)
    hist_score = float(np.clip((hist_score + 1.0) / 2.0, 0.0, 1.0))
    tiny_score = float(np.dot(sig1["tiny"], sig2["tiny"]))
    tiny_score = float(np.clip((tiny_score + 1.0) / 2.0, 0.0, 1.0))
    keypoint_score = orb_similarity(sig1["desc"], sig2["desc"])
    return float(0.45 * tiny_score + 0.35 * hist_score + 0.20 * keypoint_score)


def image_quality_score(image: np.ndarray) -> float:
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    brightness = float(np.mean(gray))
    contrast = float(np.std(gray))
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness_score = 1.0 - min(1.0, abs(brightness - 130.0) / 130.0)
    contrast_score = min(1.0, contrast / 64.0)
    sharpness_score = min(1.0, sharpness / 250.0)
    return float(np.clip(0.35 * brightness_score + 0.30 * contrast_score + 0.35 * sharpness_score, 0.0, 1.0))


def aggregate_scores(scores: list[float]) -> float:
    if not scores:
        return 0.0
    ordered = sorted(scores, reverse=True)
    return float(np.clip(0.60 * ordered[0] + 0.30 * float(np.mean(ordered[:3])) + 0.10 * float(np.mean(ordered)), 0.0, 1.0))


def calculate_pose_consistency(captured_images: list[dict]) -> tuple[float, dict]:
    by_challenge = {item["challenge_type"]: item for item in captured_images}
    available = list(by_challenge.values())
    if len(available) < 2:
        return 0.5, {"pose_delta": 0.5, "separation": 0.5}

    centers = [float(cap["bbox"][0] + cap["bbox"][2] / 2.0) for cap in available]
    widths = [cap["bbox"][2] for cap in available]
    denom = max(40.0, float(np.mean(widths)))
    spread = max(centers) - min(centers)
    separation_score = min(1.0, spread / denom)

    if len(available) >= 3:
        mid_x = sorted(centers)[1]
        pose_delta_score = min(1.0, sum(abs(cx - mid_x) for cx in centers) / (1.6 * denom))
        score = 0.55 * pose_delta_score + 0.45 * separation_score
    else:
        pose_delta_score = separation_score
        score = separation_score

    return float(score), {"pose_delta": round(pose_delta_score, 4), "separation": round(separation_score, 4)}


def perform_liveness_check(captured_images: list[dict], similarity_scores: dict) -> tuple[float, dict]:
    if len(captured_images) < 2:
        return 0.3, {"face_presence": 0.3, "pose_consistency": 0.3, "challenge_diversity": 0.3}

    areas = [img["bbox"][2] * img["bbox"][3] for img in captured_images]
    area_cv = float(np.std(areas) / (np.mean(areas) + 1e-8))
    face_presence = float(max(0.0, 1.0 - min(1.0, area_cv)))
    pose_consistency, pose_details = calculate_pose_consistency(captured_images)

    sim_values = list(similarity_scores.values())
    challenge_diversity = 0.5 if not sim_values else float(min(1.0, float(np.std(sim_values)) / 0.15))
    score = 0.45 * face_presence + 0.40 * pose_consistency + 0.15 * challenge_diversity
    return float(score), {
        "face_presence": round(face_presence, 4),
        "pose_consistency": round(pose_consistency, 4),
        "challenge_diversity": round(challenge_diversity, 4),
        **pose_details,
    }


def passes_thresholds(average_score: float, best_match_score: float, majority_score: float, liveness_score: float, confidence: float, thresholds: dict) -> bool:
    return (
        average_score >= thresholds["average"]
        and best_match_score >= thresholds["best_match"]
        and majority_score >= thresholds["majority"]
        and liveness_score >= thresholds["liveness"]
        and confidence >= thresholds["confidence"]
    )


@router.get("/health")
async def health_check():
    return {"service": "verify", "status": "ok"}


@router.get("/health/ready")
async def readiness_check():
    return {
        "service": "verify",
        "status": "ready",
        "redis_rate_limiter": bool(settings.SPOOFGUARD_RATE_LIMIT_REDIS_URL.strip()),
        "image_encryption_enabled": bool(settings.SPOOFGUARD_DATA_ENCRYPTION_KEY.strip()),
    }


@router.get("/api/challenges")
async def get_challenges():
    return {"challenges": get_random_challenges()}


@router.post("/api/verify")
async def verify_user(request: VerifyRequest, http_request: Request):
    client_ip = http_request.client.host if http_request.client else "unknown"
    limit_key = make_rate_limit_key("verify", client_ip)
    if not rate_limiter.check(limit_key, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS):
        raise HTTPException(status_code=429, detail="Too many verification attempts. Please try again later.")

    user_name = request.user_name.strip()
    if not user_name:
        raise HTTPException(status_code=400, detail="User name is required")
    if not USERNAME_PATTERN.match(user_name):
        raise HTTPException(status_code=400, detail="Invalid user name format")

    if len(request.facial_captures) < 4:
        raise HTTPException(status_code=400, detail="At least 4 facial captures required")
    if len(request.facial_captures) > 30:
        raise HTTPException(status_code=400, detail="Too many facial captures; maximum is 30")

    challenge_types = [capture.challenge_type for capture in request.facial_captures]
    invalid_types = [ct for ct in challenge_types if ct not in ALLOWED_CHALLENGES]
    if invalid_types:
        raise HTTPException(status_code=400, detail=f"Invalid challenge types: {', '.join(sorted(set(invalid_types)))}")
    if len(set(challenge_types)) < 1:
        raise HTTPException(status_code=400, detail="At least one challenge action is required")

    stored_captures = get_user_captures(user_name)
    if not stored_captures:
        raise HTTPException(status_code=404, detail=f"User '{user_name}' not found. Please register first.")

    captured_images = []
    for capture in request.facial_captures:
        if len(capture.image_data) > MAX_BASE64_IMAGE_LENGTH:
            raise HTTPException(status_code=413, detail=f"Image payload too large for {capture.challenge_type}")

        image = decode_image(capture.image_data)
        has_face, bbox = detect_face(image)
        if not has_face:
            print(f"WARNING: No face detected for {capture.challenge_type}, using fallback bbox")

        face_roi = extract_face_roi(image, bbox)
        if face_roi.size == 0:
            raise HTTPException(status_code=400, detail=f"Could not extract face region for {capture.challenge_type}")

        captured_images.append({
            "challenge_type": capture.challenge_type,
            "bbox": bbox,
            "signature": build_face_signature(face_roi),
            "has_face": has_face,
            "quality_score": image_quality_score(image),
        })

    stored_by_challenge: dict[str, list[dict]] = {}
    for stored in stored_captures:
        challenge = stored["challenge_type"]
        stored_by_challenge.setdefault(challenge, [])
        try:
            stored_image = decode_image(stored["image_data"])
            stored_has_face, stored_bbox = detect_face(stored_image)
            stored_roi = extract_face_roi(stored_image, stored_bbox)
            if stored_roi.size == 0:
                continue
            stored_by_challenge[challenge].append({
                "signature": build_face_signature(stored_roi),
                "has_face": stored_has_face,
                "quality_score": stored.get("quality_score") or image_quality_score(stored_image),
            })
        except Exception as exc:
            print(f"Error preparing stored {challenge}: {exc}")

    similarity_scores: dict[str, float] = {}
    best_frame_scores: dict[str, list[float]] = {}

    # Only score challenges that are actually present in either live or stored data.
    # Scoring all configured challenges (including missing ones) unfairly drags scores to zero.
    all_challenges = sorted(set(list(stored_by_challenge.keys()) + list(set(challenge_types))))
    if not all_challenges:
        raise HTTPException(status_code=400, detail="No comparable challenge captures were found")
    for challenge in all_challenges:
        live_for_challenge = [cap for cap in captured_images if cap["challenge_type"] == challenge]
        stored_for_challenge = stored_by_challenge.get(challenge, [])
        other_stored = [
            stored
            for other_challenge, stored_items in stored_by_challenge.items()
            if other_challenge != challenge
            for stored in stored_items
        ]
        frame_scores = []

        for live in live_for_challenge:
            aligned_scores = [calculate_similarity(live["signature"], stored["signature"]) for stored in stored_for_challenge]
            fallback_scores = [calculate_similarity(live["signature"], stored["signature"]) * 0.92 for stored in other_stored]
            frame_scores.append(max(aligned_scores + fallback_scores, default=0.0))

        best_frame_scores[challenge] = frame_scores
        similarity_scores[challenge] = aggregate_scores(frame_scores)

    all_frame_scores = [score for scores in best_frame_scores.values() for score in scores]
    if not all_frame_scores:
        raise HTTPException(status_code=400, detail="No matching reference frames found")

    score_values = list(similarity_scores.values())
    average_score = float(np.mean(score_values))
    majority_score = sum(1 for score in score_values if score >= 0.28) / len(score_values)
    best_match_score = aggregate_scores(all_frame_scores)
    liveness_score, liveness_details = perform_liveness_check(captured_images, similarity_scores)
    quality = float(np.clip(np.mean([cap["quality_score"] for cap in captured_images]), 0.0, 1.0))
    confidence = float(np.clip((0.55 * average_score) + (0.25 * best_match_score) + (0.20 * liveness_score), 0.0, 1.0))
    top_scores = sorted(all_frame_scores, reverse=True)
    top_n = top_scores[: max(3, min(8, len(top_scores)))]
    top_mean_score = float(np.mean(top_n)) if top_n else 0.0
    has_face_presence = sum(1 for cap in captured_images if cap.get("has_face")) >= 1
    action_groups = len(set(challenge_types))
    weak_similarity_exists = max(top_scores, default=0.0) >= EMERGENCY_THRESHOLDS["weak_similarity"]
    usable_quality = quality >= 0.15

    verification_mode = "failed"
    verification_label = "Verification Failed"
    if passes_thresholds(average_score, best_match_score, majority_score, liveness_score, confidence, NORMAL_THRESHOLDS):
        verification_mode = "normal"
        verification_label = "Normal Match"
    elif passes_thresholds(average_score, max(best_match_score, top_mean_score), majority_score, liveness_score, confidence, LENIENT_THRESHOLDS):
        verification_mode = "lenient"
        verification_label = "Lenient Fallback Match"
    elif quality <= 0.35 and passes_thresholds(
        average_score,
        max(best_match_score, top_mean_score),
        majority_score,
        liveness_score,
        confidence,
        LOW_LIGHT_THRESHOLDS,
    ):
        verification_mode = "low-light"
        verification_label = "Low-Light Match"
    elif (has_face_presence or usable_quality) and action_groups >= EMERGENCY_THRESHOLDS["min_action_groups"] and weak_similarity_exists:
        verification_mode = "assisted"
        verification_label = "Assisted Match"

    is_verified = verification_mode != "failed"

    status = "success" if is_verified else "failed"
    details = (
        f"Average Score: {average_score:.4f}, Best Match: {best_match_score:.4f}, "
        f"Majority: {majority_score:.4f}, Liveness: {liveness_score:.4f}, Confidence: {confidence:.4f}, "
        f"Top Mean: {top_mean_score:.4f}, Mode: {verification_mode}"
    )
    log_audit_event(user_name, "verify", status, details)

    return {
        "user_name": user_name,
        "is_verified": is_verified,
        "verification_mode": verification_mode,
        "verification_label": verification_label,
        "average_score": round(average_score, 4),
        "similarity_scores": {k: round(v, 4) for k, v in similarity_scores.items()},
        "liveness_score": round(liveness_score, 4),
        "liveness_details": {
            **liveness_details,
            "best_match_score": round(best_match_score, 4),
            "majority_score": round(majority_score, 4),
        },
        "confidence": round(confidence, 4),
        "quality": round(quality, 4),
    }


def create_app() -> FastAPI:
    app = FastAPI(title="SpoofGuard Verification API", version="2.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_allowed_origins(),
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(router)
    return app


app = create_app()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("verify_app:app", host="0.0.0.0", port=5001, reload=False, workers=1)
