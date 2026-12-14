"""external_teams_and_members

Revision ID: 0051
Revises: 0050
Create Date: 2026-12-14 16:22:00.000000

Add ``team_type`` ('INTERNAL' | 'EXTERNAL') to ``core.teams`` and create
``core.team_external_members`` so organizations can create maintenance teams
with outside-organization member names (no system login accounts).
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0051"
down_revision: str | Sequence[str] | None = "0050"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add team_type to core.teams and create core.team_external_members."""
    op.add_column(
        "teams",
        sa.Column(
            "team_type",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'INTERNAL'"),
        ),
        schema="core",
    )
    op.create_check_constraint(
        "teams_team_type_ck",
        "teams",
        "team_type IN ('INTERNAL', 'EXTERNAL')",
        schema="core",
    )

    op.create_table(
        "team_external_members",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "team_id",
            sa.Uuid(),
            sa.ForeignKey("core.teams.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("full_name", sa.String(length=120), nullable=False),
        sa.Column(
            "role_label",
            sa.String(length=40),
            nullable=False,
            server_default=sa.text("'MEMBER'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
        sa.CheckConstraint(
            "role_label IN ('LEAD', 'SUPERVISOR', 'MEMBER')",
            name="team_external_members_role_ck",
        ),
        schema="core",
    )
    op.create_index(
        "ix_team_external_members_team_id",
        "team_external_members",
        ["team_id"],
        schema="core",
    )


def downgrade() -> None:
    """Drop core.team_external_members and team_type from core.teams."""
    op.drop_index(
        "ix_team_external_members_team_id",
        table_name="team_external_members",
        schema="core",
    )
    op.drop_table("team_external_members", schema="core")
    op.drop_constraint("teams_team_type_ck", "teams", schema="core", type_="check")
    op.drop_column("teams", "team_type", schema="core")
