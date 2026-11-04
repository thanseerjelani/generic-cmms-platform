# Generic CMMS Platform — Developer Onboarding & Setup Guide

Welcome to the **Generic Industrial Maintenance Platform (CMMS)** project! This document provides a complete, step-by-step setup guide for developers to clone the repository, set up the database, install all backend and frontend dependencies, run the application locally, and run tests.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Step 1: Clone the Repository](#step-1-clone-the-repository)
3. [Step 2: Environment Configuration](#step-2-environment-configuration)
4. [Step 3: Database Setup (PostgreSQL)](#step-3-database-setup-postgresql)
5. [Step 4: Backend Setup (`main-backend`)](#step-4-backend-setup-main-backend)
6. [Step 5: Frontend Setup (`web-frontend`)](#step-5-frontend-setup-web-frontend)
7. [Step 6: Verification & Endpoints](#step-6-verification--endpoints)
8. [Step 7: Testing & Code Quality Checks](#step-7-testing--code-quality-checks)
9. [Common Troubleshooting & Tips](#common-troubleshooting--tips)

---

## 1. Prerequisites

Ensure you have the following installed on your development machine:

| Tool | Recommended Version | Verify Command |
|---|---|---|
| **Git** | 2.30+ | `git --version` |
| **Python** | 3.10+ (3.10 to 3.12) | `python --version` or `python3 --version` |
| **Node.js** | 18.x or 20.x (LTS) | `node --version` |
| **npm** | 9.x or 10.x | `npm --version` |
| **PostgreSQL** | 14+ (Local service or Docker) | `psql --version` or `docker --version` |

---

## 2. Step 1: Clone the Repository

Open your terminal or command prompt and clone the repository:

```bash
git clone https://github.com/thanseerjelani/generic-cmms-platform.git
cd generic-cmms-platform
```

---

## 3. Step 2: Environment Configuration

The application uses environment variables for database credentials, JWT secret keys, and application settings.

### 3.1 Create Root `.env`

Copy the sample environment file `.env.example` to `.env` in the repository root:

- **Windows (PowerShell):**
  ```powershell
  Copy-Item .env.example .env
  ```
- **macOS / Linux (Bash):**
  ```bash
  cp .env.example .env
  ```
- **Windows (CMD):**
  ```cmd
  copy .env.example .env
  ```

### 3.2 Update Required Variables in `.env`

Open `.env` in your code editor and verify/adjust the following values:

1. **Database credentials:**
   ```env
   POSTGRES_HOST=localhost
   POSTGRES_PORT=5432
   POSTGRES_DB=generic_cmms_v1(As per your convinience) 
   POSTGRES_USER=postgres
   POSTGRES_PASSWORD=your_postgres_password
   ```
   *(Ensure these match your local PostgreSQL instance).*

2. **Generate a Secure JWT Secret:**
   Run the following Python one-liner to generate a strong 64-byte random hex string:
   ```bash
   python -c "import secrets; print(secrets.token_hex(64))"
   ```
   Paste the generated string into `.env`:
   ```env
   JWT_SECRET=your_generated_64_byte_hex_string_here
   ```

### 3.3 (Optional) Frontend `.env`

The frontend has a Vite proxy configured to forward `/api` and `/health` requests to `http://localhost:8000`. If you wish to explicitly set frontend environment variables:

- **Windows (PowerShell):**
  ```powershell
  Copy-Item web-frontend/.env.example web-frontend/.env
  ```
- **macOS / Linux (Bash):**
  ```bash
  cp web-frontend/.env.example web-frontend/.env
  ```

---

## 4. Step 3: Database Setup (PostgreSQL)

You can run PostgreSQL either natively on your machine or via a quick Docker container.

### Option A: Using Docker (Recommended for quick start)

If you have Docker installed, you can spin up PostgreSQL in seconds:

```bash
docker run --name cmms-postgres -e POSTGRES_DB=generic_cmms_v1 -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -p 5432:5432 -d postgres:16
```

### Option B: Using Local Native PostgreSQL

If PostgreSQL is installed locally, ensure the service is running and create the target database:

```bash
# Connect using psql
psql -U postgres

# In psql prompt:
CREATE DATABASE generic_cmms_v1;
\q
```

---

## 5. Step 4: Backend Setup (`main-backend`)

The Core Domain API is built with **FastAPI**, **SQLAlchemy 2.0**, and **Alembic**.

### 5.1 Navigate to `main-backend`

```bash
cd main-backend
```

### 5.2 Create and Activate a Python Virtual Environment

- **Windows (PowerShell):**
  ```powershell
  python -m venv .venv
  .\.venv\Scripts\Activate.ps1
  ```
  *(Note: If PowerShell displays a script execution policy error, run `Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser` once).*

- **Windows (CMD):**
  ```cmd
  python -m venv .venv
  .\.venv\Scripts\activate.bat
  ```

- **macOS / Linux:**
  ```bash
  python3 -m venv .venv
  source .venv/bin/activate
  ```

### 5.3 Install Backend Dependencies

Upgrade pip and install the package in editable mode along with development dependencies:

```bash
python -m pip install --upgrade pip
pip install -e ".[dev]"
```

### 5.4 Run Database Migrations

Apply Alembic migrations to create tables and seed initial roles and permissions:

```bash
alembic upgrade head
```

### 5.5 Start the Backend Development Server

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

The backend server is now running at `http://127.0.0.1:8000`.

---

## 6. Step 5: Frontend Setup (`web-frontend`)

The Web application is built with **React 18**, **TypeScript**, **Vite**, and **Tailwind CSS**.

### 6.1 Open a New Terminal and Navigate to `web-frontend`

Open a **separate** terminal window (keep the backend server running) from the root folder:

```bash
cd web-frontend
```

### 6.2 Install Node Dependencies

```bash
npm install
```

### 6.3 Start Vite Development Server

```bash
npm run dev
```

The frontend development server will start at `http://localhost:3000`.

---

## 7. Step 6: Verification & Endpoints

Once both servers are running:

| Service / Interface | URL | Description |
|---|---|---|
| **Web Frontend UI** | [http://localhost:3000](http://localhost:3000) | Main React web application |
| **Interactive API Docs (Swagger UI)** | [http://localhost:8000/api/docs](http://localhost:8000/api/docs) | Test backend endpoints directly in browser |
| **Alternative API Docs (ReDoc)** | [http://localhost:8000/api/redoc](http://localhost:8000/api/redoc) | Clean API schema reference |
| **Backend Liveness Health Check** | [http://localhost:8000/health/live](http://localhost:8000/health/live) | Confirms backend is healthy (`{"status": "ok"}`) |
| **Backend Readiness Health Check** | [http://localhost:8000/health/ready](http://localhost:8000/health/ready) | Confirms database connectivity |

---

## 8. Step 7: Testing & Code Quality Checks

Before submitting pull requests, run linting, type-checking, and tests.

### Backend Tests & Checks (`main-backend/`)

With the virtual environment activated:

```bash
cd main-backend

# 1. Run unit and integration tests
pytest

# 2. Check linting and formatting rules
ruff check .

# 3. Static type checking
mypy app
```

### Frontend Tests & Checks (`web-frontend/`)

```bash
cd web-frontend

# 1. TypeScript type checking
npm run typecheck

# 2. ESLint checks
npm run lint

# 3. Unit / component tests with Vitest
npm test

# 4. Production build check
npm run build
```

---

## 9. Common Troubleshooting & Tips

### 1. PowerShell Script Execution Error on Windows
- **Error:** `File ... .venv\Scripts\Activate.ps1 cannot be loaded because running scripts is disabled on this system.`
- **Fix:** Run this command in PowerShell as user:
  ```powershell
  Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
  ```

### 2. Database Connection Refused / Auth Failed
- **Error:** `psycopg.OperationalError: connection failed`
- **Fix:**
  - Check if PostgreSQL service or Docker container is active: `docker ps`
  - Verify that `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, and `POSTGRES_PASSWORD` in your `.env` match your actual PostgreSQL credentials.

### 3. Alembic Migration Errors
- **Error:** `Target database is not up to date` or schema mismatch.
- **Fix:** Ensure your database user has permission to create schemas, then run:
  ```bash
  alembic upgrade head
  ```

### 4. Port Conflicts
- If port `8000` is already in use:
  ```bash
  uvicorn app.main:app --reload --port 8080
  ```
  *(Update `vite.config.ts` proxy target if you change the backend port).*
- If port `3000` is already in use, Vite will automatically suggest or switch to the next available port (e.g. `3001`).

---

**Happy coding! If you encounter issues not covered in this guide, reach out to the project lead or submit an issue.**
