"""SQLAlchemy models for organization-scoped Checklist Templates and Immutable Versions.

Tables (schema ``core``):
- ``core.checklist_templates``: Organization-scoped, machine-independent template identity.
- ``core.checklist_template_versions``: Versioned snapshots (DRAFT -> PUBLISHED -> RETIRED).
- ``core.checklist_template_groups``: Ordered group snapshots within a template version.
- ``core.checklist_template_checkpoints``: Ordered checkpoint snapshots within a group.

STRICT PHASE 1 RULES:
- Machine-independent: no asset, asset-class, schedule, assignment, or Work Order FKs.
- Zero frequency, interval, recurrence, or scoring fields.
- Response types restricted strictly to BOOLEAN, NUMERIC, TEXT.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import TYPE_CHECKING, Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base
from app.modules.checklists.enums import TemplateVersionState

if TYPE_CHECKING:
    from app.modules.checklists.models.catalogue import (
        ChecklistGroupCatalog,
        CheckpointLibraryItem,
    )


class ChecklistTemplate(Base):
    """Organization-scoped Checklist Template identity.

    Template identity tracks immutable ``template_code`` (``CHK-000001``),
    active/retired template status (``is_active`` / ``retired_at``), and a
    pointer to the currently active published version
    (``current_published_version_id``). Authoritative version lifecycle
    (``DRAFT``, ``PUBLISHED``, ``RETIRED``) lives exclusively on
    :class:`ChecklistTemplateVersion` to avoid conflicting duplicate lifecycle
    columns.
    """

    __tablename__ = "checklist_templates"
    __table_args__ = (
        CheckConstraint("btrim(template_code) <> ''", name="template_code_not_empty"),
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        CheckConstraint("name = btrim(name)", name="name_trimmed"),
        UniqueConstraint("template_code", name="uq_checklist_templates_code"),
        Index(
            "uq_checklist_templates_org_name_lower",
            "organization_id",
            text("lower(btrim(name))"),
            unique=True,
        ),
        Index("ix_checklist_templates_organization_id", "organization_id"),
        Index("ix_checklist_templates_org_active", "organization_id", "is_active"),
        Index(
            "uq_checklist_templates_org_source_group",
            "organization_id",
            "source_group_catalog_id",
            unique=True,
            postgresql_where=text("source_group_catalog_id IS NOT NULL"),
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    organization_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.organizations.id", ondelete="CASCADE"),
        nullable=False,
    )
    template_code: Mapped[str] = mapped_column(String(32), nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_group_catalog_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "core.checklist_group_catalog.id",
            name="fk_checklist_templates_source_group_catalog",
            ondelete="RESTRICT",
        ),
        nullable=True,
    )
    is_system_seeded: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("FALSE"),
    )
    current_published_version_id: Mapped[UUID | None] = mapped_column(
        ForeignKey(
            "core.checklist_template_versions.id",
            name="fk_checklist_templates_current_published_version",
            ondelete="SET NULL",
            use_alter=True,
        ),
        nullable=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retired_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    versions: Mapped[list[ChecklistTemplateVersion]] = relationship(
        "ChecklistTemplateVersion",
        back_populates="template",
        foreign_keys="ChecklistTemplateVersion.template_id",
        order_by="ChecklistTemplateVersion.version_number.desc()",
        cascade="all, delete-orphan",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        if "description" in kwargs and isinstance(kwargs["description"], str):
            cleaned = kwargs["description"].strip()
            kwargs["description"] = cleaned or None
        kwargs.setdefault("is_active", True)
        kwargs.setdefault("is_system_seeded", False)
        super().__init__(**kwargs)


class ChecklistTemplateVersion(Base):
    """Versioned snapshot of a Checklist Template.

    Once transitioned to ``PUBLISHED``, a version and all of its groups and
    checkpoints are strictly immutable. Further changes must be authored in a
    new ``DRAFT`` version created from a published version.
    """

    __tablename__ = "checklist_template_versions"
    __table_args__ = (
        CheckConstraint("version_number >= 1", name="version_number_positive"),
        CheckConstraint(
            "state IN ('DRAFT', 'PUBLISHED', 'RETIRED')",
            name="state_valid",
        ),
        CheckConstraint("btrim(title_snapshot) <> ''", name="title_snapshot_not_empty"),
        CheckConstraint(
            "(state <> 'PUBLISHED') OR (content_hash IS NOT NULL AND published_at IS NOT NULL)",
            name="published_requires_hash_and_timestamp",
        ),
        UniqueConstraint(
            "template_id",
            "version_number",
            name="uq_checklist_template_versions_template_ver",
        ),
        Index(
            "uq_checklist_template_versions_single_draft",
            "template_id",
            unique=True,
            postgresql_where=text("state = 'DRAFT'"),
        ),
        Index(
            "ix_checklist_template_versions_template_state",
            "template_id",
            "state",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    template_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_templates.id", ondelete="CASCADE"),
        nullable=False,
    )
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    state: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=TemplateVersionState.DRAFT.value,
        server_default=text("'DRAFT'"),
    )
    title_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    description_snapshot: Mapped[str | None] = mapped_column(Text, nullable=True)
    change_summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    content_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)
    source_version_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.checklist_template_versions.id", ondelete="SET NULL"),
        nullable=True,
    )
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    published_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    retired_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    updated_by_user_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.users.id", ondelete="SET NULL"),
        nullable=True,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    template: Mapped[ChecklistTemplate] = relationship(
        "ChecklistTemplate",
        back_populates="versions",
        foreign_keys=[template_id],
        lazy="selectin",
    )
    groups: Mapped[list[ChecklistTemplateGroup]] = relationship(
        "ChecklistTemplateGroup",
        back_populates="template_version",
        order_by="ChecklistTemplateGroup.display_order",
        cascade="all, delete-orphan",
    )
    checkpoints: Mapped[list[ChecklistTemplateCheckpoint]] = relationship(
        "ChecklistTemplateCheckpoint",
        back_populates="template_version",
        foreign_keys="ChecklistTemplateCheckpoint.template_version_id",
        order_by="ChecklistTemplateCheckpoint.display_order",
        passive_deletes=True,
        overlaps="checkpoints,template_group",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "title_snapshot" in kwargs and isinstance(kwargs["title_snapshot"], str):
            kwargs["title_snapshot"] = kwargs["title_snapshot"].strip()
        if "description_snapshot" in kwargs and isinstance(kwargs["description_snapshot"], str):
            cleaned = kwargs["description_snapshot"].strip()
            kwargs["description_snapshot"] = cleaned or None
        if "change_summary" in kwargs and isinstance(kwargs["change_summary"], str):
            cleaned_summary = kwargs["change_summary"].strip()
            kwargs["change_summary"] = cleaned_summary or None
        kwargs.setdefault("state", TemplateVersionState.DRAFT.value)
        super().__init__(**kwargs)


class ChecklistTemplateGroup(Base):
    """Ordered maintenance group snapshot belonging to a specific template version."""

    __tablename__ = "checklist_template_groups"
    __table_args__ = (
        CheckConstraint("btrim(group_name_snapshot) <> ''", name="group_name_snapshot_not_empty"),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        UniqueConstraint(
            "template_version_id",
            "group_catalog_id",
            name="uq_checklist_template_groups_version_catalog",
        ),
        UniqueConstraint(
            "template_version_id",
            "display_order",
            name="uq_checklist_template_groups_version_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        Index(
            "ix_checklist_template_groups_version_order",
            "template_version_id",
            "display_order",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    template_version_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_template_versions.id", ondelete="CASCADE"),
        nullable=False,
    )
    group_catalog_id: Mapped[UUID] = mapped_column(
        ForeignKey("core.checklist_group_catalog.id", ondelete="RESTRICT"),
        nullable=False,
    )
    group_name_snapshot: Mapped[str] = mapped_column(String(160), nullable=False)
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    template_version: Mapped[ChecklistTemplateVersion] = relationship(
        "ChecklistTemplateVersion",
        back_populates="groups",
    )
    group_catalog: Mapped[ChecklistGroupCatalog] = relationship(
        "ChecklistGroupCatalog",
        lazy="selectin",
    )
    checkpoints: Mapped[list[ChecklistTemplateCheckpoint]] = relationship(
        "ChecklistTemplateCheckpoint",
        back_populates="template_group",
        order_by="ChecklistTemplateCheckpoint.display_order",
        cascade="all, delete-orphan",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "group_name_snapshot" in kwargs and isinstance(kwargs["group_name_snapshot"], str):
            kwargs["group_name_snapshot"] = kwargs["group_name_snapshot"].strip()
        super().__init__(**kwargs)


class ChecklistTemplateCheckpoint(Base):
    """Ordered checkpoint definition snapshot within a template version group.

    Response type must be explicitly set by the template author to one of:
    ``BOOLEAN``, ``NUMERIC``, or ``TEXT``.
    """

    __tablename__ = "checklist_template_checkpoints"
    __table_args__ = (
        CheckConstraint("btrim(code) <> ''", name="code_not_empty"),
        CheckConstraint("btrim(prompt_snapshot) <> ''", name="prompt_snapshot_not_empty"),
        CheckConstraint(
            "response_type IN ('BOOLEAN', 'NUMERIC', 'TEXT')",
            name="response_type_valid",
        ),
        CheckConstraint("display_order >= 1", name="display_order_positive"),
        UniqueConstraint(
            "template_group_id",
            "code",
            name="uq_checklist_template_checkpoints_group_code",
        ),
        UniqueConstraint(
            "template_group_id",
            "display_order",
            name="uq_checklist_template_checkpoints_group_order",
            deferrable=True,
            initially="DEFERRED",
        ),
        Index(
            "ix_checklist_template_checkpoints_group_order",
            "template_group_id",
            "display_order",
        ),
        Index(
            "ix_checklist_template_checkpoints_version_order",
            "template_version_id",
            "display_order",
        ),
        Index(
            "uq_checklist_checkpoints_flat_version_code",
            "template_version_id",
            "code",
            unique=True,
            postgresql_where=text("template_group_id IS NULL"),
        ),
        Index(
            "uq_checklist_checkpoints_flat_version_order",
            "template_version_id",
            "display_order",
            unique=True,
            postgresql_where=text("template_group_id IS NULL"),
        ),
        Index(
            "ix_checklist_template_checkpoints_source_item",
            "source_library_item_id",
        ),
        {"schema": "core"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    template_version_id: Mapped[UUID] = mapped_column(
        ForeignKey(
            "core.checklist_template_versions.id",
            name="fk_checklist_template_checkpoints_version",
            ondelete="CASCADE",
        ),
        nullable=False,
    )
    template_group_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.checklist_template_groups.id", ondelete="CASCADE"),
        nullable=True,
    )
    source_library_item_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("core.checkpoint_library_items.id", ondelete="RESTRICT"),
        nullable=True,
    )
    code: Mapped[str] = mapped_column(String(80), nullable=False)
    prompt_snapshot: Mapped[str] = mapped_column(Text, nullable=False)
    response_type: Mapped[str] = mapped_column(String(20), nullable=False)
    is_required: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    display_order: Mapped[int] = mapped_column(Integer, nullable=False)
    instructions: Mapped[str | None] = mapped_column(Text, nullable=True)
    unit: Mapped[str | None] = mapped_column(String(40), nullable=True)
    expected_value: Mapped[str | None] = mapped_column(String(120), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
        server_default=text("now()"),
        onupdate=lambda: datetime.now(timezone.utc),
    )

    template_version: Mapped[ChecklistTemplateVersion] = relationship(
        "ChecklistTemplateVersion",
        back_populates="checkpoints",
        foreign_keys=[template_version_id],
        overlaps="checkpoints,template_group",
    )
    template_group: Mapped[ChecklistTemplateGroup | None] = relationship(
        "ChecklistTemplateGroup",
        back_populates="checkpoints",
        overlaps="checkpoints,template_version",
    )
    source_library_item: Mapped[CheckpointLibraryItem | None] = relationship(
        "CheckpointLibraryItem",
        lazy="selectin",
    )

    def __init__(self, **kwargs: Any) -> None:
        if "code" in kwargs and isinstance(kwargs["code"], str):
            kwargs["code"] = kwargs["code"].strip().upper()
        if "prompt_snapshot" in kwargs and isinstance(kwargs["prompt_snapshot"], str):
            kwargs["prompt_snapshot"] = kwargs["prompt_snapshot"].strip()
        if "instructions" in kwargs and isinstance(kwargs["instructions"], str):
            cleaned_inst = kwargs["instructions"].strip()
            kwargs["instructions"] = cleaned_inst or None
        if "unit" in kwargs and isinstance(kwargs["unit"], str):
            cleaned_unit = kwargs["unit"].strip()
            kwargs["unit"] = cleaned_unit or None
        if "expected_value" in kwargs and isinstance(kwargs["expected_value"], str):
            cleaned_ev = kwargs["expected_value"].strip()
            kwargs["expected_value"] = cleaned_ev or None
        kwargs.setdefault("is_required", True)
        super().__init__(**kwargs)
