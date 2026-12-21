"""live_revision_anchor_0050

Revision ID: 0050
Revises: 0049
Create Date: 2026-12-14 17:20:00.000000

The live database is already stamped at revision 0050, but the original
0050 migration file is not present in this repository. This no-op revision
restores a locatable Alembic chain so later revisions can upgrade cleanly.
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0050"
down_revision: str | Sequence[str] | None = "0049"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """No-op: live databases are already stamped at this revision."""


def downgrade() -> None:
    """No-op anchor revision."""
    return None
