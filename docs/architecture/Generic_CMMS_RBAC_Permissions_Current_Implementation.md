# Generic CMMS — Permissions & Roles Architecture: Current Implementation & Operational Guide

**Authoritative Scope:** Current repository state (`main-backend` + `web-frontend`)  
**Schema Owner:** PostgreSQL `core` schema (`core.roles`, `core.permissions`, `core.role_permissions`, `core.user_roles`)  
**Access Model:** Role-Based Access Control (RBAC) with runtime permission evaluation and organizational tenancy boundaries  

---

## 1. System Overview & Core Architectural Principles

The Generic CMMS platform utilizes a decoupled, database-backed **Role-Based Access Control (RBAC)** architecture. 

### Key Architectural Tenets

1. **Permissions Over Role Names**:
   - Backend APIs never check role strings (e.g., `role == 'ADMIN'`) to permit operational actions.
   - Every route and business operation is guarded by an explicit permission code (e.g. `work_orders.create`, `users.manage_profiles`, `rbac.roles.manage`).
   - Role names communicate user responsibility and organizational identity; permission codes govern capability.

2. **Live Runtime Authorization (No Token Permissions Bloat)**:
   - Access tokens (JWT) carry only the user identity (`sub: user_id`).
   - Permissions are **not** baked into the JWT claim.
   - On every authenticated backend request protected by `require_permission("...")`, the database computes the user's **effective permissions** live across all their assigned active roles.
   - If a role or permission is modified or revoked in the database, the user's access updates immediately without requiring token re-issuance or logout.

3. **Dual Role Typology**:
   - **Built-in System Roles (`is_system = TRUE`, `organization_id IS NULL`)**:
     Global, standardized roles (`ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN`). System roles are protected from deletion or modification via user-facing APIs.
   - **Custom Organization Roles (`is_system = FALSE`, `organization_id = UUID`)**:
     Tenant-scoped roles (e.g., `MAINT_PLANNER`, `INSPECTOR`, `RELIABILITY_ENG`) created and configured by Organization Administrators from scratch or cloned from system templates.

4. **Multi-Role User Assignment**:
   - Users can be assigned multiple roles simultaneously via `core.user_roles`.
   - The user's effective permissions are the mathematical **union** of all permission codes granted across all their active assigned roles.

---

## 2. Relational Database Schema (`core` Schema)

The RBAC subsystem is modeled across four core tables in PostgreSQL:

```mermaid
erDiagram
    organizations ||--o{ roles : owns_custom_roles
    roles ||--o{ role_permissions : has
    permissions ||--o{ role_permissions : assigned_to
    users ||--o{ user_roles : holds
    roles ||--o{ user_roles : assigned_to
    users ||--o{ organizations : belongs_to

    roles {
        uuid id PK
        uuid organization_id FK "NULL for system roles, Org UUID for custom roles"
        string code "e.g. ADMIN, MANAGER, SUPERVISOR, TECHNICIAN, CUSTOM_CODE"
        string name "Display name"
        text description
        boolean is_system "TRUE for built-ins, FALSE for custom"
        boolean is_active "Soft activation flag"
        timestamptz created_at
        timestamptz updated_at
    }

    permissions {
        uuid id PK
        string code UK "e.g. work_orders.create"
        string module_code "e.g. work_orders, users, rbac"
        string resource_code "e.g. work_orders, profiles"
        string action_code "e.g. create, read, manage"
        text description
        boolean assignable_to_custom_roles "Eligibility for custom roles"
        timestamptz created_at
    }

    role_permissions {
        uuid role_id PK, FK "References core.roles.id ON DELETE CASCADE"
        uuid permission_id PK, FK "References core.permissions.id ON DELETE CASCADE"
        timestamptz created_at
    }

    user_roles {
        uuid user_id PK, FK "References core.users.id ON DELETE CASCADE"
        uuid role_id PK, FK "References core.roles.id ON DELETE RESTRICT"
        uuid assigned_by_user_id FK "References core.users.id ON DELETE SET NULL"
        timestamptz assigned_at
    }
```

### Table Definitions & Column Roles

