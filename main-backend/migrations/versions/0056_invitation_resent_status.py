"""invitation_resent_status

Revision ID: 0056
Revises: 0055
Create Date: 2026-12-29 11:30:00.000000

Allow invitation status RESENT so a resend is distinct from a revoke.
Backfill previously resent invitations that were stored as REVOKED.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "0056"
down_revision: str | Sequence[str] | None = "0055"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CONSTRAINT_NAMES = (
    "user_invitations_status_ck",
    "ck_user_invitations_user_invitations_status_ck",
)


def _drop_status_constraint() -> None:
    for name in CONSTRAINT_NAMES:
        op.execute(f"ALTER TABLE core.user_invitations DROP CONSTRAINT IF EXISTS {name}")


def upgrade() -> None:
    _drop_status_constraint()
    op.create_check_constraint(
        "user_invitations_status_ck",
        "user_invitations",
        "status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED', 'RESENT')",
        schema="core",
    )
    op.execute(
        """
        UPDATE core.user_invitations AS inv
        SET status = 'RESENT'
        WHERE inv.status = 'REVOKED'
          AND inv.id::text IN (
            SELECT metadata->>'previous_invitation_id'
            FROM core.audit_logs
            WHERE event_code = 'INVITATION_RESENT'
              AND metadata->>'previous_invitation_id' IS NOT NULL
          )
        """
    )


def downgrade() -> None:
    op.execute(
        """
        UPDATE core.user_invitations
        SET status = 'REVOKED'
        WHERE status = 'RESENT'
        """
    )
    _drop_status_constraint()
    op.create_check_constraint(
        "user_invitations_status_ck",
        "user_invitations",
        "status IN ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED')",
        schema="core",
    )
