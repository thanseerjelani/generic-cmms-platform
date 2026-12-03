"""Document schemas export."""

from __future__ import annotations

from app.modules.documents.schemas.document import (
    DocumentCreate,
    DocumentListOut,
    DocumentOut,
    DocumentUpdate,
)

__all__ = ["DocumentCreate", "DocumentUpdate", "DocumentOut", "DocumentListOut"]
