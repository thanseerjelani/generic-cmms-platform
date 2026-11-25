"""SQLAlchemy models for Identity, Organizations, Sessions, and Setup.

All models belong to the 'core' database schema.
"""

from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Sequence,
    SmallInteger,
    String,
    Text,
    Time,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, INET, JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base

# Sequences
organization_code_seq = Sequence("organization_code_seq", schema="core", start=1)
user_code_seq = Sequence("user_code_seq", schema="core", start=1)


class Organization(Base):
    """Organization tenant entity."""

    __tablename__ = "organizations"
    __table_args__ = (
        CheckConstraint(
            "organization_age_years IS NULL OR organization_age_years >= 0",
            name="organizations_age_years_ck",
        ),
        CheckConstraint(
            "status IN ('ACTIVE', 'SUSPENDED', 'ARCHIVED')",
            name="organizations_status_ck",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_code: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        unique=True,
        server_default=text("'ORG-' || lpad(nextval('core.organization_code_seq')::text, 6, '0')"),
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    industry: Mapped[str] = mapped_column(String(100), nullable=False)
    country_code: Mapped[str] = mapped_column(String(2), nullable=False)
    organization_type: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        default="Company",
        server_default=text("'Company'"),
    )
    website: Mapped[str | None] = mapped_column(Text, nullable=True)
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    timezone: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="Asia/Kolkata",
        server_default=text("'Asia/Kolkata'"),
    )
    currency_code: Mapped[str] = mapped_column(
        String(3),
        nullable=False,
        default="INR",
        server_default=text("'INR'"),
    )
    estimated_team_size_range: Mapped[str | None] = mapped_column(String(20), nullable=True)
    organization_age_years: Mapped[int | None] = mapped_column(Integer, nullable=True)
    logo_object_key: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="ACTIVE",
        server_default=text("'ACTIVE'"),
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "core.users.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_organizations_created_by_user_id_users",
        ),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Relationships
    settings: Mapped[OrganizationSetting | None] = relationship(
        "OrganizationSetting",
        back_populates="organization",
        uselist=False,
        cascade="all, delete-orphan",
    )