| Table | Primary Key | Description & Critical Columns |
|---|---|---|
| `core.roles` | `id (UUID)` | Stores system and custom roles. <br>• `organization_id`: `NULL` for built-in system roles, populated for custom roles.<br>• `code`: Unique identifier (`ADMIN`, `MANAGER`, etc.).<br>• `is_system`: `TRUE` prevents deletion/mutation via REST APIs. |
| `core.permissions` | `id (UUID)` | The master catalogue of 34 system capabilities.<br>• `code`: Dotted notation (`module.resource.action`).<br>• `assignable_to_custom_roles`: `FALSE` restricts highly privileged administrative permissions from custom roles. |
| `core.role_permissions` | `(role_id, permission_id)` | **The authorization mapping table**. Each row grants one permission to one role. |
| `core.user_roles` | `(user_id, role_id)` | Maps users to their assigned roles. |

---

## 3. Effective Permission Calculation & Enforcement

### Live Query Execution
When `AccessControlRepository.get_effective_permissions(user_id)` is invoked, the backend executes:

```sql
SELECT DISTINCT p.code
FROM core.permissions p
JOIN core.role_permissions rp ON p.id = rp.permission_id
JOIN core.user_roles ur ON rp.role_id = ur.role_id
JOIN core.roles r ON ur.role_id = r.id
WHERE ur.user_id = :user_id 
  AND r.is_active = TRUE;
```

### Backend Endpoint Protection
Endpoints declare requirements using FastAPI dependencies:

```python
from app.modules.access_control.dependencies import require_permission

@router.post("/work-orders", status_code=201)
async def create_work_order(
    payload: WorkOrderCreate,
    current_user: Annotated[User, Depends(require_permission("work_orders.create"))],
    session: Annotated[AsyncSession, Depends(_get_db_session)],
):
    ...
```

If `work_orders.create` is absent from the user's active permissions, a `403 Forbidden` (`PermissionDeniedError`) is raised immediately.

---

## 4. Complete Active Permissions Catalogue (34 Permissions)

| # | Permission Code | Module | Action | Description | Assignable to Custom Roles? |
|---|---|---|---|---|:---:|
| 1 | `organization.profile.read` | organization | read | View organization profile | ❌ No |
| 2 | `organization.profile.manage` | organization | manage | Manage organization profile | ❌ No |
| 3 | `organization.settings.manage` | organization | manage | Manage organization settings | ❌ No |
| 4 | `departments.read` | organization | read | View departments | ✅ Yes |
| 5 | `departments.manage` | organization | manage | Create and manage departments | ❌ No |
| 6 | `shifts.read` | organization | read | View operational shifts | ✅ Yes |
| 7 | `shifts.manage` | organization | manage | Create and manage operational shifts | ❌ No |
| 8 | `rbac.roles.manage` | rbac | manage | Define, create, and assign roles | ❌ No |
| 9 | `rbac.permissions.read` | rbac | read | View master permissions catalogue | ❌ No |
| 10 | `users.read` | users | read | View users in organization | ✅ Yes |
| 11 | `users.invite` | users | invite | Invite new organization users | ✅ Yes |
| 12 | `users.assign_roles` | users | assign | Assign permitted roles to users | ❌ No |
| 13 | `users.deactivate` | users | deactivate | Deactivate or suspend user accounts | ❌ No |
| 14 | `users.update` | users | update | Update user details & status | ✅ Yes |
| 15 | `users.manage_profiles` | users | manage | Manage official employee profiles & emails | ❌ No |
| 16 | `teams.read` | teams | read | View teams and team memberships | ✅ Yes |
| 17 | `teams.create` | teams | create | Create operational teams | ✅ Yes |
| 18 | `teams.update` | teams | update | Update operational team details | ✅ Yes |
| 19 | `teams.manage_members` | teams | manage | Manage team members & assign team leads | ✅ Yes |
| 20 | `work_orders.read` | work_orders | read | View work orders | ✅ Yes |
| 21 | `work_orders.create` | work_orders | create | Create work orders | ✅ Yes |
| 22 | `work_orders.assign` | work_orders | assign | Assign work orders to users/teams | ✅ Yes |
| 23 | `work_orders.approve` | work_orders | approve | Approve work orders | ✅ Yes |
| 24 | `work_orders.start` | work_orders | start | Start execution of work order | ✅ Yes |
| 25 | `work_orders.complete` | work_orders | complete | Mark work order as completed | ✅ Yes |
| 26 | `work_orders.verify` | work_orders | verify | Verify completed work order | ✅ Yes |
| 27 | `work_orders.close` | work_orders | close | Close verified work order | ✅ Yes |
| 28 | `assets.read` | assets | read | View assets | ✅ Yes |
| 29 | `assets.create` | assets | create | Create assets | ✅ Yes |
| 30 | `assets.update` | assets | update | Update asset details | ✅ Yes |
| 31 | `pm.schedules.read` | pm | read | View preventive maintenance schedules | ✅ Yes |
| 32 | `pm.schedules.manage` | pm | manage | Create & manage PM schedules | ✅ Yes |
| 33 | `inventory.read` | inventory | read | View spare parts & stock levels | ✅ Yes |
| 34 | `inventory.issue` | inventory | issue | Issue parts against work orders | ✅ Yes |

