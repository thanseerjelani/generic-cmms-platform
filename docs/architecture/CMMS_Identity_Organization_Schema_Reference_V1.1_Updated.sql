-- Generic CMMS Identity & Organization schema reference (V1.1 role-aligned; local authentication only).
-- Architecture example only: review, adapt and implement via Alembic before production.
-- PostgreSQL 13+ recommended for gen_random_uuid().

CREATE SCHEMA IF NOT EXISTS core;

CREATE SEQUENCE IF NOT EXISTS core.organization_code_seq START WITH 1;
CREATE SEQUENCE IF NOT EXISTS core.user_code_seq START WITH 1;

CREATE TABLE IF NOT EXISTS core.roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    description TEXT,
    is_system BOOLEAN NOT NULL DEFAULT TRUE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.permissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(120) NOT NULL UNIQUE,
    module_code VARCHAR(50) NOT NULL,
    resource_code VARCHAR(80) NOT NULL,
    action_code VARCHAR(50) NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.role_permissions (
    role_id UUID NOT NULL REFERENCES core.roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES core.permissions(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS core.organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_code VARCHAR(24) NOT NULL UNIQUE DEFAULT ('ORG-' || lpad(nextval('core.organization_code_seq')::text, 6, '0')),
    name VARCHAR(100) NOT NULL,
    industry VARCHAR(100) NOT NULL,
    country_code CHAR(2) NOT NULL,
    organization_type VARCHAR(50) NOT NULL DEFAULT 'Company',
    website TEXT,
    address TEXT,
    timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
    currency_code CHAR(3) NOT NULL DEFAULT 'INR',
    estimated_team_size_range VARCHAR(20),
    organization_age_years INTEGER CHECK (organization_age_years IS NULL OR organization_age_years >= 0),
    logo_object_key TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')),
    created_by_user_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_code VARCHAR(24) NOT NULL UNIQUE DEFAULT ('USR-' || lpad(nextval('core.user_code_seq')::text, 6, '0')),
    organization_id UUID REFERENCES core.organizations(id) ON DELETE RESTRICT,
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(320) NOT NULL,
    normalized_email VARCHAR(320) NOT NULL,
    mobile_number VARCHAR(32),
    employee_id VARCHAR(80),
    department_id UUID,
    status VARCHAR(24) NOT NULL CHECK (status IN ('SETUP_PENDING', 'INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED')),
    force_password_change BOOLEAN NOT NULL DEFAULT FALSE,
    email_verified_at TIMESTAMPTZ,
    last_login_at TIMESTAMPTZ,
    activated_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT users_setup_org_state_ck CHECK (
        (status = 'SETUP_PENDING' AND organization_id IS NULL)
        OR (status <> 'SETUP_PENDING' AND organization_id IS NOT NULL)
    )
);
CREATE UNIQUE INDEX IF NOT EXISTS users_normalized_email_uq ON core.users(normalized_email);
CREATE INDEX IF NOT EXISTS users_org_status_idx ON core.users(organization_id, status);

ALTER TABLE core.organizations
    DROP CONSTRAINT IF EXISTS organizations_created_by_user_fk;
ALTER TABLE core.organizations
    ADD CONSTRAINT organizations_created_by_user_fk
    FOREIGN KEY (created_by_user_id) REFERENCES core.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS core.auth_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    provider VARCHAR(20) NOT NULL CHECK (provider IN ('LOCAL')),
    password_hash TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at TIMESTAMPTZ,
    CONSTRAINT auth_identity_provider_fields_ck CHECK (provider = 'LOCAL' AND password_hash IS NOT NULL),
    UNIQUE (user_id, provider)
);

CREATE TABLE IF NOT EXISTS core.user_roles (
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES core.roles(id) ON DELETE RESTRICT,
    assigned_by_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS core.organization_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL UNIQUE REFERENCES core.organizations(id) ON DELETE CASCADE,
    mandatory_site_for_assets BOOLEAN NOT NULL DEFAULT FALSE,
    only_allow_leaf_locations BOOLEAN NOT NULL DEFAULT FALSE,
    allow_unassigned_members_to_contribute_to_work_order BOOLEAN NOT NULL DEFAULT FALSE,
    working_days SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    default_work_order_priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    require_work_order_approval BOOLEAN NOT NULL DEFAULT FALSE,
    settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT org_settings_working_days_ck CHECK (working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[])
);

