"""SQLAlchemy model for Parts Inventory Units of Measure (UOM)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Index,
    SmallInteger,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class UnitOfMeasure(Base):
    """Controlled reference catalogue of Units of Measure for Materials.

    Baseline UOMs are seeded in migration 0020. Records must never be hard-deleted
    once referenced by materials or inventory transactions.
    """

    __tablename__ = "units_of_measure"
    __table_args__ = (
        UniqueConstraint("code", name="uq_units_of_measure_code"),
        CheckConstraint("btrim(code) <> ''", name="code_not_empty"),
        CheckConstraint("code = upper(btrim(code))", name="code_upper_trimmed"),
        CheckConstraint("btrim(name) <> ''", name="name_not_empty"),
        CheckConstraint("name = btrim(name)", name="name_trimmed"),
        CheckConstraint(
            "decimal_precision >= 0 AND decimal_precision <= 4",
            name="decimal_precision_range",
        ),
        CheckConstraint("unit_type IN ('GENERAL', 'WEIGHT')", name="unit_type"),
        Index("uq_units_of_measure_code_upper", text("upper(btrim(code))"), unique=True),
        Index("ix_units_of_measure_is_active", "is_active"),
        {"schema": "inventory"},
    )

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
        server_default=text("gen_random_uuid()"),
    )
    code: Mapped[str] = mapped_column(String(20), nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    decimal_precision: Mapped[int] = mapped_column(
        SmallInteger,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=text("TRUE"),
    )
    unit_type: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        default="GENERAL",
        server_default=text("'GENERAL'"),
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

    def __init__(self, **kwargs: Any) -> None:
        if "code" in kwargs and isinstance(kwargs["code"], str):
            kwargs["code"] = kwargs["code"].strip().upper()
        if "name" in kwargs and isinstance(kwargs["name"], str):
            kwargs["name"] = kwargs["name"].strip()
        kwargs.setdefault("decimal_precision", 0)
        kwargs.setdefault("is_active", True)
        kwargs.setdefault("unit_type", "GENERAL")
        super().__init__(**kwargs)