---

## 5. Built-In Role Matrix

| Permission Code | ADMIN | MANAGER | SUPERVISOR | TECHNICIAN |
|---|:---:|:---:|:---:|:---:|
| `organization.profile.read` | ✅ | ✅ | — | — |
| `organization.profile.manage` | ✅ | — | — | — |
| `organization.settings.manage` | ✅ | — | — | — |
| `departments.read` | ✅ | ✅ | ✅ | — |
| `departments.manage` | ✅ | — | — | — |
| `shifts.read` | ✅ | ✅ | ✅ | — |
| `shifts.manage` | ✅ | — | — | — |
| `rbac.roles.manage` | ✅ | — | — | — |
| `rbac.permissions.read` | ✅ | ✅ | — | — |
| `users.read` | ✅ | ✅ | ✅ | — |
| `users.invite` | ✅ | — | — | — |
| `users.assign_roles` | ✅ | ✅ *(Scoped)* | — | — |
| `users.deactivate` | ✅ | ✅ | — | — |
| `users.update` | ✅ | ✅ | — | — |
| `users.manage_profiles` | ✅ | — | — | — |
| `teams.read` | ✅ | ✅ | ✅ | ✅ |
| `teams.create` | ✅ | ✅ | — | — |
| `teams.update` | ✅ | ✅ | — | — |
| `teams.manage_members` | ✅ | ✅ | — | — |
| `work_orders.read` | — | ✅ | ✅ | ✅ |
| `work_orders.create` | — | ✅ | ✅ | ✅ |
| `work_orders.assign` | — | ✅ | ✅ | — |
| `work_orders.approve` | — | ✅ | ✅ | — |
| `work_orders.start` | — | — | ✅ | ✅ |
| `work_orders.complete` | — | — | ✅ | ✅ |
| `work_orders.verify` | — | — | ✅ | — |
| `work_orders.close` | — | ✅ | ✅ | — |
| `assets.read` | — | ✅ | ✅ | ✅ |
| `assets.create` | — | ✅ | — | — |
| `assets.update` | — | ✅ | ✅ | — |
| `pm.schedules.read` | — | ✅ | ✅ | ✅ |
| `pm.schedules.manage` | — | ✅ | — | — |
| `inventory.read` | — | ✅ | ✅ | ✅ |
| `inventory.issue` | — | ✅ | ✅ | — |

*(Note: Admin is strictly focused on organization, user, and security administration; operational work order and maintenance execution permissions belong to Manager, Supervisor, and Technician).*

---

## 6. How to Update Role Permissions (Operational Guide)

Depending on whether you are updating a **Custom Role** or a **Built-in System Role**, the procedure and rules differ:

### 6.1 Updating a Custom Role (Via API or Web UI)

Custom roles are designed to be modified dynamically by organization administrators:

1. **Via Frontend UI**:
   - Navigate to `/settings/roles` -> Click on the Custom Role -> Edit Permissions -> Check/Uncheck permissions -> Save.
