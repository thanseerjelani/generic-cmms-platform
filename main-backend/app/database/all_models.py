"""Import all SQLAlchemy models to register them on Base.metadata for Alembic.

Both identity and access_control modules' models are imported here.
"""

from __future__ import annotations

import app.modules.access_control.models
import app.modules.identity.models  # noqa: F401
