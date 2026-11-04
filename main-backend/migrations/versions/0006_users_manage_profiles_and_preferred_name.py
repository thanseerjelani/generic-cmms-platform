"""users_manage_profiles_and_preferred_name

Revision ID: 0006
Revises: 0005
Create Date: 2026-11-03 15:30:00.000000

Enhancement 2 changes:
- Adds preferred_display_name column to core.users (nullable string(150)).
- Creates core.email_change_verifications table for verified email change workflow.
- Seeds users.manage_profiles permission (assignable_to_custom_roles = false).
- Grants users.manage_profiles exclusively to the built-in ADMIN role.
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = "0006"
down_revision: str | Sequence[str] | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Apply schema updates and seed users.manage_profiles permission."""
    # 1. Add preferred_display_name column to core.users
    op.add_column(
        "users",
        sa.Column("preferred_display_name", sa.String(150), nullable=True),
        schema="core",
    )

    # 2. Create email_change_verifications table in core schema
    op.create_table(
        "email_change_verifications",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("core.users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("new_email", sa.String(320), nullable=False),
        sa.Column("new_normalized_email", sa.String(320), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False, unique=True),
        sa.Column(
            "status",
            sa.String(24),
            nullable=False,
            server_default=sa.text("'PENDING'"),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        schema="core",
    )
    op.create_index(
        "email_change_user_pending_idx",
        "email_change_verifications",
        ["user_id", "status"],
        schema="core",
    )

    # 3. Seed users.manage_profiles permission
    op.execute("""
        INSERT INTO core.permissions (
            code, module_code, resource_code, action_code, description,
            assignable_to_custom_roles
        )
        VALUES (
            'users.manage_profiles', 'users', 'profiles', 'manage',
            'Manage official employee profiles and identities', FALSE
        )
        ON CONFLICT (code) DO NOTHING;
    """)

    # 4. Grant users.manage_profiles exclusively to ADMIN
    op.execute("""
        INSERT INTO core.role_permissions (role_id, permission_id)
        SELECT r.id, p.id
        FROM core.roles r, core.permissions p
        WHERE r.code = 'ADMIN' AND p.code = 'users.manage_profiles'
        ON CONFLICT (role_id, permission_id) DO NOTHING;
    """)


def downgrade() -> None:
    """Revert schema changes and remove users.manage_profiles."""
    # 1. Remove users.manage_profiles role grants
    op.execute("""
        DELETE FROM core.role_permissions
        WHERE permission_id = (SELECT id FROM core.permissions WHERE code = 'users.manage_profiles');
    """)

    # 2. Delete users.manage_profiles permission
    op.execute("""
        DELETE FROM core.permissions WHERE code = 'users.manage_profiles';
    """)

    # 3. Drop email_change_verifications table
    op.drop_index(
        "email_change_user_pending_idx",
        table_name="email_change_verifications",
        schema="core",
    )
    op.drop_table("email_change_verifications", schema="core")

    # 4. Drop preferred_display_name column from core.users
    op.drop_column("users", "preferred_display_name", schema="core")