class User(Base):
    """User account entity."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "status IN ('SETUP_PENDING', 'INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED')",
            name="users_status_ck",
        ),
        CheckConstraint(
            "(status = 'SETUP_PENDING' AND organization_id IS NULL) "
            "OR (status <> 'SETUP_PENDING' AND organization_id IS NOT NULL)",
            name="users_setup_org_state_ck",
        ),
        Index("users_normalized_email_uq", "normalized_email", unique=True),
        Index("users_org_status_idx", "organization_id", "status"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_code: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        unique=True,
        server_default=text("'USR-' || lpad(nextval('core.user_code_seq')::text, 6, '0')"),
    )
    organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    full_name: Mapped[str] = mapped_column(String(150), nullable=False)
    preferred_display_name: Mapped[str | None] = mapped_column(String(150), nullable=True)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    normalized_email: Mapped[str] = mapped_column(String(320), nullable=False)
    mobile_number: Mapped[str | None] = mapped_column(String(32), nullable=True)
    employee_id: Mapped[str | None] = mapped_column(String(80), nullable=True)
    department_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "core.departments.id",
            ondelete="SET NULL",
            use_alter=True,
            name="fk_users_department_id_departments",
        ),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(String(24), nullable=False)
    force_password_change: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    email_verified_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    activated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    # Relationships
    auth_identities: Mapped[list[AuthIdentity]] = relationship(
        "AuthIdentity",
        back_populates="user",
        cascade="all, delete-orphan",
    )


class AuthIdentity(Base):
    """Authentication identity record for local authentication."""

    __tablename__ = "auth_identities"
    __table_args__ = (
        CheckConstraint("provider IN ('LOCAL')", name="auth_identity_provider_ck"),
        CheckConstraint(
            "provider = 'LOCAL' AND password_hash IS NOT NULL",
            name="auth_identity_provider_fields_ck",
        ),
        UniqueConstraint("user_id", "provider", name="auth_identities_user_provider_uq"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    provider: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="LOCAL",
        server_default=text("'LOCAL'"),
    )
    password_hash: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped[User] = relationship("User", back_populates="auth_identities")


class OrganizationSetting(Base):
    """Organization configuration and policy toggles."""

    __tablename__ = "organization_settings"
    __table_args__ = (
        CheckConstraint(
            "working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]",
            name="org_settings_working_days_ck",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    mandatory_site_for_assets: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    only_allow_leaf_locations: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    allow_unassigned_members_to_contribute_to_work_order: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    working_days: Mapped[list[int]] = mapped_column(
        ARRAY(SmallInteger),
        nullable=False,
        default=list,
        server_default=text("ARRAY[]::SMALLINT[]"),
    )
    default_work_order_priority: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="MEDIUM",
        server_default=text("'MEDIUM'"),
    )
    require_work_order_approval: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    settings_json: Mapped[dict[str, Any]] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    organization: Mapped[Organization] = relationship("Organization", back_populates="settings")


class InstallationSetup(Base):
    """Database-enforced singleton tracking the first-run installation setup lifecycle."""

    __tablename__ = "installation_setup"
    __table_args__ = (
        CheckConstraint("singleton = TRUE", name="installation_singleton_ck"),
        CheckConstraint(
            "state IN ('NOT_STARTED', 'ADMIN_CREATED', 'COMPLETED')",
            name="installation_state_ck",
        ),
        CheckConstraint(
            "(state = 'NOT_STARTED' AND initial_admin_user_id IS NULL AND organization_id IS NULL) "
            "OR (state = 'ADMIN_CREATED' AND initial_admin_user_id IS NOT NULL "
            "AND organization_id IS NULL) "
            "OR (state = 'COMPLETED' AND initial_admin_user_id IS NOT NULL "
            "AND organization_id IS NOT NULL)",
            name="installation_state_refs_ck",
        ),
        {"schema": "core"},
    )

    singleton: Mapped[bool] = mapped_column(
        Boolean,
        primary_key=True,
        default=True,
        server_default=text("TRUE"),
    )
    state: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="NOT_STARTED",
        server_default=text("'NOT_STARTED'"),
    )
    initial_admin_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="RESTRICT"),
        nullable=True,
    )
    organization_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="RESTRICT"),
        nullable=True,
    )
    setup_started_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class Department(Base):
    """Department within an organization."""

    __tablename__ = "departments"
    __table_args__ = (
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')",
            name="departments_status_ck",
        ),
        UniqueConstraint("organization_id", "department_code", name="departments_org_code_uq"),
        UniqueConstraint("organization_id", "name", name="departments_org_name_uq"),
        Index("ix_departments_default_location_id", "default_location_id"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    department_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    default_location_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.locations.id", ondelete="SET NULL"),
        nullable=True,
    )
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="ACTIVE",
        server_default=text("'ACTIVE'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    default_location: Mapped[Any | None] = relationship(
        "Location",
        foreign_keys=[default_location_id],
        lazy="selectin",
    )


class Shift(Base):
    """Operational shift definition."""

    __tablename__ = "shifts"
    __table_args__ = (
        CheckConstraint("status IN ('ACTIVE', 'INACTIVE')", name="shifts_status_ck"),
        CheckConstraint(
            "working_days <@ ARRAY[1,2,3,4,5,6,7]::SMALLINT[]",
            name="shifts_working_days_ck",
        ),
        UniqueConstraint("organization_id", "shift_code", name="shifts_org_code_uq"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    department_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.departments.id", ondelete="SET NULL"),
        nullable=True,
    )
    shift_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    start_time: Mapped[time] = mapped_column(Time, nullable=False)
    end_time: Mapped[time] = mapped_column(Time, nullable=False)
    crosses_midnight: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    working_days: Mapped[list[int]] = mapped_column(
        ARRAY(SmallInteger),
        nullable=False,
        default=list,
        server_default=text("ARRAY[]::SMALLINT[]"),
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="ACTIVE",
        server_default=text("'ACTIVE'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class Team(Base):
    """Operational maintenance team."""

    __tablename__ = "teams"
    __table_args__ = (
        CheckConstraint(
            "status IN ('ACTIVE', 'INACTIVE', 'ARCHIVED')",
            name="teams_status_ck",
        ),
        UniqueConstraint("organization_id", "team_code", name="teams_org_code_uq"),
        UniqueConstraint("organization_id", "name", name="teams_org_name_uq"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    department_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.departments.id", ondelete="SET NULL"),
        nullable=True,
    )
    team_code: Mapped[str] = mapped_column(String(40), nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    team_lead_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="ACTIVE",
        server_default=text("'ACTIVE'"),
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )


class TeamMembership(Base):
    """Team membership association."""

    __tablename__ = "team_memberships"
    __table_args__ = (
        CheckConstraint(
            "membership_role IN ('LEAD', 'SUPERVISOR', 'MEMBER')",
            name="team_memberships_role_ck",
        ),
        {"schema": "core"},
    )

    team_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.teams.id", ondelete="CASCADE"),
        primary_key=True,
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    membership_role: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="MEMBER",
        server_default=text("'MEMBER'"),
    )
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class UserInvitation(Base):
    """User onboarding invitation."""

    __tablename__ = "user_invitations"
    __table_args__ = (
        CheckConstraint(
            "status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')",
            name="user_invitations_status_ck",
        ),
        Index("user_invitations_status_expiry_idx", "status", "expires_at"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    invited_by_user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="RESTRICT"),
        nullable=False,
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="PENDING",
        server_default=text("'PENDING'"),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class UserSession(Base):
    """Active user session tracking refresh tokens."""

    __tablename__ = "user_sessions"
    __table_args__ = (
        Index(
            "user_sessions_user_active_idx",
            "user_id",
            "expires_at",
            postgresql_where=text("revoked_at IS NULL"),
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    refresh_token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    ip_address: Mapped[str | None] = mapped_column(INET, nullable=True)
    user_agent: Mapped[str | None] = mapped_column(Text, nullable=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PasswordResetToken(Base):
    """Self-service password reset token."""

    __tablename__ = "password_reset_tokens"
    __table_args__ = ({"schema": "core"},)

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class EmailChangeVerification(Base):
    """Pending email change verification token."""

    __tablename__ = "email_change_verifications"
    __table_args__ = (
        Index("email_change_user_pending_idx", "user_id", "status"),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    user_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.users.id", ondelete="CASCADE"),
        nullable=False,
    )
    new_email: Mapped[str] = mapped_column(String(320), nullable=False)
    new_normalized_email: Mapped[str] = mapped_column(String(320), nullable=False)
    token_hash: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    status: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="PENDING",
        server_default=text("'PENDING'"),
    )
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )


class AuditLog(Base):
    """Immutable audit trail for security-sensitive and identity events."""

    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("audit_logs_occurred_at_idx", text("occurred_at DESC")),
        Index("audit_logs_actor_idx", "actor_user_id", text("occurred_at DESC")),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    actor_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    event_code: Mapped[str] = mapped_column(String(120), nullable=False)
    target_type: Mapped[str | None] = mapped_column(String(80), nullable=True)
    target_id: Mapped[UUID | None] = mapped_column(nullable=True)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    source_ip: Mapped[str | None] = mapped_column(INET, nullable=True)
    user_agent: Mapped[str | None] = mapped_column(Text, nullable=True)
    metadata_: Mapped[dict[str, Any]] = mapped_column(
        "metadata",
        JSONB,
        nullable=False,
        default=dict,
        server_default=text("'{}'::jsonb"),
    )
