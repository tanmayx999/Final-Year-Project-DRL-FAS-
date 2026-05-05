<p align="center">
  <strong>SpoofGuard</strong><br>
  <sub>Register · Liveness · Verify</sub>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/React-111?style=flat-square&logo=react&logoColor=61DAFB" alt="React">
  <img src="https://img.shields.io/badge/TypeScript-111?style=flat-square&logo=typescript&logoColor=3178C6" alt="TypeScript">
  <img src="https://img.shields.io/badge/FastAPI-111?style=flat-square&logo=fastapi&logoColor=009688" alt="FastAPI">
</p>

<p align="center">
  Camera-first face onboarding and check-in with guided challenges<br>
  <code>blink</code> · <code>turn-left</code> · <code>turn-right</code>
</p>

<br>

## Quick start

**UI** — Node 18+

```bash
npm install
npm run dev -- --host 127.0.0.1 --port 8080
```

**APIs** — Python 3.11+, from project root

```bash
pip install -r requirements.txt
python register_app.py   # http://localhost:8000
python verify_app.py     # http://localhost:5001
```

Copy `.env.example` → `.env` (frontend + backend keys as needed).

<br>

## Architecture

| | |
| --- | --- |
| **Client** | Vite · React · TS — `src/` |
| **Register** | `register_app.py` |
| **Verify** | `verify_app.py` |
| **Shared** | `backend_common.py` |
| **Store** | JSON file (path via env) |

<br>

## Environment

**Frontend**

| Variable | Default |
| --- | --- |
| `VITE_REGISTER_API_BASE_URL` | `http://localhost:8000` |
| `VITE_VERIFY_API_BASE_URL` | `http://localhost:5001` |
| `VITE_ADMIN_API_KEY` | — (Admin UI) |

**Backend**

| Variable | Role |
| --- | --- |
| `SPOOFGUARD_ADMIN_KEY` | Matches admin UI key |
| `SPOOFGUARD_STORAGE_FILE` | User capture storage |
| `SPOOFGUARD_ALLOWED_ORIGINS` | CORS |
| `SPOOFGUARD_MAX_IMAGE_BASE64_LENGTH` | Payload cap |
| `SPOOFGUARD_RATE_LIMIT_REQUESTS` | Rate limit count |
| `SPOOFGUARD_RATE_LIMIT_WINDOW_SECONDS` | Rate limit window |

<br>

## API

| Method | Path | Port |
| --- | --- | --- |
| `POST` | `/api/register` | 8000 |
| `POST` | `/api/verify` | 5001 |
| `GET` | `/admin/users` | 8000 · `x-admin-key` |
| `DELETE` | `/admin/users/{user_name}` | 8000 · `x-admin-key` |

<br>

## Security (built in)

Admin routes require `x-admin-key`. Register/verify are rate-limited; image payload size and challenge set are validated server-side.

<br>

## Honest scope

Prototype-grade matching (histogram similarity), not production face recognition. Liveness is **prompt-driven**; upgrade with landmark-based checks for stronger anti-spoofing.
