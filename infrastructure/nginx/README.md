# MaintOps API Gateway (Nginx)

This directory houses the centralized API Gateway and reverse proxy configuration for the MaintOps platform.

---

## 1. Directory Structure

```text
infrastructure/nginx/
├── nginx.conf              # Master Nginx configuration (events, logging, rate-limit zones, timeouts)
├── conf.d/
│   └── default.conf        # Upstream definitions, route matching, proxy headers, rate limiting
├── tls/
│   └── .gitkeep            # Placeholder for production TLS certificates (never commit private keys)
└── README.md               # Architecture, operational runbook, and security guidelines
```

---

## 2. Pinned Image & Runtime
- **Image:** `nginx:1.30.7-alpine` (official verified stable release).
- **Process Model:** Master process runs as `root` (UID 0) to manage sockets and bind privileged port 80. Worker processes run strictly as unprivileged user `nginx` (UID 101) per the `user nginx;` directive, with `worker_processes auto;` and `worker_connections 1024;`.

---

## 3. Reverse Proxy Routing (Phase 1 Baseline)

| Incoming Gateway Route | Target Upstream | Description | Rate Limit Policy |
|---|---|---|---|
| `GET /health/gateway` | Local Gateway | Local health probe returning `{"status":"ok","service":"api-gateway"}` | Unthrottled |
| `GET /health/live` | `main-backend:8000/health/live` | Process liveness check | Unthrottled |
| `GET /health/ready` | `main-backend:8000/health/ready` | Database connectivity readiness probe | Unthrottled |
| `POST /api/v1/auth/login` | `main-backend:8000/api/v1/auth/login` | User credential authentication | `auth_login_limit` (5 req/s, burst 10) |
| `/api/v1/*` | `main-backend:8000/api/v1/*` | All core business domain endpoints | `api_general_limit` (20 req/s, burst 40) |
| `ANY /*` (Unmatched) | Local Gateway | Catches undefined paths and returns JSON 404 | N/A |

*Note: In Phase 1, only `main-backend` is routed. Specialized microservices (`pm-scheduler`, `cbm-service`, `pdm-service`, `notification-service`) will be registered with dedicated path prefixes (e.g. `/api/v1/pm/*`, `/api/v1/notifications/*`) in subsequent phases.*

---

## 4. Rate Limiting Architecture

Rate limiting is enforced at the edge using Nginx's native `limit_req_zone` and `limit_req` directives based on client IP (`$binary_remote_addr`):

1. **General API Rate Limiting (`api_general_limit`)**:
   - Rate: `20r/s` (20 requests per second per IP).
   - Burst: `40` with `nodelay`.
   - Purpose: Smooths traffic spikes without artificial delay while preventing denial-of-service floods.
2. **Authentication Rate Limiting (`auth_login_limit`)**:
   - Rate: `5r/s` (5 requests per second per IP).
   - Burst: `10` with `nodelay`.
   - Purpose: Prevents automated brute-force attacks and credential stuffing on `/api/v1/auth/login` while accommodating concurrent shift logins from a shared office IP/NAT.
   - Note: `/api/v1/auth/refresh` is **not** subjected to this strict limiter, avoiding false throttling during concurrent silent token refreshes.
3. **Throttled Response**:
   - Status: HTTP 429 Too Many Requests.
   - Header: `Retry-After: 1` and `X-Request-ID: <id>`.
   - Body: `{"detail":"Too many requests. Please try again later."}`.

---

## 5. Headers & Cookie Forwarding

- **Request ID Tracing:** Every incoming request receives an Nginx-generated `$request_id` (32-character hex). It is injected upstream via `proxy_set_header X-Request-ID $request_id;` and returned in downstream response headers via `add_header X-Request-ID $request_id always;`.
- **Client IP & Scheme:** Propagates `Host`, `X-Real-IP`, `X-Forwarded-For`, and `X-Forwarded-Proto`.
- **Authentication & Cookies:**
  - Forwards `Authorization: Bearer <JWT>` header directly to `main-backend`. Nginx does not inspect or validate JWTs.
  - Forwards `Cookie: refresh_token=<token>` to upstream endpoints.
  - Preserves `Set-Cookie` response headers using `proxy_pass_header Set-Cookie;`, keeping HTTP-only session refresh cookies functional.

---

## 6. Request Limits & Timeouts

- **Body Size Limit:** `client_max_body_size 25m;` ensures support for 20 MB spreadsheet bulk imports and document attachments with multipart MIME overhead.
- **Timeouts:**
  - `proxy_connect_timeout 5s;`
  - `proxy_send_timeout 30s;`
  - `proxy_read_timeout 30s;`
  - `client_body_timeout 15s;`
  - `client_header_timeout 15s;`

---

## 7. Structured Access Logging

Access logs are emitted as structured JSON lines directly to `/var/log/nginx/access.log` (stdout in container):

```json
{
  "timestamp": "2026-11-20T12:00:00+00:00",
  "request_id": "a1b2c3d4e5f67890123456789abcdef0",
  "client_ip": "192.168.1.100",
  "http_method": "GET",
  "uri_path": "/api/v1/locations",
  "http_status": 200,
  "request_duration": 0.042,
  "upstream_addr": "172.28.0.3:8000",
  "upstream_status": 200,
  "upstream_duration": 0.041,
  "response_size": 2450,
  "user_agent": "Mozilla/5.0..."
}
```

**Privacy Guarantee:** Raw passwords, `Authorization` tokens, `Cookie` headers, request payloads, and query-string parameters (`?key=value`) are strictly excluded from logging. The `$uri` variable records only the normalized path component without query arguments.

---

## 8. Local Deployment & Verification

Start the local gateway stack using Docker Compose:

```bash
# 1. Start the stack from deployments/docker-compose/local
docker compose up -d

# 2. Check Gateway health
curl -f http://localhost:8080/health/gateway

# 3. Check proxied backend health through Gateway
curl -f http://localhost:8080/health/live
curl -f http://localhost:8080/health/ready
```

---

## 9. Web Frontend Integration (Phase 2)

The Web Frontend is integrated with the Nginx API Gateway via Vite's local development proxy:

### Target Request Path
`Browser` → `React Web Frontend` → `Vite Dev Proxy (:3000)` → `Nginx Gateway (127.0.0.1:8080)` → `Main Backend (main-backend:8000)`

### Development Configuration (`web-frontend/vite.config.ts`)
```typescript
server: {
  port: 3000,
  host: true,
  proxy: {
    '/api': {
      target: 'http://127.0.0.1:8080',
      changeOrigin: true,
    },
    '/health': {
      target: 'http://127.0.0.1:8080',
      changeOrigin: true,
    },
  },
}
```

### Environment URL Configuration (`web-frontend/.env.example`)
- **Local Development:** `VITE_API_BASE_URL` is omitted or set to `/api/v1` (relative). The browser targets the same-origin Vite server (`http://localhost:3000/api/v1`), which Vite proxies to Nginx Gateway on port 8080. This eliminates CORS complexities while ensuring all traffic exercises rate limiting and telemetry.
- **Production / Staging:** Set `VITE_API_BASE_URL` to the public Gateway origin (e.g. `https://gateway.example.com/api/v1`) or leave as relative path `/api/v1` when the frontend static assets are served behind the same reverse proxy.

### Single Entry Point Enforcement
The temporary host-port mapping (`127.0.0.1:8000:8000`) for `main-backend` has been removed from `deployments/docker-compose/local/docker-compose.yml`. Direct requests to `localhost:8000` fail with connection refused. All external API requests must enter via port 8080.