CREATE TABLE IF NOT EXISTS core.installation_setup (
    singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton = TRUE),
    state VARCHAR(24) NOT NULL DEFAULT 'NOT_STARTED'
        CHECK (state IN ('NOT_STARTED', 'ADMIN_CREATED', 'COMPLETED')),
    initial_admin_user_id UUID REFERENCES core.users(id) ON DELETE RESTRICT,
    organization_id UUID REFERENCES core.organizations(id) ON DELETE RESTRICT,
    setup_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT installation_state_refs_ck CHECK (
        (state = 'NOT_STARTED' AND initial_admin_user_id IS NULL AND organization_id IS NULL)
        OR (state = 'ADMIN_CREATED' AND initial_admin_user_id IS NOT NULL AND organization_id IS NULL)
        OR (state = 'COMPLETED' AND initial_admin_user_id IS NOT NULL AND organization_id IS NOT NULL)
    )
);
INSERT INTO core.installation_setup(singleton, state)
VALUES (TRUE, 'NOT_STARTED') ON CONFLICT (singleton) DO NOTHING;

CREATE TABLE IF NOT EXISTS core.departments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
    department_code VARCHAR(40) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, department_code),
    UNIQUE (organization_id, name)
);
ALTER TABLE core.users
    DROP CONSTRAINT IF EXISTS users_department_fk;
ALTER TABLE core.users
    ADD CONSTRAINT users_department_fk
    FOREIGN KEY (department_id) REFERENCES core.departments(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS core.shifts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
    department_id UUID REFERENCES core.departments(id) ON DELETE SET NULL,
    shift_code VARCHAR(40) NOT NULL,
    name VARCHAR(100) NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    crosses_midnight BOOLEAN NOT NULL DEFAULT FALSE,
    working_days SMALLINT[] NOT NULL DEFAULT ARRAY[]::SMALLINT[],
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
    CONSTRAINT shifts_working_days_ck CHECK (working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, shift_code)
);

CREATE TABLE IF NOT EXISTS core.teams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
    department_id UUID REFERENCES core.departments(id) ON DELETE SET NULL,
    team_code VARCHAR(40) NOT NULL,
    name VARCHAR(120) NOT NULL,
    description TEXT,
    team_lead_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (organization_id, team_code),
    UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS core.team_memberships (
    team_id UUID NOT NULL REFERENCES core.teams(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    membership_role VARCHAR(30) NOT NULL DEFAULT 'MEMBER' CHECK (membership_role IN ('LEAD', 'SUPERVISOR', 'MEMBER')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS core.user_invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES core.organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    invited_by_user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE RESTRICT,
    token_hash TEXT NOT NULL UNIQUE,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')),
    expires_at TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS user_invitations_status_expiry_idx ON core.user_invitations(status, expires_at);

CREATE TABLE IF NOT EXISTS core.user_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    refresh_token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    ip_address INET,
    user_agent TEXT,
    last_seen_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS user_sessions_user_active_idx ON core.user_sessions(user_id, expires_at) WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS core.password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID REFERENCES core.users(id) ON DELETE SET NULL,
    event_code VARCHAR(120) NOT NULL,
    target_type VARCHAR(80),
    target_id UUID,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    source_ip INET,
    user_agent TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS audit_logs_occurred_at_idx ON core.audit_logs(occurred_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON core.audit_logs(actor_user_id, occurred_at DESC);

-- Four built-in roles. Admin owns organization/system configuration; Manager owns operational management.
-- This hierarchy does not imply permission inheritance. Permission rows and role-permission grants
-- should be seeded from version-controlled application policy data in a separate migration/seed step.
INSERT INTO core.roles(code, name, description, is_system)
VALUES
    ('ADMIN', 'Admin', 'Organization/system configuration, workflow/node configuration, and access-control configuration.', TRUE),
    ('MANAGER', 'Manager', 'Day-to-day operational management across enabled maintenance modules.', TRUE),
    ('SUPERVISOR', 'Supervisor', 'Team coordination, assignment, review, and verification within granted scope.', TRUE),
    ('OPERATOR_TECHNICIAN', 'Operator/Technician', 'Performs assigned operational and maintenance work.', TRUE)
ON CONFLICT (code) DO NOTHING;

-- Operational cautions:
-- 1. Use Alembic migrations; do not run this reference script unreviewed in production.
-- 2. Initial setup handlers must lock installation_setup row and enforce allowed state transitions.
-- 3. The setup finalization transaction creates organization/settings, links the first user,
--    activates the user and marks setup completed atomically.
-- 4. All invitation/password-reset/refresh tokens are stored as hashes, never raw values.
-- 5. Add tenant-independent authorization checks for module entitlement and resource scope.
