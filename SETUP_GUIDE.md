# Generic CMMS Platform — Developer Onboarding & Setup Guide

Welcome to the **Generic Industrial Maintenance Platform (CMMS / MaintOps)** project! This document provides a complete, step-by-step setup guide for developers.

The platform architecture includes:
- **`main-backend`**: Core domain API (FastAPI, SQLAlchemy 2.0, PostgreSQL, Transactional Outbox).
- **`notification-service`**: Microservice for email templating, RabbitMQ event consumption, and SMTP dispatch.
- **`web-frontend`**: Single-page application (React 18, TypeScript, Vite, Tailwind CSS).
- **`api-gateway`**: Reverse proxy and rate limiter (Nginx on port `8080`).
- **`rabbitmq`**: Asynchronous message broker (AMQP on port `5672`, Management UI on `15672`).
- **`mailpit`**: Zero-configuration local SMTP testing server (SMTP on `1025`, Web Inbox on `8025`).
- **`postgresql`**: Primary relational database (`generic_cmms_v1` on port `5432`).

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Environment Configuration (`.env`)](#2-environment-configuration-env)
3. [Option 1: 100% Docker Setup (Full Platform in Containers)](#option-1-100-docker-setup-full-platform-in-containers)
4. [Option 2: Hybrid Development Setup (Recommended for Daily Dev)](#option-2-hybrid-development-setup-recommended-for-daily-dev)
5. [Option 3: 100% Native Setup (Completely Docker-Free)](#option-3-100-native-setup-completely-docker-free)
6. [Port & URL Reference Matrix](#6-port--url-reference-matrix)
7. [Testing & Quality Verification](#7-testing--quality-verification)
8. [Common Troubleshooting & Tips](#8-common-troubleshooting--tips)

---

## 1. Prerequisites

Ensure you have the following installed on your development machine:

| Tool | Recommended Version | Verify Command |
|---|---|---|
| **Git** | 2.30+ | `git --version` |
| **Python** | 3.10 to 3.12 | `python --version` |
| **Node.js** | 18.x or 20.x+ (LTS) | `node --version` |
| **npm** | 9.x or 10.x+ | `npm --version` |
| **Docker Desktop** | Latest (WSL2 engine on Windows) | `docker --version` |
| **PostgreSQL** | 14+ (Local native service or Docker) | `psql --version` |

---

## 2. Environment Configuration (`.env`)

The platform uses a unified root `.env` file for credentials, keys, and networking.

### 2.1 Create Root `.env`
Copy the sample environment file `.env.example` to `.env` in the repository root:
- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```
- **macOS / Linux:**
  ```bash
  cp .env.example .env
  ```

### 2.2 Verify Key Settings in `.env`
Open `.env` and verify the core variables:

```env
# Database Settings
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
POSTGRES_DB=generic_cmms_v1
POSTGRES_USER=postgres
POSTGRES_PASSWORD=postgres

# RabbitMQ Settings (Local Dev Broker)
RABBITMQ_USER=cmms_app
RABBITMQ_PASSWORD=change-me-before-use
RABBITMQ_PORT=5672
RABBITMQ_MGMT_PORT=15672

# Notification Service Variables
NOTIFICATION_RABBITMQ_HOST=127.0.0.1
NOTIFICATION_RABBITMQ_PORT=5672
NOTIFICATION_RABBITMQ_USER=cmms_app
NOTIFICATION_RABBITMQ_PASSWORD=change-me-before-use

# Encryption Handoff Key (32-byte hex for AES-256-GCM token protection)
INVITATION_HANDOFF_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
INVITATION_HANDOFF_KEY_ID=k1

# Internal Service API Key
INTERNAL_SERVICE_API_KEY=dev-internal-service-key-change-in-production

# Mailpit (Local SMTP)
NOTIFICATION_SMTP_HOST=127.0.0.1
NOTIFICATION_SMTP_PORT=1025
```

---

## Option 1: 100% Docker Setup (Full Platform in Containers)

Use this option to spin up the entire platform stack (Postgres, RabbitMQ, Mailpit, Main Backend, Notification Service, Workers, and Nginx Gateway) in Docker containers with a single command.

### 1.1 Start Docker Desktop
Ensure Docker Desktop is running on your machine.

### 1.2 Start Core Stack
Run from the repository root:
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d
```

This starts:
- `rabbitmq` (AMQP: 5672, UI: 15672)
- `mailpit` (SMTP: 1025, Inbox UI: 8025)
- `main-backend` (internal 8000)
- `main-backend-outbox-publisher` (background worker)
- `notification-service-migrate` (runs schema migrations)
- `notification-service` (internal 8000)
- `notification-service-consumer` (background worker)
- `pm-scheduler` (internal 8000, exposed 8001)
- `api-gateway` (Nginx exposed on `http://localhost:8080`)

### 1.3 Enable Automatic Email Dispatcher (Optional)
By default, `notification-dispatcher` is held under the `dispatcher` profile to prevent background polling during tests. To start continuous email delivery to Mailpit:
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml --profile dispatcher up -d notification-dispatcher
```

### 1.4 Start Frontend (Web UI)
Open a terminal in `web-frontend`:
```powershell
cd web-frontend
npm install
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser. Requests from the browser route automatically:
`Browser (:3000) -> Vite Proxy -> API Gateway (:8080) -> Main Backend (:8000)`

### 1.5 Docker Management Commands
- **View Container Status:**
  ```powershell
  docker compose -f deployments/docker-compose/local/docker-compose.yml ps
  ```
- **Follow Logs:**
  ```powershell
  docker compose -f deployments/docker-compose/local/docker-compose.yml logs -f main-backend
  docker compose -f deployments/docker-compose/local/docker-compose.yml logs -f notification-service-consumer
  ```
- **Stop All Containers:**
  ```powershell
  docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml down
  ```

---

## Option 2: Hybrid Development Setup (Recommended for Daily Dev)

In this workflow, infrastructure services (`rabbitmq` and `mailpit`) run inside Docker, while your **application code runs natively on Windows/macOS/Linux** in Python virtual environments and Node. This gives you:
- Instant hot-reloading on code changes (no rebuilding Docker images).
- Direct step-through debugging in VS Code.
- Ultra-fast test iteration.

### 2.1 Start Only Infrastructure in Docker
Start only RabbitMQ and Mailpit:
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d rabbitmq mailpit
```

### 2.2 Ensure Native PostgreSQL is Running
Verify your local PostgreSQL instance is running on port `5432` with database `generic_cmms_v1`.

### 2.3 Run Database Migrations
Run both Main Backend and Notification Service migrations:
```powershell
# 1. Main Backend migrations
cd main-backend
.\.venv\Scripts\activate
alembic upgrade head
cd ..

# 2. Notification Service migrations
cd notification-service
.\.venv\Scripts\activate
alembic upgrade head
cd ..
```

### 2.4 Understanding the Backend Services vs. Background Workers

> [!IMPORTANT]
> **Does `uvicorn app.main:app` run everything?**
> **No.** Running `uvicorn app.main:app` only starts the **FastAPI HTTP server** (which serves REST endpoints and health checks).
>
> The event and email pipeline relies on **3 independent background worker processes**:
> 1. **`outbox_publisher`** (`main-backend`): Continuously polls PostgreSQL outbox table and publishes events to RabbitMQ.
> 2. **`event_consumer`** (`notification-service`): Maintains a live AMQP connection to RabbitMQ, consumes incoming events, and creates records in `notification_jobs`.
> 3. **`email_dispatcher`** (`notification-service`): Periodically claims pending notification jobs and sends emails via SMTP to Mailpit.
>
> If you only run `uvicorn app.main:app` without the workers, database mutations will succeed, but no events will be sent to RabbitMQ and no emails will be delivered to Mailpit.

---

### 2.5 One-Command Local Dev Launcher (`start-local-dev.ps1`)

To avoid manually opening 4–5 separate terminal windows and running commands in each, use the automated PowerShell runner **`start-local-dev.ps1`** provided in the repository root.

#### Quick Usage:
- **Run all backend services & workers (with Windows Terminal tabs or separate windows):**
  ```powershell
  .\start-local-dev.ps1
  ```
- **Start Docker infrastructure (RabbitMQ + Mailpit) and all backend workers in one command:**
  ```powershell
  .\start-local-dev.ps1 -DockerInfra
  ```
- **Launch backend services, workers, AND the Web Frontend:**
  ```powershell
  .\start-local-dev.ps1 -DockerInfra -WithFrontend
  ```

#### How `start-local-dev.ps1` works:
If **Windows Terminal (`wt.exe`)** is installed, it opens a clean tabbed workspace with tabs for:
1. `Main Backend API` (`uvicorn app.main:app --port 8000`)
2. `Outbox Publisher` (`python -m app.workers.outbox_publisher`)
3. `Notification Consumer` (`python -m app.workers.event_consumer`)
4. `Email Dispatcher` (`python -m app.workers.email_dispatcher`)
5. *(Optional)* `Web Frontend` (`npm run dev`)

If Windows Terminal is not installed, it safely falls back to launching separate focused PowerShell windows.

#### Full Source of `start-local-dev.ps1`:
```powershell
<#
.SYNOPSIS
    Generic CMMS Platform — Local Native Development Launcher
.DESCRIPTION
    Launches Main Backend, Outbox Publisher, Notification Consumer, and Email Dispatcher
    in separate windows/tabs for native development on Windows.
#>

[CmdletBinding()]
param(
    [switch]$WithFrontend,
    [switch]$DockerInfra
)

$ErrorActionPreference = "Stop"
$RootDir = $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   Generic CMMS Platform — Local Dev Launcher             " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Optionally start Docker infrastructure (RabbitMQ + Mailpit)
if ($DockerInfra) {
    Write-Host "[1/5] Starting RabbitMQ & Mailpit in Docker..." -ForegroundColor Yellow
    docker compose --env-file "$RootDir\.env" -f "$RootDir\deployments\docker-compose\local\docker-compose.yml" up -d rabbitmq mailpit
}

# 2. Check Virtual Environments
$MainBackendVenv = "$RootDir\main-backend\.venv\Scripts\Activate.ps1"
$NotificationVenv = "$RootDir\notification-service\.venv\Scripts\Activate.ps1"

if (-not (Test-Path $MainBackendVenv)) {
    Write-Error "main-backend virtualenv not found at '$MainBackendVenv'. Run 'python -m venv .venv' inside main-backend first."
}

if (-not (Test-Path $NotificationVenv)) {
    Write-Error "notification-service virtualenv not found at '$NotificationVenv'. Run 'python -m venv .venv' inside notification-service first."
}

Write-Host "[2/5] Verified Python virtual environments." -ForegroundColor Green

# 3. Detect Windows Terminal (wt.exe) or standard PowerShell
$HasWT = Get-Command wt.exe -ErrorAction SilentlyContinue

if ($HasWT) {
    Write-Host "[3/5] Windows Terminal detected. Launching tabbed workspace..." -ForegroundColor Green
    
    # Launch tabbed session in Windows Terminal
    $wtArgs = @(
        "-w", "cmms-dev", "new-tab", "--title", "Main Backend API", "-d", "$RootDir\main-backend", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload;",
        ";", "new-tab", "--title", "Outbox Publisher", "-d", "$RootDir\main-backend", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.outbox_publisher;",
        ";", "new-tab", "--title", "Notification Consumer", "-d", "$RootDir\notification-service", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.event_consumer;",
        ";", "new-tab", "--title", "Email Dispatcher", "-d", "$RootDir\notification-service", "powershell", "-NoExit", "-Command", ".\.venv\Scripts\activate; python -m app.workers.email_dispatcher;"
    )

    if ($WithFrontend) {
        $wtArgs += @(";", "new-tab", "--title", "Web Frontend", "-d", "$RootDir\web-frontend", "powershell", "-NoExit", "-Command", "npm run dev;")
    }

    Start-Process wt.exe -ArgumentList $wtArgs
} else {
    Write-Host "[3/5] Windows Terminal not found. Launching separate PowerShell windows..." -ForegroundColor Yellow

    # Launch separate windows
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\main-backend`"; .\.venv\Scripts\activate; Write-Host '--- Main Backend API (Port 8000) ---' -ForegroundColor Cyan; uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\main-backend`"; .\.venv\Scripts\activate; Write-Host '--- Outbox Publisher Worker ---' -ForegroundColor Yellow; python -m app.workers.outbox_publisher"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\notification-service`"; .\.venv\Scripts\activate; Write-Host '--- Notification Event Consumer ---' -ForegroundColor Magenta; python -m app.workers.event_consumer"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\notification-service`"; .\.venv\Scripts\activate; Write-Host '--- Email Dispatcher Worker ---' -ForegroundColor Green; python -m app.workers.email_dispatcher"

    if ($WithFrontend) {
        Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$RootDir\web-frontend`"; Write-Host '--- Web Frontend (Port 3000) ---' -ForegroundColor Blue; npm run dev"
    }
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "All background services and workers have been launched!" -ForegroundColor Green
Write-Host "  - Main Backend API : http://localhost:8000/api/docs" -ForegroundColor Gray
Write-Host "  - Outbox Publisher : Active (syncs DB -> RabbitMQ)" -ForegroundColor Gray
Write-Host "  - Event Consumer   : Active (syncs RabbitMQ -> Notification DB)" -ForegroundColor Gray
Write-Host "  - Email Dispatcher : Active (dispatches to Mailpit :1025)" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan
```

---

### 2.6 Manual Step-by-Step (If Running Without the Script)

If you prefer to start each process manually in separate terminal tabs:

- **Terminal 1: Main Backend API**
  ```powershell
  cd main-backend
  .\.venv\Scripts\activate
  uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
  ```

- **Terminal 2: Outbox Publisher Worker** (Publishes outbox events to RabbitMQ)
  ```powershell
  cd main-backend
  .\.venv\Scripts\activate
  python -m app.workers.outbox_publisher
  ```

- **Terminal 3: Notification Event Consumer** (Consumes events from RabbitMQ)
  ```powershell
  cd notification-service
  .\.venv\Scripts\activate
  python -m app.workers.event_consumer
  ```

- **Terminal 4: Notification Email Dispatcher** (Dispatches emails to Mailpit)
  ```powershell
  cd notification-service
  .\.venv\Scripts\activate
  python -m app.workers.email_dispatcher
  ```

### 2.7 Start Web Frontend
In `web-frontend/vite.config.ts`, ensure the proxy points to `http://127.0.0.1:8000` (or `8080` if using API Gateway):
```powershell
cd web-frontend
npm install
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)**.

---

## Option 3: 100% Native Setup (Completely Docker-Free)

If you do not want to use Docker at all, you can run all components directly as native Windows services / binaries.

### 3.1 Install Native Tools on Windows
1. **PostgreSQL**: Install PostgreSQL 14+ via Windows Installer from [postgresql.org](https://www.postgresql.org/download/windows/).
   - Ensure the service is running on port `5432`.
   - Create database: `CREATE DATABASE generic_cmms_v1;`.
2. **RabbitMQ**:
   - Download & install **Erlang/OTP for Windows** from [erlang.org](https://www.erlang.org/downloads).
   - Download & install **RabbitMQ Server for Windows** from [rabbitmq.com](https://www.rabbitmq.com/docs/install-windows).
   - Enable Management UI via Command Prompt (Admin):
     ```cmd
     rabbitmq-plugins enable rabbitmq_management
     ```
   - RabbitMQ will run as a native Windows service on port `5672` (AMQP) and `15672` (UI).
3. **Mailpit**:
   - Download `mailpit-windows-amd64.zip` from [Mailpit GitHub Releases](https://github.com/axllent/mailpit/releases).
   - Extract `mailpit.exe` to a preferred tools directory (e.g. `C:\Tools\mailpit.exe`).
   - Run `mailpit.exe` in a terminal window (listens on `1025` SMTP, `8025` Web UI).

### 3.2 Configure `.env` for Native Host
In `.env`, point all service hosts to `127.0.0.1`:
```env
POSTGRES_HOST=127.0.0.1
POSTGRES_PORT=5432
NOTIFICATION_RABBITMQ_HOST=127.0.0.1
NOTIFICATION_RABBITMQ_PORT=5672
NOTIFICATION_SMTP_HOST=127.0.0.1
NOTIFICATION_SMTP_PORT=1025
```

### 3.3 Create Virtual Environments & Install Dependencies

```powershell
# 1. Main Backend
cd main-backend
python -m venv .venv
.\.venv\Scripts\activate
pip install -e ".[dev]"
alembic upgrade head
cd ..

# 2. Notification Service
cd notification-service
python -m venv .venv
.\.venv\Scripts\activate
pip install -e ".[dev]"
alembic upgrade head
cd ..

# 3. Web Frontend
cd web-frontend
npm install
cd ..
```

### 3.4 Adjust Frontend Proxy Target
Because Nginx API Gateway is omitted in 100% native mode, configure Vite to proxy directly to `main-backend` on port `8000`:
In `web-frontend/vite.config.ts`:
```ts
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
```

### 3.5 Launch All Terminals
Run the 5 processes in separate terminal tabs:
1. `mailpit.exe`
2. `cd main-backend; .\.venv\Scripts\activate; uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`
3. `cd main-backend; .\.venv\Scripts\activate; python -m app.workers.outbox_publisher`
4. `cd notification-service; .\.venv\Scripts\activate; python -m app.workers.event_consumer`
5. `cd web-frontend; npm run dev`

---

## 6. Port & URL Reference Matrix

| Service | Protocol / Port | Localhost URL | Default Credentials | Description |
|---|---|---|---|---|
| **Web Frontend** | HTTP `3000` | [http://localhost:3000](http://localhost:3000) | — | React Web Application |
| **API Gateway** | HTTP `8080` | [http://localhost:8080](http://localhost:8080) | — | Nginx Gateway (Docker mode) |
| **Main Backend** | HTTP `8000` | [http://localhost:8000/api/docs](http://localhost:8000/api/docs) | — | FastAPI Swagger Docs |
| **Notification API** | HTTP `8002` / `8000` | [http://localhost:8000/health/ready](http://localhost:8000/health/ready) | — | Health & internal delivery status |
| **PM Scheduler** | HTTP `8001` | [http://localhost:8001/health/live](http://localhost:8001/health/live) | — | Preventive Maintenance Daemon |
| **RabbitMQ UI** | HTTP `15672` | [http://localhost:15672](http://localhost:15672) | `cmms_app` / `change-me-before-use` | RabbitMQ Management Console |
| **RabbitMQ AMQP** | TCP `5672` | `amqp://localhost:5672` | `cmms_app` / `change-me-before-use` | Event Broker Messaging |
| **Mailpit Inbox** | HTTP `8025` | [http://localhost:8025](http://localhost:8025) | *(none)* | Web Email Inbox |
| **Mailpit SMTP** | TCP `1025` | `localhost:1025` | *(none)* | Outbound SMTP capture |
| **PostgreSQL** | TCP `5432` | `localhost:5432` | `postgres` / `postgres` | Database (`generic_cmms_v1`) |

---

## 7. Testing & Quality Verification

Run these suites before committing changes or opening pull requests:

### Backend Tests (`main-backend/`)
```powershell
cd main-backend
.\.venv\Scripts\activate
pytest
ruff check .
mypy app
```

### Notification Service Tests (`notification-service/`)
```powershell
cd notification-service
.\.venv\Scripts\activate
pytest
ruff check .
```

### Frontend Checks (`web-frontend/`)
```powershell
cd web-frontend
npm run typecheck
npm run lint
npm test
npm run build
```

---

## 8. Common Troubleshooting & Tips

### 1. RabbitMQ Login Failed (`Not_Authorized`)
- **Cause:** Typing `cmms-app` with a dash instead of an underscore.
- **Solution:**
  - **Username:** `cmms_app` (with underscore)
  - **Password:** `change-me-before-use`

### 2. Emails Not Showing Up in Mailpit
- In local development, the `notification-dispatcher` worker runs on demand or in background.
- If using Docker, ensure the dispatcher profile is enabled:
  ```powershell
  docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml --profile dispatcher up -d notification-dispatcher
  ```
- If running locally, ensure `python -m app.workers.email_dispatcher` is running in its terminal.
- Check Mailpit Web UI at **[http://127.0.0.1:8025](http://127.0.0.1:8025)**.

### 3. Windows PowerShell Script Execution Policy
- **Error:** `Activate.ps1 cannot be loaded because running scripts is disabled.`
- **Solution:** Run once in PowerShell:
  ```powershell
  Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
  ```

### 4. Database Connection Refused
- Verify PostgreSQL is running on port `5432`:
  ```powershell
  Get-NetTCPConnection -LocalPort 5432
  ```
- Verify `POSTGRES_DB=generic_cmms_v1` exists in your database.

---
