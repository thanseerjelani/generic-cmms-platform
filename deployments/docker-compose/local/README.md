# Local Compose Deployment & Development Guide

This directory manages the local Docker Compose configuration for the MaintOps platform.

The architecture uses a centralized **Nginx API Gateway** on port `8080` as the single entry point for all API traffic, routing requests to services on an internal Docker network.

---

## Architecture & Request Path

```text
Browser / Web Application
          │
          ▼
Web Frontend (Vite Dev Server: localhost:3000)
          │ (Vite proxy: /api -> http://127.0.0.1:8080)
          ▼
Nginx API Gateway (localhost:8080)
          │
          ├── Mode 1: -> Docker Container (main-backend:8000)
          └── Mode 2: -> Host Machine (host.docker.internal:8000)
                              │
                              ▼
                      PostgreSQL (:5432)
```

---

## Mode 1: Full Containerized Stack (All Services in Docker)

Use this mode to test the complete containerized stack, run end-to-end regression tests, or when you don't need to modify Python backend code.

### Step 1: Start PostgreSQL
```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml up -d postgres
```

### Step 2: Run Database Migrations (First time only)
```bash
cd main-backend
alembic upgrade head
cd ..
```

### Step 3: Build & Start All Services
```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml up -d --build
```

### Step 4: Verify Health
```bash
# 1. Gateway health (local Nginx)
curl -i http://localhost:8080/health/gateway

# 2. Backend liveness through Gateway
curl -i http://localhost:8080/health/live

# 3. Database readiness through Gateway
curl -i http://localhost:8080/health/ready
```

### Step 5: Start Web Frontend
```bash
cd web-frontend
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### Stopping the Stack
```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml down
```

---

## Mode 2: Hybrid Local Development (Backend on Host with Live Reload)

Use this mode for daily feature development. You run the backend locally with `uvicorn --reload` so code changes take effect instantly and you can use your debugger, while Nginx and PostgreSQL run in Docker.

### Step 1: Ensure `extra_hosts` is in `docker-compose.yml`
Under the `api-gateway` service, ensure `extra_hosts` maps `main-backend` to the host gateway:

```yaml
  api-gateway:
    image: nginx:1.30.7-alpine
    extra_hosts:
      - "main-backend:host-gateway"
    # ...
```

### Step 2: Start PostgreSQL & Nginx Gateway (Without containerized backend)
Use `--no-deps` so Docker does not attempt to launch the containerized `main-backend`:

```bash
docker compose -f deployments/docker-compose/local/docker-compose.yml up -d --no-deps postgres api-gateway
```

### Step 3: Start Backend Locally on Host
> **CRITICAL:** You must bind to `--host 0.0.0.0`. If you bind only to `127.0.0.1`, the Docker container will not be able to connect and will return `502 Bad Gateway`.

From the repository root:
```bash
# Windows PowerShell
$env:PYTHONPATH="main-backend"
main-backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# Linux / macOS
PYTHONPATH=main-backend uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### Step 4: Start Web Frontend
In another terminal:
```bash
cd web-frontend
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser. All requests flow through Nginx (`:8080`) to your live-reloading backend (`:8000`).

### Stopping the Local Setup
1. Press `Ctrl + C` in the backend and frontend terminal windows.
2. Stop the Docker containers:
   ```bash
   docker compose -f deployments/docker-compose/local/docker-compose.yml stop
   ```

---

## Troubleshooting

### `502 Bad Gateway`
1. **Container was not recreated after changing compose file:**  
   Docker does not apply `extra_hosts` to already-running containers. Recreate the gateway:
   ```bash
   docker rm -f local-api-gateway-1
   docker compose -f deployments/docker-compose/local/docker-compose.yml up -d --no-deps api-gateway
   ```
2. **Backend listening only on loopback:**  
   Ensure uvicorn was started with `--host 0.0.0.0`, not `127.0.0.1`.
3. **Local backend is not running:**  
   Verify that port 8000 is listening:
   ```bash
   curl http://localhost:8000/health/live
   ```

### Direct Port 8000 Access Refused
This is intentional. In Phase 2, direct host-port mapping `127.0.0.1:8000:8000` was removed from Docker Compose to ensure Nginx is the single external entry point. All external traffic must go through port `8080` (or port `3000` via Vite proxy).
