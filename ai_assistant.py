import json
import os
from datetime import datetime
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field
from openai import OpenAI
from dotenv import load_dotenv
from backend_common import rate_limiter, make_rate_limit_key, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS, settings

load_dotenv()

router = APIRouter()

# Initialize OpenAI client gracefully
api_key = settings.OPENAI_API_KEY or os.getenv("OPENAI_API_KEY", "")
has_valid_key = bool(api_key and api_key != "sk-your-actual-api-key-here")
client = OpenAI(api_key=api_key) if has_valid_key else None

SYSTEM_PROMPT = """You are a helpful AI assistant for SpoofGuard, a biometric face recognition and liveness detection system.

Your role:
- Guide users through registration and verification processes
- Troubleshoot technical issues (camera, lighting, device compatibility)
- Explain privacy and security features
- Provide step-by-step instructions
- Answer FAQs about the system

Information about SpoofGuard:
- It uses advanced face liveness detection with anti-spoofing technology
- It supports multiple verification challenges (blink, head turns)
- It's designed to prevent spoofing attacks with deep learning
- It prioritizes user privacy with encrypted data storage
- It achieves 99%+ accuracy in identity verification

Rules:
- Always be concise and friendly
- Provide actionable solutions
- Never ask for passwords or sensitive credentials
- Suggest camera/lighting improvements if relevant
- Escalate to human support if needed
- Maximum response length: 150 words"""

class Message(BaseModel):
    type: str
    content: str

class ChatRequest(BaseModel):
    message: str
    conversation_history: list = Field(default_factory=list)

class ChatResponse(BaseModel):
    response: str
    status: str = "success"

@router.post("/api/ai-assistant", response_model=ChatResponse)
async def ai_assistant(request: ChatRequest, http_request: Request):
    try:
        client_ip = http_request.client.host if http_request.client else "unknown"
        limit_key = make_rate_limit_key("ai-assistant", client_ip)
        if not rate_limiter.check(limit_key, RATE_LIMIT_REQUESTS, RATE_LIMIT_WINDOW_SECONDS):
            raise HTTPException(status_code=429, detail="Too many assistant requests. Please wait and retry.")

        if not client:
            # Fallback for when API key is not configured, so frontend doesn't crash
            return ChatResponse(
                response="I'm currently running in offline mode because the OpenAI API key is missing. Please add your key to the `.env` file to enable my intelligence! I can still help you with voice commands, though.",
                status="success"
            )

        messages = [{"role": "system", "content": SYSTEM_PROMPT}]

        messages.append({"role": "user", "content": request.message})

        trimmed_history = request.conversation_history[-12:]
        for msg in trimmed_history:
            if msg.get("type") == "user":
                messages.append({"role": "user", "content": msg.get("content", "")[:1000]})
            elif msg.get("type") == "assistant":
                messages.append({"role": "assistant", "content": msg.get("content", "")[:1000]})

        response = client.chat.completions.create(
            model="gpt-4o-mini",
            messages=messages,
            temperature=0.7,
            max_tokens=200,
            top_p=0.9,
        )

        assistant_response = response.choices[0].message.content.strip()

        return ChatResponse(
            response=assistant_response,
            status="success"
        )

    except Exception as e:
        raw_error = str(e)
        print(f"AI Assistant error: {raw_error}")

        lower_error = raw_error.lower()
        if "insufficient_quota" in lower_error or "quota" in lower_error or "billing" in lower_error:
            return ChatResponse(
                response=(
                    "I can see your assistant connection is set up, but the OpenAI account/project has no available quota right now. "
                    "Please enable billing or add credits in your OpenAI dashboard. "
                    "Meanwhile, I can still help with basic SpoofGuard guidance: keep your face centered, ensure good lighting, and follow challenge prompts slowly."
                ),
                status="success",
            )

        # Generic fallback that keeps UI functional.
        return ChatResponse(
            response="I'm temporarily unable to reach the AI service. Please try again in a moment.",
            status="error"
        )

@router.post("/api/voice-synthesis")
async def voice_synthesis(text: str):
    return {
        "status": "success",
        "message": "Text-to-speech conversion initiated",
        "use_browser_api": True
    }

@router.get("/api/voice-commands")
async def get_voice_commands():
    return {
        "commands": [
            {"command": "help", "description": "Get assistance"},
            {"command": "skip", "description": "Skip challenge"},
            {"command": "restart", "description": "Restart process"},
            {"command": "retry", "description": "Retry challenge"}
        ],
        "browser_support": "Web Speech API support required"
    }

@router.get("/health/ai")
async def health_check():
    return {
        "status": "healthy",
        "service": "AI Assistant",
        "openai_configured": has_valid_key
    }
