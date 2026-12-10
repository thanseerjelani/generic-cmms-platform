"""Import all SQLAlchemy models to register them on Base.metadata for Alembic.

Identity, access_control, attachments, and locations modules' models are imported here.
"""

from __future__ import annotations

import app.events.inbox
import app.events.models
import app.modules.access_control.models
import app.modules.assets.models
import app.modules.attachments.models
import app.modules.checklists.models
import app.modules.documents.models
import app.modules.identity.models
import app.modules.inventory.models
import app.modules.locations.models
import app.modules.vendors.models  # noqa: F401
import app.modules.work_orders.models  # noqa: F401
