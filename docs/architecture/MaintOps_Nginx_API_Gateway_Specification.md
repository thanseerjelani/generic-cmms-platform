# MaintOps — Nginx API Gateway Specification (Phase 1)

**Document ID:** `DOC-ARCH-2026-GATEWAY-V1`  
**Milestone:** Pre-Assets Infrastructure & Integration  
**Phase:** Phase 1 — Nginx API Gateway Foundation  
**Status:** IMPLEMENTED BASELINE  

---

## 1. Architectural Scope & Purpose

This specification establishes the centralized edge API Gateway for MaintOps using Nginx (`nginx:1.30.7-alpine`).

In Phase 1, the gateway provides:
- Single local entry point (`http://127.0.0.1:8080`).
- Reverse proxy routing to `main-backend:8000`.
- Dual-tier per-client-IP rate limiting (General API vs. Authentication).
- Request ID generation (`$request_id`) and bi-directional propagation.
- Forwarding of incoming authorization headers and HTTP-only session refresh cookies.
- Request size buffering up to 25 MB for bulk imports and attachments.
- Structured JSON access logging to stdout with sensitive credential redaction.
- Gateway health monitoring (`GET /health/gateway`).

---

## 2. Ingress & Routing Topology

```mermaid
flowchart TD
    subgraph ClientLayer["Clients (Phase 1 Baseline)"]
        Browser["Web Browser (Phase 2 Migration)"]
        Curl["API / Integration Test Clients"]
    end

    subgraph GatewayContainer["Nginx API Gateway (:80 -> Host 8080)"]
        Router{"Route Matcher"}
        GWHealth["GET /health/gateway<br>Local JSON 200"]
        RateGen["limit_req: api_general_limit<br>(20 r/s, burst 40 nodelay)"]
        RateAuth["limit_req: auth_login_limit<br>(5 r/s, burst 10 nodelay)"]
        NotFound["Catch-all /*<br>JSON 404"]
    end

    subgraph UpstreamServices["Docker Internal Network (cmms_internal)"]
        Backend["main-backend:8000<br>• Core Domain & Identity<br>• RBAC Authorization<br>• Database Sessions"]
    end

    Curl -->|127.0.0.1:8080| Router
    Browser -.->|Phase 2 Target| Router

    Router -->|/health/gateway| GWHealth
    Router -->|/health/live, /health/ready| Backend
    Router -->|/api/v1/auth/login| RateAuth
    Router -->|/api/v1/*| RateGen
    Router -->|Unmatched paths| NotFound

    RateAuth -->|Proxy Pass + Set-Cookie| Backend
    RateGen -->|Proxy Pass + Authorization| Backend
```

---

## 3. Configuration Directives & Parameters

### 3.1 Rate Limiting Architecture
- **General API Limit (`api_general_limit`)**:
  - Key: `$binary_remote_addr` (IPv4: 4 bytes, IPv6: 16 bytes).
  - Memory: `10m` (~160,000 unique client IPs).
  - Sustained Rate: `20r/s`.
  - Burst: `40 nodelay` (allows immediate processing of UI tab switches or bulk queries without artificial delay).
- **Authentication Login Limit (`auth_login_limit`)**:
  - Endpoint: `POST /api/v1/auth/login`.
  - Sustained Rate: `5r/s`.
  - Burst: `10 nodelay`.
  - Target: Protects against credential stuffing and brute-force attacks while permitting concurrent logins across shared corporate NATs.
  - Exemption: `/api/v1/auth/refresh` is **not** throttled by this limiter to allow normal concurrent session refresh queueing.

### 3.2 Request & Response Header Propagation
- `proxy_set_header Host $host;`
- `proxy_set_header X-Real-IP $remote_addr;`
- `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`
- `proxy_set_header X-Forwarded-Proto $scheme;`
- `proxy_set_header X-Request-ID $request_id;`
- `proxy_set_header Authorization $http_authorization;`
- `proxy_set_header Cookie $http_cookie;`
- `proxy_pass_header Set-Cookie;`
- `add_header X-Request-ID $request_id always;`

### 3.3 Limits & Timeouts
- **`client_max_body_size 25m;`**: Aligned with the 20 MB max file size configured in `main-backend` attachments and location spreadsheet import services, accommodating multipart MIME overhead.
- **Timeouts**:
  - `proxy_connect_timeout 5s;`
  - `proxy_send_timeout 30s;`
  - `proxy_read_timeout 30s;`
  - `client_body_timeout 15s;`
  - `client_header_timeout 15s;`

---

## 4. Phase 2 Transition Note
During Phase 1, `main-backend` retains its existing host port mapping `127.0.0.1:8000:8000` to prevent breaking the running Web Frontend (which proxies to `localhost:8000`). In Phase 2, `web-frontend` will be reconfigured to target the gateway port (`8080`), and direct host port exposure for `main-backend` will be eliminated.
