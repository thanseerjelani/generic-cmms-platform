# MaintOps — Team Docker & Shared Database Setup Guide

This guide explains how to run the local Docker backend stack cleanly when multiple developers share the central PostgreSQL server (`172.18.7.91`, database `cmms_v1`).

---

## 1. Why We Split API-Only vs. Full-Stack Mode

All three services (`main-backend`, `pm-scheduler`, `notification-service`) use PostgreSQL's **transactional outbox pattern** for events. That means:
- **Only one machine** (the **Primary Worker Host**, e.g. the lead dev PC or server) needs RabbitMQ and the 6 background worker containers running against `cmms_v1`.
- **All other developers** only need the **4 API containers** (`api-gateway`, `main-backend`, `pm-scheduler`, `notification-service`).
- Running API-only mode cuts each developer's Docker footprint from **11 containers → 4 containers**, reduces `cmms_v1` database connections, and avoids duplicate background workers racing on the same database rows.

| Group | Containers | Who Runs It |
| :--- | :--- | :--- |
| **API Stack (4 containers)** | `api-gateway`, `main-backend`, `pm-scheduler`, `notification-service` | **Every developer** |
| **Workers & Broker (7+ containers)** | `rabbitmq`, `mailpit`, `main-backend-outbox-publisher`, `main-backend-wo-consumer`, `pm-scheduler-evaluator`, `pm-scheduler-outbox-publisher`, `pm-scheduler-core-consumer`, `notification-service-consumer` | **Primary Worker Host only (1 machine)** |

---

## 2. Commands for Colleagues (API-Only Mode — Recommended)

Because `api-gateway` in `deployments/docker-compose/local/docker-compose.yml` depends on `main-backend`, `pm-scheduler`, and `notification-service`, starting `api-gateway` automatically starts **only those 4 API containers**.

### First-Time Start (or Normal Start)
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d api-gateway
```

### If You Previously Ran the Full Stack (Stop Duplicate Workers First)
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml down
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d api-gateway
```

### After Pulling Backend Code Changes
```powershell
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d --build api-gateway
```

---

## 3. Commands for the Primary Worker Host (1 Machine Only)

Keep the full stack running on **one** designated machine so `pm-scheduler-evaluator`, outbox publishers, and event consumers stay active for `cmms_v1`:

```powershell
# Start full stack (API + RabbitMQ + Mailpit + all 6 workers)
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d

# Rebuild after backend code changes
docker compose --env-file .env -f deployments/docker-compose/local/docker-compose.yml up -d --build
```

---

## 4. Database Connection Pool Settings (`.env`)

To keep idle connections low on the shared PostgreSQL server, `.env` and `.env.example` configure smaller pool sizes (with matching defaults in `docker-compose.yml`):

```env
DB_POOL_SIZE=2
DB_MAX_OVERFLOW=3
```

---

## 5. Monitoring & Cleaning Idle Connections on the DB Server (`UBUSMC`)

> **Important:** Never run `kill -9` on Linux `postgres` processes — always use `pg_terminate_backend(pid)` filtered to `datname = 'cmms_v1'` so other databases on the server are unaffected.

### Check `cmms_v1` Connections by IP & State
```bash
sudo -u postgres psql -c "
SELECT client_addr, state, count(*)
FROM pg_stat_activity
WHERE datname = 'cmms_v1'
GROUP BY client_addr, state
ORDER BY count(*) DESC;
"
```

### Terminate Stale `idle` Connections on `cmms_v1` (Older Than 5 Minutes)
```bash
sudo -u postgres psql -c "
SELECT pg_terminate_backend(pid)
FROM pg_stat_activity
WHERE datname = 'cmms_v1'
  AND state = 'idle'
  AND state_change < now() - interval '5 minutes'
  AND pid <> pg_backend_pid();
"
```

### Check Actual Server RAM Usage
```bash
free -h
```
