# Generic CMMS Platform — Complete Swagger UI Testing Guide (Milestones 0–8)

**Service:** `main-backend` (FastAPI Core Domain & Identity Platform)  
**Base URL:** `http://127.0.0.1:8000`  
**Swagger UI:** [`http://127.0.0.1:8000/api/docs`](http://127.0.0.1:8000/api/docs)  
**ReDoc:** [`http://127.0.0.1:8000/api/redoc`](http://127.0.0.1:8000/api/redoc)  
**OpenAPI Specification:** [`http://127.0.0.1:8000/api/openapi.json`](http://127.0.0.1:8000/api/openapi.json)

---

## 1. Quick Start: Swagger Central Authorization

This API uses FastAPI's `HTTPBearer` security schemes. You do **not** need to manually type `Bearer ` in individual requests.

1. Open [`http://127.0.0.1:8000/api/docs`](http://127.0.0.1:8000/api/docs) in your browser.
2. Click the green **Authorize** 🔓 button at the top right.
3. For standard authenticated endpoints:
   - Under **AccessToken (http, Bearer)**, paste your raw JWT `access_token`.
   - Click **Authorize**, then **Close**. Swagger will automatically attach `Authorization: Bearer <token>` to all protected calls.
4. For setup finalization (`/api/v1/setup/organization`):
   - Under **SetupToken (http, Bearer)**, paste your raw `setup_token`.

> [!IMPORTANT]
> **Strict Password Policy Rules:**
> - Length: 8 to 128 characters.
> - **Whitespace is strictly forbidden:** Zero spaces, tabs, or newlines anywhere in the password.
> - Unicode glyphs and symbols are supported.
> - Standard mock passwords used in this guide:
>   - Admin: `IndustrialAdmin2026!`
>   - Manager: `ManagerSecret2026!`
>   - Technician: `TechStrong2026!`

---

## 2. Recommended End-to-End Testing Flow

Execute the endpoints in the following logical sequence:

```
[1. Health Checks] 
     ↓
[2. Setup Status & Admin Bootstrap] (POST /api/v1/setup/register-admin → setup_token)
     ↓
[3. Finalize Organization] (POST /api/v1/setup/organization → access_token)
     ↓
[4. Authorize in Swagger with Admin access_token]
     ↓
[5. Create Department] (POST /api/v1/departments → copy department_id)
     ↓
[6. Create Shift] (POST /api/v1/shifts → copy shift_id)
     ↓
[7. Invite Manager] (POST /api/v1/users/invitations → copy dev_raw_token)
     ↓
[8. Accept Manager Invitation] (POST /api/v1/invitations/accept)
     ↓
[9. Create Operational Team] (POST /api/v1/teams → copy team_id)
     ↓
[10. Add Members & Assign Team Lead] (POST /members, PUT /lead)
     ↓
[11. Role Assignment & Revocation Guardrails] (POST /roles, DELETE /roles)
```

---

## 3. Detailed Endpoint Reference & Mock Data

---

### Group 1: Health & Diagnostics

#### 1.1 `GET /health/live`
- **Description:** Liveness probe for container orchestration.
- **Security:** Public (No authorization required).
- **Swagger Action:** Click **Try it out** → **Execute**.

**Expected Response (`200 OK`):**
```json
{
  "status": "ok"
}
```

---

#### 1.2 `GET /health/ready`
- **Description:** Readiness probe; validates PostgreSQL database connectivity.
- **Security:** Public.

**Expected Response (`200 OK`):**
```json
{
  "status": "ready",
  "database": "ok"
}
```

---

### Group 2: Installation & First-Time Setup

#### 2.1 `GET /api/v1/setup/status`
- **Description:** Returns the singleton installation state (`NOT_STARTED`, `ADMIN_CREATED`, or `COMPLETED`).
- **Security:** Public.

**Expected Response (`200 OK`):**
```json
{
  "state": "COMPLETED",
  "is_completed": true,
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "admin_user_id": "a693bd60-e635-4ed9-b6d9-f23b7c521d8a"
}
```

---

#### 2.2 `POST /api/v1/setup/register-admin`
- **Description:** Initial bootstrap; registers the primary system Administrator. Allowed only when status is `NOT_STARTED`.
- **Security:** Public.

**Mock Request Body:**
```json
{
  "full_name": "Jane Doe",
  "email": "admin@plant.acme.com",
  "password": "IndustrialAdmin2026!",
  "confirm_password": "IndustrialAdmin2026!"
}
```

**Expected Response (`201 Created`):**
```json
{
  "user_id": "a693bd60-e635-4ed9-b6d9-f23b7c521d8a",
  "user_code": "USR-000001",
  "email": "admin@plant.acme.com",
  "setup_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "setup_token_expires_at": "2026-10-29T12:30:00Z"
}
```

---

#### 2.3 `POST /api/v1/setup/resume`
- **Description:** Re-issues a `setup_token` if bootstrap was interrupted in `ADMIN_CREATED` state.
- **Security:** Public.

**Mock Request Body:**
```json
{
  "email": "admin@plant.acme.com",
  "password": "IndustrialAdmin2026!"
}
```

---

#### 2.4 `GET /api/v1/setup/organization`
- **Description:** Verifies setup wizard progress and returns setup session context.
- **Security:** `SetupToken` (Authorize under **SetupToken** in Swagger).

**Expected Response (`200 OK`):**
```json
{
  "status": "ready_for_organization_configuration",
  "admin_user_id": "a693bd60-e635-4ed9-b6d9-f23b7c521d8a",
  "email": "admin@plant.acme.com"
}
```

---

#### 2.5 `POST /api/v1/setup/organization`
- **Description:** Finalizes setup; atomically creates Organization, Organization Settings, links the Admin, and closes bootstrap.
- **Security:** `SetupToken`.

**Mock Request Body:**
```json
{
  "name": "Acme Manufacturing Ltd.",
  "industry": "Automotive & Heavy Machinery",
  "country_code": "IN",
  "organization_type": "Manufacturing Plant",
  "website": "https://acme-mfg.example.com",
  "address": "Plot 42, Industrial Corridor, Phase II, Pune",
  "timezone": "Asia/Kolkata",
  "currency_code": "INR",
  "estimated_team_size_range": "51-200",
  "organization_age_years": 12,
  "mandatory_site_for_assets": true,
  "only_allow_leaf_locations": true,
  "allow_unassigned_members_to_contribute_to_work_order": false,
  "working_days": [1, 2, 3, 4, 5],
  "default_work_order_priority": "MEDIUM",
  "require_work_order_approval": true,
  "settings_json": {
    "shift_handover_mandatory": true,
    "lockout_tagout_enforced": true
  }
}
```

**Expected Response (`201 Created`):**
```json
{
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "organization_code": "ORG-000001",
  "name": "Acme Manufacturing Ltd.",
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "expires_in": 900
}
```

---

### Group 3: Authentication & Current User

#### 3.1 `POST /api/v1/auth/login`
- **Description:** Authenticates with local email and password. Returns JWT access token and sets HTTP-only refresh cookie.
- **Security:** Public.

**Mock Request Body:**
```json
{
  "email": "admin@plant.acme.com",
  "password": "IndustrialAdmin2026!"
}
```

**Expected Response (`200 OK`):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "expires_in": 900,
  "user": {
    "id": "a693bd60-e635-4ed9-b6d9-f23b7c521d8a",
    "user_code": "USR-000001",
    "full_name": "Jane Doe",
    "email": "admin@plant.acme.com",
    "roles": ["ADMIN"]
  }
}
```

---

#### 3.2 `GET /api/v1/auth/me`
- **Description:** Returns the active authenticated user's profile and granted roles.
- **Security:** `AccessToken`.

**Expected Response (`200 OK`):**
```json
{
  "id": "a693bd60-e635-4ed9-b6d9-f23b7c521d8a",
  "user_code": "USR-000001",
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "full_name": "Jane Doe",
  "email": "admin@plant.acme.com",
  "status": "ACTIVE",
  "roles": ["ADMIN"]
}
```

---

#### 3.3 `POST /api/v1/auth/refresh`
- **Description:** Rotates access and refresh tokens using the browser's HTTP-only cookie.
- **Security:** Handled automatically by browser cookies.

**Expected Response (`200 OK`):**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "expires_in": 900
}
```

---

#### 3.4 `POST /api/v1/auth/password/change`
- **Description:** Changes current user's password; revokes all existing refresh sessions.
- **Security:** `AccessToken`.

**Mock Request Body:**
```json
{
  "current_password": "IndustrialAdmin2026!",
  "new_password": "NewSecretKey2026!",
  "confirm_new_password": "NewSecretKey2026!"
}
```

**Expected Response (`200 OK`):**
```json
{
  "message": "Password changed successfully. Please log in with your new password."
}
```

---

#### 3.5 `POST /api/v1/auth/logout`
- **Description:** Revokes current user session and clears the refresh cookie.
- **Security:** `AccessToken`.

**Expected Response (`200 OK`):**
```json
{
  "message": "Logged out successfully."
}
```

---

### Group 4: Departments

#### 4.1 `POST /api/v1/departments`
- **Description:** Creates an organizational maintenance department.
- **Security:** `AccessToken` (Requires permission: `departments.manage` — Admin).

**Mock Request Body:**
```json
{
  "department_code": "MECH-MAINT",
  "name": "Mechanical Maintenance",
  "description": "Responsible for pumps, gearboxes, turbines, and conveyor systems",
  "status": "ACTIVE"
}
```

**Expected Response (`201 Created`):**
```json
{
  "id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "department_code": "MECH-MAINT",
  "name": "Mechanical Maintenance",
  "description": "Responsible for pumps, gearboxes, turbines, and conveyor systems",
  "status": "ACTIVE",
  "created_at": "2026-10-29T11:00:00Z",
  "updated_at": "2026-10-29T11:00:00Z"
}
```

---

#### 4.2 `GET /api/v1/departments`
- **Description:** Lists all organization departments with optional status and search filters.
- **Security:** `AccessToken` (Requires permission: `departments.read`).
- **Query Parameters:** `status` (e.g. `ACTIVE`), `search` (e.g. `Mechanical`), `limit` (`50`), `offset` (`0`).

**Expected Response (`200 OK`):**
```json
[
  {
    "id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
    "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
    "department_code": "MECH-MAINT",
    "name": "Mechanical Maintenance",
    "status": "ACTIVE"
  }
]
```

---

#### 4.3 `GET /api/v1/departments/{department_id}`
- **Description:** Retrieves department details by UUID.
- **Security:** `AccessToken` (Requires permission: `departments.read`).

---

#### 4.4 `PATCH /api/v1/departments/{department_id}`
- **Description:** Updates department name, description, or operational status.
- **Security:** `AccessToken` (Requires permission: `departments.manage`).

**Mock Request Body:**
```json
{
  "name": "Mechanical & Hydraulic Maintenance",
  "description": "Expanded to support heavy hydraulic power packs"
}
```

---

#### 4.5 `DELETE /api/v1/departments/{department_id}`
- **Description:** Soft-archives a department (`status='ARCHIVED'`). Historical references are preserved.
- **Security:** `AccessToken` (Requires permission: `departments.manage`).

**Expected Response (`200 OK`):**
```json
{
  "message": "Department archived successfully."
}
```

---

### Group 5: Shifts

#### 5.1 `POST /api/v1/shifts`
- **Description:** Creates an operational working shift.
- **Security:** `AccessToken` (Requires permission: `shifts.manage` — Admin).

**Mock Request Body (Morning Shift):**
```json
{
  "shift_code": "SHIFT-A",
  "name": "Morning General Shift",
  "start_time": "06:00:00",
  "end_time": "14:30:00",
  "crosses_midnight": false,
  "working_days": [1, 2, 3, 4, 5, 6],
  "department_id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
  "status": "ACTIVE"
}
```

**Expected Response (`201 Created`):**
```json
{
  "id": "c1a93822-38d1-4122-832d-89ff1293a890",
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "shift_code": "SHIFT-A",
  "name": "Morning General Shift",
  "start_time": "06:00:00",
  "end_time": "14:30:00",
  "crosses_midnight": false,
  "working_days": [1, 2, 3, 4, 5, 6],
  "status": "ACTIVE"
}
```

---

#### 5.2 `GET /api/v1/shifts`
- **Description:** Lists all defined operational shifts.
- **Security:** `AccessToken` (Requires permission: `shifts.read`).

---

#### 5.3 `GET /api/v1/shifts/{shift_id}`
- **Description:** Retrieves shift details by UUID.
- **Security:** `AccessToken` (Requires permission: `shifts.read`).

---

#### 5.4 `PATCH /api/v1/shifts/{shift_id}`
- **Description:** Updates shift timings, days, or status.
- **Security:** `AccessToken` (Requires permission: `shifts.manage`).

**Mock Request Body:**
```json
{
  "end_time": "15:00:00",
  "working_days": [1, 2, 3, 4, 5]
}
```

---

#### 5.5 `DELETE /api/v1/shifts/{shift_id}`
- **Description:** Deactivates a shift (`status='INACTIVE'`).
- **Security:** `AccessToken` (Requires permission: `shifts.manage`).

**Expected Response (`200 OK`):**
```json
{
  "message": "Shift deactivated successfully."
}
```

---

### Group 6: Users & Invitations

#### 6.1 `POST /api/v1/users/invitations`
- **Description:** Generates an invitation for a new employee. In development/testing, the raw token is returned directly in `dev_raw_token`.
- **Security:** `AccessToken` (Requires permission: `users.invite` — Admin or Manager).

**Mock Request Body (Inviting a Maintenance Manager):**
```json
{
  "full_name": "Marcus Vance",
  "email": "marcus.vance@plant.acme.com",
  "role_codes": ["MANAGER"],
  "department_id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
  "mobile_number": "+919876543210",
  "employee_id": "EMP-1042"
}
```

**Expected Response (`201 Created`):**
```json
{
  "id": "f5b21102-3921-4d33-bc42-123456789abc",
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "user_id": "89ab12cd-ef34-4567-8901-23456789abcd",
  "email": "marcus.vance@plant.acme.com",
  "status": "PENDING",
  "expires_at": "2026-11-01T11:00:00Z",
  "created_at": "2026-10-29T11:00:00Z",
  "dev_raw_token": "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0"
}
```

> [!TIP]
> **Copy the `dev_raw_token` value!** You will paste this token into `/api/v1/invitations/accept` below to activate the account.

---

#### 6.2 `GET /api/v1/users/invitations`
- **Description:** Lists all active and historical invitations in the organization.
- **Security:** `AccessToken` (Requires permission: `users.read`).
- **Query Parameters:** `status` (`PENDING`, `ACCEPTED`, `REVOKED`, or `EXPIRED`).

---

#### 6.3 `POST /api/v1/users/invitations/{invitation_id}/resend`
- **Description:** Extends expiration by 72 hours and generates a new invitation token.
- **Security:** `AccessToken` (Requires permission: `users.invite`).

---

#### 6.4 `POST /api/v1/users/invitations/{invitation_id}/revoke`
- **Description:** Revokes a pending invitation so the token cannot be redeemed.
- **Security:** `AccessToken` (Requires permission: `users.invite`).

---

#### 6.5 `POST /api/v1/invitations/accept`
- **Description:** Invitee acceptance endpoint; verifies raw token, sets initial password, and activates account (`status='ACTIVE'`).
- **Security:** Public (No Bearer token needed; token is supplied in body).

**Mock Request Body:**
```json
{
  "token": "<paste_dev_raw_token_from_step_6.1>",
  "password": "ManagerSecret2026!",
  "confirm_password": "ManagerSecret2026!"
}
```

**Expected Response (`200 OK`):**
```json
{
  "message": "Account activated successfully. You can now log in.",
  "user_id": "89ab12cd-ef34-4567-8901-23456789abcd",
  "email": "marcus.vance@plant.acme.com"
}
```

---

#### 6.6 `GET /api/v1/users`
- **Description:** Searchable, filterable, and paginated user list.
- **Security:** `AccessToken` (Requires permission: `users.read`).
- **Query Parameters:** `search` (e.g. `Marcus`), `status` (`ACTIVE`), `department_id`, `role_code` (`MANAGER`), `limit` (`50`), `offset` (`0`).

**Expected Response (`200 OK`):**
```json
{
  "items": [
    {
      "id": "89ab12cd-ef34-4567-8901-23456789abcd",
      "user_code": "USR-000002",
      "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
      "full_name": "Marcus Vance",
      "email": "marcus.vance@plant.acme.com",
      "status": "ACTIVE",
      "roles": ["MANAGER"]
    }
  ],
  "total": 2,
  "limit": 50,
  "offset": 0
}
```

---

#### 6.7 `GET /api/v1/users/{user_id}`
- **Description:** Full user profile details, including complete role assignments.
- **Security:** `AccessToken` (Requires permission: `users.read`).

---

#### 6.8 `PATCH /api/v1/users/{user_id}`
- **Description:** Updates user profile information (phone, employee ID, department).
- **Security:** `AccessToken` (Requires permission: `users.update`).

**Mock Request Body:**
```json
{
  "mobile_number": "+919876543999",
  "employee_id": "EMP-1042-SR"
}
```

---

#### 6.9 `PATCH /api/v1/users/{user_id}/status`
- **Description:** Updates user account status (`ACTIVE`, `SUSPENDED`, or `DISABLED`). Protected against deactivating the last active Admin.
- **Security:** `AccessToken` (Requires permission: `users.deactivate`).

**Mock Request Body:**
```json
{
  "status": "ACTIVE"
}
```

---

#### 6.10 `POST /api/v1/users/{user_id}/roles`
- **Description:** Assigns an additional role to a user. Managers can only assign `SUPERVISOR` or `OPERATOR_TECHNICIAN`.
- **Security:** `AccessToken` (Requires permission: `users.assign_roles`).

**Mock Request Body:**
```json
{
  "role_code": "SUPERVISOR"
}
```

**Expected Response (`200 OK`):**
```json
{
  "message": "Role 'SUPERVISOR' assigned successfully."
}
```

---

#### 6.11 `DELETE /api/v1/users/{user_id}/roles/{role_code}`
- **Description:** Revokes a role assignment. Enforces last-active-Admin protection.
- **Security:** `AccessToken` (Requires permission: `users.assign_roles`).

**Expected Response (`200 OK`):**
```json
{
  "message": "Role 'SUPERVISOR' revoked successfully."
}
```

---

### Group 7: Teams & Memberships

#### 7.1 `POST /api/v1/teams`
- **Description:** Creates an operational maintenance team.
- **Security:** `AccessToken` (Requires permission: `teams.create` — Admin or Manager).

**Mock Request Body:**
```json
{
  "name": "Hydraulic Line Response Team",
  "team_code": "TEAM-HYD-01",
  "description": "Rapid response maintenance for hydraulic presses and extrusion lines",
  "department_id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
  "status": "ACTIVE"
}
```

**Expected Response (`201 Created`):**
```json
{
  "id": "78de1200-54a2-4a11-9876-123456789abc",
  "organization_id": "a384a3ad-b512-4d00-8d4a-7666dc2adbd4",
  "team_code": "TEAM-HYD-01",
  "name": "Hydraulic Line Response Team",
  "description": "Rapid response maintenance for hydraulic presses and extrusion lines",
  "department_id": "e4f8d220-7210-4822-b5b1-38f121d55e90",
  "team_lead_user_id": null,
  "status": "ACTIVE",
  "member_count": 0
}
```

---

#### 7.2 `GET /api/v1/teams`
- **Description:** Lists all teams with member counts and team lead details.
- **Security:** `AccessToken` (Requires permission: `teams.read`).
- **Query Parameters:** `department_id`, `status` (`ACTIVE`), `search` (`Hydraulic`).

---

#### 7.3 `GET /api/v1/teams/{team_id}`
- **Description:** Retrieves team details and full list of current team members.
- **Security:** `AccessToken` (Requires permission: `teams.read`).

---

#### 7.4 `PATCH /api/v1/teams/{team_id}`
- **Description:** Updates team name, description, or department assignment.
- **Security:** `AccessToken` (Requires permission: `teams.update`).

**Mock Request Body:**
```json
{
  "name": "Critical Hydraulic & Pneumatic Team"
}
```

---

#### 7.5 `POST /api/v1/teams/{team_id}/members`
- **Description:** Adds an active user as a team member.
- **Security:** `AccessToken` (Requires permission: `teams.manage_members`).

**Mock Request Body:**
```json
{
  "user_id": "89ab12cd-ef34-4567-8901-23456789abcd",
  "membership_role": "MEMBER"
}
```

**Expected Response (`201 Created`):**
```json
{
  "team_id": "78de1200-54a2-4a11-9876-123456789abc",
  "user_id": "89ab12cd-ef34-4567-8901-23456789abcd",
  "membership_role": "MEMBER",
  "is_lead": false,
  "joined_at": "2026-10-29T11:30:00Z"
}
```

---

#### 7.6 `PUT /api/v1/teams/{team_id}/lead`
- **Description:** Assigns or clears the team lead. Automatically synchronizes membership and sets `is_lead=true`.
- **Security:** `AccessToken` (Requires permission: `teams.manage_members`).

**Mock Request Body (Assign Lead):**
```json
{
  "user_id": "89ab12cd-ef34-4567-8901-23456789abcd"
}
```

**Mock Request Body (Clear Lead):**
```json
{
  "user_id": null
}
```

**Expected Response (`200 OK`):**
```json
{
  "id": "78de1200-54a2-4a11-9876-123456789abc",
  "team_code": "TEAM-HYD-01",
  "name": "Critical Hydraulic & Pneumatic Team",
  "team_lead_user_id": "89ab12cd-ef34-4567-8901-23456789abcd"
}
```

---

#### 7.7 `DELETE /api/v1/teams/{team_id}/members/{user_id}`
- **Description:** Removes a member from a team. If the user is the team lead, the team lead is also cleared transactionally.
- **Security:** `AccessToken` (Requires permission: `teams.manage_members`).

**Expected Response (`200 OK`):**
```json
{
  "message": "Team member removed successfully."
}
```

---

#### 7.8 `PATCH /api/v1/teams/{team_id}/status`
- **Description:** Updates team operational status (`ACTIVE`, `INACTIVE`, or `ARCHIVED`).
- **Security:** `AccessToken` (Requires permission: `teams.update`).

**Mock Request Body:**
```json
{
  "status": "INACTIVE"
}
```

---

### Group 8: Organization Profile & Settings

#### 8.1 `GET /api/v1/organization`
- **Description:** Retrieves organization profile.
- **Security:** `AccessToken` (Requires permission: `organization.profile.read`).

---

#### 8.2 `PATCH /api/v1/organization`
- **Description:** Updates organization profile details (address, website, timezone).
- **Security:** `AccessToken` (Requires permission: `organization.profile.manage` — Admin).

**Mock Request Body:**
```json
{
  "website": "https://industrial-plant.acme.com",
  "address": "Building 5, Apex Tech Park, Pune 411057"
}
```

---

#### 8.3 `GET /api/v1/organization/settings`
- **Description:** Retrieves organization operational policies and settings.
- **Security:** `AccessToken` (Requires permission: `organization.settings.manage`).

---

#### 8.4 `PATCH /api/v1/organization/settings`
- **Description:** Updates operational settings (work order priority, approval requirements).
- **Security:** `AccessToken` (Requires permission: `organization.settings.manage` — Admin).

**Mock Request Body:**
```json
{
  "default_work_order_priority": "HIGH",
  "require_work_order_approval": true
}
```

---

### Group 9: Access Control & Permissions Introspection

#### 9.1 `GET /api/v1/roles`
- **Description:** Lists all 4 built-in system roles (`ADMIN`, `MANAGER`, `SUPERVISOR`, `OPERATOR_TECHNICIAN`).
- **Security:** `AccessToken`.

**Expected Response (`200 OK`):**
```json
[
  {
    "id": "11111111-1111-1111-1111-111111111111",
    "code": "ADMIN",
    "name": "Admin",
    "description": "Organization/system configuration and security governance.",
    "is_system": true
  },
  {
    "id": "22222222-2222-2222-2222-222222222222",
    "code": "MANAGER",
    "name": "Manager",
    "description": "Day-to-day operational management across enabled maintenance modules.",
    "is_system": true
  }
]
```

---

#### 9.2 `GET /api/v1/permissions`
- **Description:** Returns the complete 33-item canonical permission catalogue.
- **Security:** `AccessToken` (Requires permission: `rbac.permissions.read`).

**Expected Response (`200 OK`):**
```json
[
  {
    "id": "33333333-3333-3333-3333-333333333333",
    "code": "work_orders.create",
    "module_code": "work_orders",
    "resource_code": "work_orders",
    "action_code": "create",
    "description": "Create work orders"
  }
]
```

---

## 4. Error Code & Status Reference

All API errors return a standard JSON structure:
```json
{
  "error": "ERROR_CODE",
  "message": "Human-readable description of what went wrong"
}
```

| HTTP Status | Error Code | Common Cause / Trigger |
| :--- | :--- | :--- |
| **`400 Bad Request`** | `VALIDATION_ERROR` | Malformed UUID, missing required field, or passwords do not match. |
| **`401 Unauthorized`** | `AUTHENTICATION_REQUIRED` | Missing or invalid Bearer token. |
| **`401 Unauthorized`** | `TOKEN_EXPIRED` | The 15-minute access token lifespan has elapsed. Re-authenticate via `/login`. |
| **`401 Unauthorized`** | `INVALID_CREDENTIALS` | Incorrect email or password during login. |
| **`403 Forbidden`** | `PERMISSION_DENIED` | Authenticated caller does not have the required role grant (e.g. Manager trying to edit organization settings). |
| **`403 Forbidden`** | `ROLE_ASSIGNMENT_DENIED` | Manager attempting to assign or revoke an `ADMIN` or `MANAGER` role. |
| **`404 Not Found`** | `NOT_FOUND` | Department, shift, user, team, or invitation UUID does not exist. |
| **`409 Conflict`** | `BOOTSTRAP_CLOSED` | Attempting to call `/setup/register-admin` when system is already configured. |
| **`409 Conflict`** | `LAST_ADMIN_PROTECTED` | Attempting to deactivate or revoke `ADMIN` from the only active Administrator. |
| **`409 Conflict`** | `DUPLICATE_CODE` | Attempting to reuse an existing `team_code`, `department_code`, or `shift_code`. |
| **`422 Unprocessable`** | `VALIDATION_ERROR` | Password contains whitespace or violates length rules; time format is invalid. |
