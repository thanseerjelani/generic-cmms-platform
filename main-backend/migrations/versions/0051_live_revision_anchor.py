"""live_revision_anchor_0051

Revision ID: 0051
Revises: 0050
Create Date: 2026-12-14 17:20:00.000000

The live database is already stamped at revision 0051, but the original
0051 migration file is not present in this repository. This no-op revision
restores a locatable Alembic chain so later revisions can upgrade cleanly.
"""

from __future__ import annotations

from collections.abc import Sequence

revision: str = "0051"
down_revision: str | Sequence[str] | None = "0050"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """No-op: live databases are already stamped at this revision."""


def downgrade() -> None:
    """No-op anchor revision."""
    return None
