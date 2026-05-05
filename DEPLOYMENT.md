# SpoofGuard - Production Deployment Guide

## Table of Contents
1. [Architecture Overview](#architecture-overview)
2. [Prerequisites](#prerequisites)
3. [Quick Start](#quick-start)
4. [Production Deployment](#production-deployment)
5. [Configuration](#configuration)
6. [Security Hardening](#security-hardening)
7. [Monitoring & Logging](#monitoring--logging)
8. [Troubleshooting](#troubleshooting)

---

## Architecture Overview

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Frontend      │    │   API Gateway    │    │   Backend       │
│  (React + Vite) │───▶│   (main.py:8000) │───▶│   Services      │
│   Port 8080     │◀───│   Unified API    │◀───│   (Port 5001)   │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                                │
                                ▼
                       ┌─────────────────┐
                       │   SQLite DB     │
                       │  (spoofguard.db)│
                       └─────────────────┘
```

### Components:
- **Frontend**: React 18 + TypeScript + Vite (Port 8080)
- **API Gateway**: FastAPI unified backend (Port 8000)
- **Verification Service**: Face verification API (Port 5001)
- **Database**: SQLite with migration support

---

## Prerequisites

### System Requirements
- **OS**: Linux (Ubuntu 20.04+), macOS, or Windows 10+
- **RAM**: Minimum 4GB (8GB recommended)
- **Storage**: 2GB free space
- **Network**: Open ports 8000, 5001, 8080

### Software Dependencies

#### Python (Backend)
```bash
# Python 3.9+ required
python --version  # Should be 3.9 or higher

# Install dependencies
pip install fastapi uvicorn opencv-python-headless pillow numpy python-dotenv pydantic
```

#### Node.js (Frontend)
```bash
# Node.js 18+ required
node --version  # Should be 18 or higher
npm --version

# Install dependencies
npm install
```

---

## Quick Start

### 1. Environment Setup

```bash
# Copy environment template
cp .env.example .env

# Generate secure admin key (Linux/macOS)
openssl rand -hex 32

# Or use Python
python -c "import secrets; print(secrets.token_hex(32))"

# Edit .env and set SPOOFGUARD_ADMIN_KEY and VITE_ADMIN_API_KEY to the same secure value
```

### 2. Start Backend Services

```bash
# Terminal 1: Start main API gateway (port 8000)
python main.py

# Terminal 2: Start verification service (port 5001)
# Note: In production, use a process manager like supervisor or systemd
python -c "
import uvicorn
from verify_app import router as verify_router
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend_common import get_allowed_origins

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=get_allowed_origins(),
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)
app.include_router(verify_router)

uvicorn.run(app, host='0.0.0.0', port=5001)
"
```

### 3. Start Frontend

```bash
# Development
npm run dev -- --host 0.0.0.0 --port 8080

# Production build
npm run build
npm run preview -- --host 0.0.0.0 --port 8080
```

### 4. Verify Installation

```bash
# Check backend health
curl http://localhost:8000/health
curl http://localhost:5001/health

# Expected response: {"service": "register", "status": "ok"}
# Expected response: {"service": "verify", "status": "ok"}

# Open browser
open http://localhost:8080
```

---

## Production Deployment

### Using Docker (Recommended)

#### Dockerfile for Backend
```dockerfile
FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y \
    libgl1-mesa-glx \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY *.py ./
COPY .env ./

EXPOSE 8000 5001

CMD ["sh", "-c", "python main.py & python verify_app.py"]
```

#### Dockerfile for Frontend
```dockerfile
FROM node:18-alpine as build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
```

#### Docker Compose
```yaml
version: '3.8'

services:
  backend:
    build:
      context: .
      dockerfile: Dockerfile.backend
    ports:
      - "8000:8000"
      - "5001:5001"
    environment:
      - SPOOFGUARD_ADMIN_KEY=${ADMIN_KEY}
      - SPOOFGUARD_ALLOWED_ORIGINS=http://localhost,http://your-domain.com
    volumes:
      - ./data:/app/data
    restart: unless-stopped

  frontend:
    build:
      context: .
      dockerfile: Dockerfile.frontend
    ports:
      - "8080:80"
    depends_on:
      - backend
    restart: unless-stopped
```

### Using Systemd (Linux)

#### Backend Service
```ini
# /etc/systemd/system/spoofguard-backend.service
[Unit]
Description=SpoofGuard Backend API
After=network.target

[Service]
Type=simple
User=spoofguard
WorkingDirectory=/opt/spoofguard
Environment="PATH=/opt/spoofguard/venv/bin"
ExecStart=/opt/spoofguard/venv/bin/python main.py
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

#### Frontend Service
```ini
# /etc/systemd/system/spoofguard-frontend.service
[Unit]
Description=SpoofGuard Frontend
After=network.target

[Service]
Type=simple
User=spoofguard
WorkingDirectory=/opt/spoofguard
ExecStart=/usr/bin/npm run preview -- --host 0.0.0.0 --port 8080
Restart=always
RestartSec=10

[Install]
WantedBy=multi-user.target
```

```bash
# Enable and start services
sudo systemctl enable spoofguard-backend
sudo systemctl enable spoofguard-frontend
sudo systemctl start spoofguard-backend
sudo systemctl start spoofguard-frontend
```

---

## Configuration

### Environment Variables

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `VITE_REGISTER_API_BASE_URL` | Registration API URL | `http://localhost:8000` | No |
| `VITE_VERIFY_API_BASE_URL` | Verification API URL | `http://localhost:8000` | No |
| `VITE_ADMIN_API_KEY` | Admin panel access key | `changeme-admin-key` | Yes |
| `SPOOFGUARD_ADMIN_KEY` | Backend admin key | `changeme-admin-key` | Yes |
| `SPOOFGUARD_STORAGE_FILE` | SQLite database path | `spoofguard.db` | No |
| `SPOOFGUARD_AUDIT_LOG_FILE` | Audit log file path | `audit_log.json` | No |
| `SPOOFGUARD_ALLOWED_ORIGINS` | CORS allowed origins | `http://127.0.0.1:8080,http://localhost:8080` | No |
| `SPOOFGUARD_MAX_IMAGE_BASE64_LENGTH` | Max image size (bytes) | `3000000` | No |
| `SPOOFGUARD_RATE_LIMIT_REQUESTS` | Rate limit requests | `30` | No |
| `SPOOFGUARD_RATE_LIMIT_WINDOW_SECONDS` | Rate limit window | `60` | No |
| `OPENAI_API_KEY` | OpenAI API key (optional) | - | No |

### Nginx Reverse Proxy (Production)

```nginx
# /etc/nginx/sites-available/spoofguard
upstream backend {
    server localhost:8000;
}

upstream frontend {
    server localhost:8080;
}

server {
    listen 80;
    server_name your-domain.com;
    
    # Redirect HTTP to HTTPS
    return 301 https://$server_name$request_uri;
}

server {
    listen 443 ssl http2;
    server_name your-domain.com;
    
    ssl_certificate /path/to/certificate.crt;
    ssl_certificate_key /path/to/private.key;
    ssl_protocols TLSv1.2 TLSv1.3;
    
    # Security headers
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    add_header X-Frame-Options DENY always;
    add_header X-Content-Type-Options nosniff always;
    add_header X-XSS-Protection "1; mode=block" always;
    
    # Frontend
    location / {
        proxy_pass http://frontend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    
    # Backend API
    location /api/ {
        proxy_pass http://backend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        
        # Increase limits for image uploads
        client_max_body_size 10M;
    }
    
    # Admin endpoints (restrict to internal network)
    location /admin/ {
        allow 127.0.0.1;
        allow 10.0.0.0/8;
        deny all;
        
        proxy_pass http://backend;
    }
}
```

---

## Security Hardening

### 1. Input Validation
- ✅ Username validation: 3-50 alphanumeric characters, underscores, hyphens
- ✅ Challenge type validation: only `blink`, `turn-left`, `turn-right`
- ✅ Image size limits enforced
- ✅ Face detection required for all captures

### 2. Rate Limiting
```python
# Default: 30 requests per 60 seconds per endpoint
SPOOFGUARD_RATE_LIMIT_REQUESTS=30
SPOOFGUARD_RATE_LIMIT_WINDOW_SECONDS=60
```

### 3. CORS Configuration
```python
# Only allow specific origins in production
SPOOFGUARD_ALLOWED_ORIGINS=https://your-domain.com,https://admin.your-domain.com
```

### 4. Admin Key Security
```bash
# Generate a strong random key
openssl rand -hex 32

# Store in secure environment variable manager (not in .env file in production)
# Use AWS Secrets Manager, Azure Key Vault, or HashiCorp Vault
```

### 5. HTTPS Enforcement
- Always use HTTPS in production
- Enable HSTS headers
- Use TLS 1.2+ only

---

## Monitoring & Logging

### Application Logs

Logs are written to both console and file:
```bash
# Backend logs
tail -f spoofguard_server.log

# View recent logs
journalctl -u spoofguard-backend -f
```

### Health Check Endpoints

```bash
# Main API health
curl http://localhost:8000/health

# Verification service health
curl http://localhost:5001/health

# AI Assistant health
curl http://localhost:8000/health/ai
```

### Audit Logs

Audit logs are stored in `audit_log.json` (or configured file):
```bash
# View recent audit entries
jq '.[-10:]' audit_log.json

# Export audit logs
curl -H "x-admin-key: YOUR_ADMIN_KEY" http://localhost:8000/api/audit-logs
```

### Metrics to Monitor

1. **API Response Times**: Monitor `/health` endpoint latency
2. **Database Size**: Watch `spoofguard.db` file size
3. **Error Rates**: Check logs for HTTP 4xx/5xx responses
4. **Rate Limit Hits**: Monitor 429 responses
5. **Memory Usage**: Python process memory consumption

---

## Troubleshooting

### Common Issues

#### 1. "Could not connect to registration server"
**Cause**: Backend not running or wrong port
**Solution**:
```bash
# Check if backend is running
curl http://localhost:8000/health

# Start backend if not running
python main.py
```

#### 2. "No face detected"
**Cause**: Poor lighting, face not in frame, or cascade classifiers not loaded
**Solution**:
- Ensure good lighting
- Position face squarely in camera
- Check OpenCV installation: `python -c "import cv2; print(cv2.__version__)"`

#### 3. "Admin key invalid"
**Cause**: Mismatch between frontend and backend admin keys
**Solution**:
```bash
# Ensure both keys match in .env
grep ADMIN_KEY .env
```

#### 4. Database locked errors
**Cause**: Multiple processes accessing SQLite simultaneously
**Solution**:
- Use a single backend instance
- Consider migrating to PostgreSQL for high concurrency

#### 5. CORS errors
**Cause**: Frontend origin not in allowed list
**Solution**:
```bash
# Add your frontend URL to allowed origins
SPOOFGUARD_ALLOWED_ORIGINS=http://your-frontend-url.com
```

### Debug Mode

Enable debug logging:
```python
# In main.py, change logging level
logging.basicConfig(
    level=logging.DEBUG,  # Change from INFO to DEBUG
    ...
)
```

### Performance Tuning

For high-traffic deployments:
1. **Use PostgreSQL** instead of SQLite
2. **Enable Redis** for rate limiting and caching
3. **Use multiple worker processes**: `uvicorn main:app --workers 4`
4. **Enable gzip compression** in Nginx
5. **Use a CDN** for static assets

---

## Backup & Recovery

### Database Backup
```bash
# Backup SQLite database
cp spoofguard.db spoofguard.backup.$(date +%Y%m%d).db

# Backup audit logs
cp audit_log.json audit_log.backup.$(date +%Y%m%d).json

# Automate with cron
0 2 * * * cp /opt/spoofguard/spoofguard.db /backups/spoofguard.$(date +\%Y\%m\%d).db
```

### Restore from Backup
```bash
# Stop services
sudo systemctl stop spoofguard-backend

# Restore database
cp spoofguard.backup.20240101.db spoofguard.db

# Start services
sudo systemctl start spoofguard-backend
```

---

## Support & Resources

- **GitHub Issues**: Report bugs and feature requests
- **Documentation**: This file and README.md
- **API Documentation**: Access `/docs` endpoint on backend (Swagger UI)

---

*Last updated: 2024*