"""live_revision_anchor

Revision ID: 0043
Revises: 0042
Create Date: 2026-12-14 11:25:00.000000

The live database is already stamped at revision 0043, but the original
0043 migration file is not present in this repository. This no-op revision
restores a locatable Alembic chain so later revisions can upgrade cleanly.
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0043"
down_revision: str | Sequence[str] | None = "0042"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """No-op: live databases are already stamped at this revision."""


def downgrade() -> None:
    """No-op anchor revision."""
    return None