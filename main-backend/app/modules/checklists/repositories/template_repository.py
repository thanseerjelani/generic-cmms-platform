"""Repository layer for organization-scoped Checklists, Versions, and Checkpoints."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import asc, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.checklists.enums import TemplateVersionState
from app.modules.checklists.models.template import (
    ChecklistTemplate,
    ChecklistTemplateCheckpoint,
    ChecklistTemplateGroup,
    ChecklistTemplateVersion,
)


def _version_eager_options() -> list[Any]:
    return [
        selectinload(ChecklistTemplate.versions)
        .selectinload(ChecklistTemplateVersion.checkpoints)
        .selectinload(ChecklistTemplateCheckpoint.source_library_item),
        selectinload(ChecklistTemplate.versions)
        .selectinload(ChecklistTemplateVersion.groups)
        .selectinload(ChecklistTemplateGroup.group_catalog),
        selectinload(ChecklistTemplate.versions)
        .selectinload(ChecklistTemplateVersion.groups)
        .selectinload(ChecklistTemplateGroup.checkpoints)
        .selectinload(ChecklistTemplateCheckpoint.source_library_item),
    ]


class ChecklistTemplateRepository:
    """Organization-scoped persistence queries for checklists, versions, and checkpoints."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_template_by_id(
        self,
        organization_id: UUID,
        template_id: UUID,
        *,
        with_versions: bool = False,
    ) -> ChecklistTemplate | None:
        """Fetch a checklist scoped strictly to ``organization_id``."""
        stmt = select(ChecklistTemplate).where(
            ChecklistTemplate.id == template_id,
            ChecklistTemplate.organization_id == organization_id,
        )
        if with_versions:
            stmt = stmt.options(*_version_eager_options()).execution_options(
                populate_existing=True
            )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_template_by_name(
        self,
        organization_id: UUID,
        name: str,
        *,
        exclude_template_id: UUID | None = None,
    ) -> ChecklistTemplate | None:
        """Case-insensitive trimmed name lookup within an organization."""
        normalized = name.strip().lower()
        stmt = select(ChecklistTemplate).where(
            ChecklistTemplate.organization_id == organization_id,
            func.lower(func.btrim(ChecklistTemplate.name)) == normalized,
        )
        if exclude_template_id is not None:
            stmt = stmt.where(ChecklistTemplate.id != exclude_template_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    def _build_filtered_query(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        is_active: bool | None = None,
        version_state: TemplateVersionState | None = None,
        created_from: date | None = None,
        created_to: date | None = None,
    ) -> Any:
        base_stmt = select(ChecklistTemplate).where(
            ChecklistTemplate.organization_id == organization_id
        )

        if is_active is not None:
            base_stmt = base_stmt.where(ChecklistTemplate.is_active.is_(is_active))

        if created_from is not None:
            start_dt = datetime.combine(created_from, time.min, tzinfo=timezone.utc)
            base_stmt = base_stmt.where(ChecklistTemplate.created_at >= start_dt)

        if created_to is not None:
            end_exclusive = datetime.combine(
                created_to + timedelta(days=1), time.min, tzinfo=timezone.utc
            )
            base_stmt = base_stmt.where(ChecklistTemplate.created_at < end_exclusive)

        if search and search.strip():
            pattern = f"%{search.strip()}%"
            cp_match = (
                select(ChecklistTemplateCheckpoint.id)
                .join(
                    ChecklistTemplateVersion,
                    ChecklistTemplateCheckpoint.template_version_id
                    == ChecklistTemplateVersion.id,
                )
                .where(
                    ChecklistTemplateVersion.template_id == ChecklistTemplate.id,
                    or_(
                        ChecklistTemplateCheckpoint.code.ilike(pattern),
                        ChecklistTemplateCheckpoint.prompt_snapshot.ilike(pattern),
                    ),
                )
                .exists()
            )
            base_stmt = base_stmt.where(
                or_(
                    ChecklistTemplate.name.ilike(pattern),
                    ChecklistTemplate.template_code.ilike(pattern),
                    ChecklistTemplate.description.ilike(pattern),
                    cp_match,
                )
            )

        if version_state is not None:
            version_exists = (
                select(ChecklistTemplateVersion.id)
                .where(
                    ChecklistTemplateVersion.template_id == ChecklistTemplate.id,
                    ChecklistTemplateVersion.state == version_state.value,
                )
                .exists()
            )
            base_stmt = base_stmt.where(version_exists)

        return base_stmt

    def _build_order_by(self, sort_by: str, sort_dir: str) -> list[Any]:
        direction = asc if sort_dir.lower() == "asc" else desc
        if sort_by == "name":
            return [
                direction(func.lower(ChecklistTemplate.name)),
                desc(ChecklistTemplate.created_at),
            ]
        if sort_by == "created_at":
            return [direction(ChecklistTemplate.created_at), asc(ChecklistTemplate.template_code)]
        if sort_by == "checkpoint_count":
            latest_ver_id_subq = (
                select(ChecklistTemplateVersion.id)
                .where(ChecklistTemplateVersion.template_id == ChecklistTemplate.id)
                .order_by(ChecklistTemplateVersion.version_number.desc())
                .limit(1)
                .correlate(ChecklistTemplate)
                .scalar_subquery()
            )
            ref_version_id = func.coalesce(
                ChecklistTemplate.current_published_version_id,
                latest_ver_id_subq,
            )
            cp_count_subq = (
                select(func.count(ChecklistTemplateCheckpoint.id))
                .where(ChecklistTemplateCheckpoint.template_version_id == ref_version_id)
                .correlate(ChecklistTemplate)
                .scalar_subquery()
            )
            return [direction(cp_count_subq), asc(func.lower(ChecklistTemplate.name))]
        # Default: updated_at
        return [
            direction(ChecklistTemplate.updated_at),
            desc(ChecklistTemplate.created_at),
        ]

    async def list_templates(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        is_active: bool | None = None,
        version_state: TemplateVersionState | None = None,
        created_from: date | None = None,
        created_to: date | None = None,
        sort_by: str = "updated_at",
        sort_dir: str = "desc",
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[ChecklistTemplate], int]:
        """List organization-scoped checklists with filtering, sorting, and pagination."""
        base_stmt = self._build_filtered_query(
            organization_id,
            search=search,
            is_active=is_active,
            version_state=version_state,
            created_from=created_from,
            created_to=created_to,
        )

        count_stmt = select(func.count()).select_from(base_stmt.subquery())
        total = int((await self.session.execute(count_stmt)).scalar_one())

        offset = (page - 1) * page_size
        order_clauses = self._build_order_by(sort_by, sort_dir)
        items_stmt = (
            base_stmt.options(*_version_eager_options())
            .order_by(*order_clauses)
            .offset(offset)
            .limit(page_size)
        )
        items = list((await self.session.execute(items_stmt)).scalars().all())
        return items, total

    async def list_templates_for_export(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        is_active: bool | None = None,
        version_state: TemplateVersionState | None = None,
        created_from: date | None = None,
        created_to: date | None = None,
        sort_by: str = "created_at",
        sort_dir: str = "desc",
        max_rows: int = 5000,
    ) -> list[ChecklistTemplate]:
        """Return all matching checklists (unpaginated up to defensive cap) for CSV export."""
        base_stmt = self._build_filtered_query(
            organization_id,
            search=search,
            is_active=is_active,
            version_state=version_state,
            created_from=created_from,
            created_to=created_to,
        )
        order_clauses = self._build_order_by(sort_by, sort_dir)
        items_stmt = (
            base_stmt.options(*_version_eager_options())
            .order_by(*order_clauses)
            .limit(max_rows)
        )
        return list((await self.session.execute(items_stmt)).scalars().all())

    async def get_version_by_id(
        self,
        organization_id: UUID,
        version_id: UUID,
        *,
        with_content: bool = True,
    ) -> ChecklistTemplateVersion | None:
        """Fetch a template version scoped strictly to ``organization_id``."""
        stmt = (
            select(ChecklistTemplateVersion)
            .join(
                ChecklistTemplate,
                ChecklistTemplateVersion.template_id == ChecklistTemplate.id,
            )
            .where(
                ChecklistTemplateVersion.id == version_id,
                ChecklistTemplate.organization_id == organization_id,
            )
        )
        if with_content:
            stmt = stmt.options(
                selectinload(ChecklistTemplateVersion.template),
                selectinload(ChecklistTemplateVersion.checkpoints).selectinload(
                    ChecklistTemplateCheckpoint.source_library_item
                ),
                selectinload(ChecklistTemplateVersion.groups).selectinload(
                    ChecklistTemplateGroup.group_catalog
                ),
                selectinload(ChecklistTemplateVersion.groups)
                .selectinload(ChecklistTemplateGroup.checkpoints)
                .selectinload(ChecklistTemplateCheckpoint.source_library_item),
            ).execution_options(populate_existing=True)
        else:
            stmt = stmt.options(
                selectinload(ChecklistTemplateVersion.template)
            ).execution_options(populate_existing=True)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_versions_for_template(
        self,
        organization_id: UUID,
        template_id: UUID,
    ) -> list[ChecklistTemplateVersion]:
        """List all versions of an organization-scoped template ordered newest first."""
        stmt = (
            select(ChecklistTemplateVersion)
            .join(
                ChecklistTemplate,
                ChecklistTemplateVersion.template_id == ChecklistTemplate.id,
            )
            .where(
                ChecklistTemplateVersion.template_id == template_id,
                ChecklistTemplate.organization_id == organization_id,
            )
            .options(
                selectinload(ChecklistTemplateVersion.checkpoints),
                selectinload(ChecklistTemplateVersion.groups).selectinload(
                    ChecklistTemplateGroup.checkpoints
                ),
            )
            .order_by(ChecklistTemplateVersion.version_number.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def get_active_draft_version(
        self,
        template_id: UUID,
    ) -> ChecklistTemplateVersion | None:
        """Return the active DRAFT version for a template if one exists."""
        stmt = select(ChecklistTemplateVersion).where(
            ChecklistTemplateVersion.template_id == template_id,
            ChecklistTemplateVersion.state == TemplateVersionState.DRAFT.value,
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def get_max_version_number(self, template_id: UUID) -> int:
        """Return the highest version number for a template (0 if none)."""
        stmt = select(func.coalesce(func.max(ChecklistTemplateVersion.version_number), 0)).where(
            ChecklistTemplateVersion.template_id == template_id
        )
        return int((await self.session.execute(stmt)).scalar_one())

    async def create_template(self, template: ChecklistTemplate) -> ChecklistTemplate:
        """Add a new ChecklistTemplate to the session and flush."""
        self.session.add(template)
        await self.session.flush()
        return template

    async def delete_template(self, template: ChecklistTemplate) -> None:
        """Delete an unpublished draft-only checklist template and its draft checkpoints."""
        for version in list(template.versions):
            for cp in list(version.checkpoints):
                await self.session.delete(cp)
            version.checkpoints.clear()
        await self.session.flush()
        await self.session.delete(template)
        await self.session.flush()

    async def create_version(self, version: ChecklistTemplateVersion) -> ChecklistTemplateVersion:
        """Add a new ChecklistTemplateVersion to the session and flush."""
        self.session.add(version)
        await self.session.flush()
        return version

    async def create_template_group(
        self, group: ChecklistTemplateGroup
    ) -> ChecklistTemplateGroup:
        """Add a new ChecklistTemplateGroup to the session and flush."""
        self.session.add(group)
        await self.session.flush()
        return group

    async def create_template_checkpoint(
        self, checkpoint: ChecklistTemplateCheckpoint
    ) -> ChecklistTemplateCheckpoint:
        """Add a new ChecklistTemplateCheckpoint to the session and flush."""
        self.session.add(checkpoint)
        await self.session.flush()
        return checkpoint
