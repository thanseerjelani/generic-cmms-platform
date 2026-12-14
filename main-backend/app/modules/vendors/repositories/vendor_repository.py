"""Database repository for the Vendors module."""

from __future__ import annotations

import re
from typing import TYPE_CHECKING
from uuid import UUID

from sqlalchemy import func, or_, select

from app.modules.vendors.models import Vendor

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class VendorRepository:
    """Data access layer for organization-scoped vendors."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_vendors(
        self,
        organization_id: UUID,
        *,
        search: str | None = None,
        is_active: bool | None = None,
    ) -> list[Vendor]:
        """List vendors for an organization with optional search and active filter."""
        stmt = select(Vendor).where(Vendor.organization_id == organization_id)
        if is_active is not None:
            stmt = stmt.where(Vendor.is_active == is_active)
        if search:
            term = f"%{search.strip()}%"
            stmt = stmt.where(
                or_(
                    Vendor.name.ilike(term),
                    Vendor.vendor_code.ilike(term),
                    Vendor.contact_person.ilike(term),
                    Vendor.email.ilike(term),
                    Vendor.city.ilike(term),
                    Vendor.country.ilike(term),
                )
            )
        stmt = stmt.order_by(Vendor.created_at.desc(), Vendor.name.asc())
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_by_id(self, vendor_id: UUID, organization_id: UUID) -> Vendor | None:
        """Fetch a vendor by UUID scoped to an organization."""
        stmt = select(Vendor).where(
            Vendor.id == vendor_id,
            Vendor.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_code(self, vendor_code: str, organization_id: UUID) -> Vendor | None:
        """Fetch a vendor by code (case-insensitive) scoped to an organization."""
        stmt = select(Vendor).where(
            func.lower(Vendor.vendor_code) == vendor_code.strip().lower(),
            Vendor.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_email(self, email: str, organization_id: UUID) -> Vendor | None:
        """Fetch a vendor by email (case-insensitive) scoped to an organization."""
        stmt = select(Vendor).where(
            func.lower(Vendor.email) == email.strip().lower(),
            Vendor.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_phone(self, phone: str, organization_id: UUID) -> Vendor | None:
        """Fetch a vendor by phone (exact trimmed match) scoped to an organization."""
        stmt = select(Vendor).where(
            Vendor.phone == phone.strip(),
            Vendor.organization_id == organization_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_next_vendor_code(self, organization_id: UUID) -> str:
        """Generate the next sequential VND-XXXX code for an organization."""
        stmt = select(Vendor.vendor_code).where(Vendor.organization_id == organization_id)
        res = await self.session.execute(stmt)
        existing_codes = list(res.scalars().all())
        max_num = 0
        for code in existing_codes:
            match = re.match(r"^VND-(\d+)$", code.strip(), re.IGNORECASE)
            if match:
                max_num = max(max_num, int(match.group(1)))
        return f"VND-{max_num + 1:04d}"

    async def create(self, vendor: Vendor) -> Vendor:
        """Persist a new Vendor record."""
        self.session.add(vendor)
        await self.session.flush()
        await self.session.refresh(vendor)
        return vendor

    async def delete(self, vendor: Vendor) -> None:
        """Delete a Vendor record."""
        await self.session.delete(vendor)
        await self.session.flush()