2. **Via REST API**:
   - Endpoint: `PATCH /api/v1/roles/{role_id}`
   - Header: `Authorization: Bearer <TOKEN>` (Requires user with `rbac.roles.manage`)
   - Payload:
     ```json
     {
       "permission_codes": [
         "work_orders.read",
         "work_orders.create",
         "assets.read",
         "inventory.read"
       ]
     }
     ```
3. **What happens in the database**:
   - The backend service executes:
     ```sql
     DELETE FROM core.role_permissions WHERE role_id = :role_id;
     INSERT INTO core.role_permissions (role_id, permission_id) VALUES (:role_id, :permission_id);
     ```
   - An audit log event `ROLE_PERMISSIONS_CHANGED` is recorded with before/after state.

---

### 6.2 Updating a Built-in System Role (Direct Database Update)

The application API blocks modifying built-in roles:
```python
if role.is_system:
    raise ConflictError("System roles cannot be modified.")
```

If you need to grant or revoke permissions for a built-in role (`ADMIN`, `MANAGER`, `SUPERVISOR`, `TECHNICIAN`), here are the exact details:

#### 1. Which Table and Which Columns?
- **Table:** **`core.role_permissions`**
- **Columns to Change / Insert / Delete:**
  - **`role_id`** (`UUID`, foreign key pointing to `core.roles.id`)
  - **`permission_id`** (`UUID`, foreign key pointing to `core.permissions.id`)
  *(There is no text/array column on `core.roles`. Each granted permission is an individual relational row in `core.role_permissions`).*

#### 2. SQL to Grant / Add a Permission to a Role

```sql
-- Grant 'pm.schedules.manage' to 'SUPERVISOR'
INSERT INTO core.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM core.roles r, core.permissions p
WHERE r.code = 'SUPERVISOR' 
  AND p.code = 'pm.schedules.manage'
ON CONFLICT (role_id, permission_id) DO NOTHING;
```

#### 3. SQL to Revoke / Remove a Permission from a Role

```sql
-- Revoke 'inventory.issue' from 'SUPERVISOR'
DELETE FROM core.role_permissions
WHERE role_id = (SELECT id FROM core.roles WHERE code = 'SUPERVISOR')
  AND permission_id = (SELECT id FROM core.permissions WHERE code = 'inventory.issue');
```

#### 4. Adding a Brand New Permission to the System First
If you are introducing an entirely new permission that doesn't yet exist:
1. **Insert into `core.permissions`**:
   ```sql
   INSERT INTO core.permissions (
       id,
       code,
       module_code,
       resource_code,
       action_code,
       description,
       assignable_to_custom_roles
   ) VALUES (
       gen_random_uuid(),
       'reports.export',
       'reports',
       'analytics',
       'export',
       'Export operational and maintenance reports',
       TRUE
   ) ON CONFLICT (code) DO NOTHING;
   ```
2. **Grant to the role in `core.role_permissions`**:
   ```sql
   INSERT INTO core.role_permissions (role_id, permission_id)
   SELECT r.id, p.id
   FROM core.roles r, core.permissions p
   WHERE r.code = 'MANAGER' AND p.code = 'reports.export'
   ON CONFLICT (role_id, permission_id) DO NOTHING;
   ```

#### 5. Best Practice: Deploy via Additive Alembic Migration
Per `.agents/rules/implementation-safety.md`, direct manual database mutations should not be used in production. Instead, create an additive migration:

```bash
cd main-backend
alembic revision -m "grant_pm_schedules_manage_to_supervisor"
```

Inside the generated migration script:
```python
def upgrade() -> None:
    op.execute("""
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r, core.permissions p
        WHERE r.code = 'SUPERVISOR' AND p.code = 'pm.schedules.manage'
        ON CONFLICT (role_id, permission_id) DO NOTHING;
    """)

def downgrade() -> None:
    op.execute("""
        DELETE FROM core.role_permissions
        WHERE role_id = (SELECT id FROM core.roles WHERE code = 'SUPERVISOR')
          AND permission_id = (SELECT id FROM core.permissions WHERE code = 'pm.schedules.manage');
    """)
```

