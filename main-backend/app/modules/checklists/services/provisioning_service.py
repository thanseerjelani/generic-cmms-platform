"""Idempotent per-organization provisioning of the 9 canonical activity-based Checklists.

Preserves strict separation between the immutable global canonical catalogue
(``core.checklist_group_catalog`` + ``core.checkpoint_library_items``) and each
organization's independently editable Checklists (``core.checklist_templates`` ->
``core.checklist_template_versions`` -> ``core.checklist_template_checkpoints``).

Each organization receives its own 9 PUBLISHED initial activity Checklists with
all 119 canonical checkpoints mapped directly to Version 1 (preserving exact
wording, ``CHKLIB-001``..``CHKLIB-119`` codes, sequence, and source provenance).
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

import structlog
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.checklists.code_generator import generate_template_code
from app.modules.checklists.enums import CheckpointResponseType, TemplateVersionState
from app.modules.checklists.models.catalogue import (
    ChecklistGroupCatalog,
    CheckpointLibraryItem,
)
from app.modules.checklists.models.template import (
    ChecklistTemplate,
    ChecklistTemplateCheckpoint,
    ChecklistTemplateVersion,
)

logger = structlog.get_logger(__name__)

DEFAULT_ACTIVITY_DESCRIPTIONS: dict[str, str] = {
    "CLEANING_HOUSEKEEPING": (
        "Standard preventive maintenance checklist for cleaning and housekeeping activities."
    ),
    "LUBRICATION_GREASING": (
        "Standard preventive maintenance checklist for lubrication and greasing activities."
    ),
    "OIL_COOLANT_FLUID_MANAGEMENT": (
        "Standard preventive maintenance checklist for oil, coolant, and fluid management."
    ),
    "FILTRATION_STRAINERS": (
        "Standard preventive maintenance checklist for filtration and strainer inspection."
    ),
    "MECHANICAL_INSPECTION_WEAR_REPLACEMENT": (
        "Standard preventive maintenance checklist for mechanical wear inspection "
        "and replacement."
    ),
    "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION": (
        "Standard preventive maintenance checklist for alignment, leveling, geometry, "
        "and calibration."
    ),
    "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS": (
        "Standard preventive maintenance checklist for hydraulic and pneumatic system checks."
    ),
    "ELECTRICAL_CONTROLS_SAFETY_DEVICES": (
        "Standard preventive maintenance checklist for electrical, controls, and safety devices."
    ),
    "FUNCTIONAL_GENERAL_CONDITION_CHECKS": (
        "Standard preventive maintenance checklist for functional and general condition checks."
    ),
}


def _compute_seeded_content_hash(
    title_snapshot: str,
    description_snapshot: str | None,
    items: list[CheckpointLibraryItem],
) -> str:
    payload: dict[str, Any] = {
        "title_snapshot": title_snapshot,
        "description_snapshot": description_snapshot,
        "checkpoints": [
            {
                "code": item.code,
                "source_library_item_code": item.code,
                "prompt_snapshot": item.description,
                "response_type": CheckpointResponseType.BOOLEAN.value,
                "is_required": True,
                "display_order": item.display_order,
                "instructions": None,
                "unit": None,
                "expected_value": "Yes",
            }
            for item in items
        ],
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class ChecklistProvisioningService:
    """Provisions organization-owned copies of the 9 canonical activity Checklists."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def has_seeded_checklists(self, organization_id: UUID) -> bool:
        """Return True if this organization already has any system-seeded Checklists."""
        stmt = (
            select(ChecklistTemplate.id)
            .where(
                ChecklistTemplate.organization_id == organization_id,
                ChecklistTemplate.is_system_seeded.is_(True),
            )
            .limit(1)
        )
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def provision_default_checklists(
        self,
        organization_id: UUID,
        *,
        actor_user_id: UUID | None = None,
    ) -> int:
        """Idempotently provision the 9 canonical activity Checklists for ``organization_id``.

        Safe to call concurrently and repeatedly; does not commit the outer
        transaction so callers (such as Organization Setup) remain atomic.
        Returns the number of Checklists created during this call.
        """
        # Acquire transaction-scoped advisory lock per organization to prevent race duplicates
        await self.session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
            {"lock_key": f"checklist_seed:{organization_id}"},
        )

        if await self.has_seeded_checklists(organization_id):
            return 0

        groups = list(
            (
                await self.session.execute(
                    select(ChecklistGroupCatalog)
                    .where(ChecklistGroupCatalog.is_active.is_(True))
                    .order_by(ChecklistGroupCatalog.display_order.asc())
                )
            )
            .scalars()
            .all()
        )
        if not groups:
            return 0

        library_items = list(
            (
                await self.session.execute(
                    select(CheckpointLibraryItem)
                    .where(CheckpointLibraryItem.is_active.is_(True))
                    .order_by(
                        CheckpointLibraryItem.group_catalog_id.asc(),
                        CheckpointLibraryItem.display_order.asc(),
                    )
                )
            )
            .scalars()
            .all()
        )
        items_by_group: dict[UUID, list[CheckpointLibraryItem]] = {}
        for item in library_items:
            items_by_group.setdefault(item.group_catalog_id, []).append(item)

        existing_names_result = await self.session.execute(
            select(ChecklistTemplate.name).where(
                ChecklistTemplate.organization_id == organization_id
            )
        )
        existing_lower_names = {n.strip().lower() for (n,) in existing_names_result.all()}

        existing_sources_result = await self.session.execute(
            select(ChecklistTemplate.source_group_catalog_id).where(
                ChecklistTemplate.organization_id == organization_id,
                ChecklistTemplate.source_group_catalog_id.is_not(None),
            )
        )
        existing_source_ids = {gid for (gid,) in existing_sources_result.all()}

        now_utc = datetime.now(timezone.utc)
        created_count = 0

        for grp in groups:
            if grp.id in existing_source_ids or grp.name.strip().lower() in existing_lower_names:
                continue

            template_code = await generate_template_code(self.session)
            description = (
                grp.description
                or DEFAULT_ACTIVITY_DESCRIPTIONS.get(grp.code)
                or f"Standard preventive maintenance checklist for {grp.name}."
            )
            grp_items = items_by_group.get(grp.id, [])
            content_hash = _compute_seeded_content_hash(grp.name, description, grp_items)

            template = ChecklistTemplate(
                organization_id=organization_id,
                template_code=template_code,
                name=grp.name,
                description=description,
                source_group_catalog_id=grp.id,
                is_system_seeded=True,
                is_active=True,
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
                created_at=now_utc,
                updated_at=now_utc,
            )
            self.session.add(template)
            await self.session.flush()

            version = ChecklistTemplateVersion(
                template_id=template.id,
                version_number=1,
                state=TemplateVersionState.PUBLISHED.value,
                title_snapshot=grp.name,
                description_snapshot=description,
                content_hash=content_hash,
                published_at=now_utc,
                published_by_user_id=actor_user_id,
                created_by_user_id=actor_user_id,
                updated_by_user_id=actor_user_id,
                created_at=now_utc,
                updated_at=now_utc,
            )
            self.session.add(version)
            await self.session.flush()

            template.current_published_version_id = version.id

            for item in grp_items:
                cp = ChecklistTemplateCheckpoint(
                    template_version_id=version.id,
                    template_group_id=None,
                    source_library_item_id=item.id,
                    code=item.code,
                    prompt_snapshot=item.description,
                    response_type=CheckpointResponseType.BOOLEAN.value,
                    is_required=True,
                    display_order=item.display_order,
                    instructions=None,
                    unit=None,
                    expected_value="Yes",
                    created_at=now_utc,
                    updated_at=now_utc,
                )
                self.session.add(cp)

            created_count += 1

        if created_count > 0:
            await self.session.flush()
            logger.info(
                "Provisioned default activity checklists for organization",
                organization_id=str(organization_id),
                checklists_created=created_count,
            )
        return created_count
