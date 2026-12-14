"""Business logic service for the Vendors module."""

from __future__ import annotations

import csv
import io
from typing import TYPE_CHECKING, Any
from uuid import UUID

from pydantic import ValidationError as PydanticValidationError

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.vendors.models import Vendor
from app.modules.vendors.repositories import VendorRepository
from app.modules.vendors.schemas import (
    VendorBulkCreateRequest,
    VendorBulkImportResponse,
    VendorBulkRowError,
    VendorCreateRequest,
    VendorOut,
    VendorUpdateRequest,
)

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession
    from app.modules.identity.models import User


_HEADER_ALIASES: dict[str, str] = {
    "vendor_name": "name",
    "vendor name": "name",
    "name": "name",
    "vendor_code": "vendor_code",
    "vendor code": "vendor_code",
    "code": "vendor_code",
    "contact_person": "contact_person",
    "contact person": "contact_person",
    "contact": "contact_person",
    "email": "email",
    "phone": "phone",
    "phone_number": "phone",
    "website": "website",
    "address": "address",
    "city": "city",
    "state": "state",
    "country": "country",
    "postal_code": "postal_code",
    "postal code": "postal_code",
    "zip": "postal_code",
    "zip_code": "postal_code",
}


class VendorService:
    """Domain service for vendor CRUD and bulk import workflows."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = VendorRepository(session)

    def _require_org_id(self, actor: User) -> UUID:
        if actor.organization_id is None:
            raise ValidationError("User is not associated with an organization.")
        return actor.organization_id

    async def list_vendors(
        self,
        actor: User,
        *,
        search: str | None = None,
        is_active: bool | None = None,
    ) -> list[VendorOut]:
        org_id = self._require_org_id(actor)
        vendors = await self.repo.list_vendors(org_id, search=search, is_active=is_active)
        return [VendorOut.model_validate(v) for v in vendors]

    async def get_vendor(self, actor: User, vendor_id: UUID) -> VendorOut:
        org_id = self._require_org_id(actor)
        vendor = await self.repo.get_by_id(vendor_id, org_id)
        if vendor is None:
            raise NotFoundError("Vendor not found.")
        return VendorOut.model_validate(vendor)

    async def _assert_unique_contact(
        self,
        org_id: UUID,
        *,
        email: str,
        phone: str,
        exclude_vendor_id: UUID | None = None,
    ) -> None:
        existing_email = await self.repo.get_by_email(email, org_id)
        if existing_email is not None and existing_email.id != exclude_vendor_id:
            raise ConflictError(
                f"Duplicate email: a vendor with email '{email}' already exists."
            )
        existing_phone = await self.repo.get_by_phone(phone, org_id)
        if existing_phone is not None and existing_phone.id != exclude_vendor_id:
            raise ConflictError(
                f"Duplicate phone: a vendor with phone '{phone}' already exists."
            )

    async def create_vendor(self, actor: User, payload: VendorCreateRequest) -> VendorOut:
        org_id = self._require_org_id(actor)
        code = (
            payload.vendor_code.upper()
            if payload.vendor_code
            else await self.repo.get_next_vendor_code(org_id)
        )
        existing = await self.repo.get_by_code(code, org_id)
        if existing is not None:
            raise ConflictError(f"Vendor with code '{code}' already exists.")

        email = str(payload.email).strip()
        phone = payload.phone.strip()
        await self._assert_unique_contact(org_id, email=email, phone=phone)

        vendor = Vendor(
            organization_id=org_id,
            vendor_code=code,
            name=payload.name,
            contact_person=payload.contact_person,
            email=email,
            phone=phone,
            website=payload.website,
            address=payload.address,
            city=payload.city,
            state=payload.state,
            country=payload.country or "",
            postal_code=payload.postal_code or "",
            is_active=True,
            created_by=actor.id,
        )
        created = await self.repo.create(vendor)
        return VendorOut.model_validate(created)

    async def update_vendor(
        self, actor: User, vendor_id: UUID, payload: VendorUpdateRequest
    ) -> VendorOut:
        org_id = self._require_org_id(actor)
        vendor = await self.repo.get_by_id(vendor_id, org_id)
        if vendor is None:
            raise NotFoundError("Vendor not found.")

        data = payload.model_dump(exclude_unset=True)
        if "vendor_code" in data and data["vendor_code"] is not None:
            new_code = str(data["vendor_code"]).upper()
            existing = await self.repo.get_by_code(new_code, org_id)
            if existing is not None and existing.id != vendor.id:
                raise ConflictError(f"Vendor with code '{new_code}' already exists.")
            data["vendor_code"] = new_code

        if "email" in data and data["email"] is not None:
            data["email"] = str(data["email"]).strip()
        if "phone" in data and data["phone"] is not None:
            data["phone"] = str(data["phone"]).strip()
        if "country" in data:
            data["country"] = data["country"] or ""
        if "postal_code" in data:
            data["postal_code"] = data["postal_code"] or ""

        next_email = data.get("email", vendor.email)
        next_phone = data.get("phone", vendor.phone)
        await self._assert_unique_contact(
            org_id,
            email=str(next_email),
            phone=str(next_phone),
            exclude_vendor_id=vendor.id,
        )

        for field, value in data.items():
            setattr(vendor, field, value)

        await self.session.flush()
        await self.session.refresh(vendor)
        return VendorOut.model_validate(vendor)

    async def delete_vendor(self, actor: User, vendor_id: UUID) -> None:
        org_id = self._require_org_id(actor)
        vendor = await self.repo.get_by_id(vendor_id, org_id)
        if vendor is None:
            raise NotFoundError("Vendor not found.")
        await self.repo.delete(vendor)

    async def bulk_create_vendors(
        self, actor: User, payload: VendorBulkCreateRequest
    ) -> VendorBulkImportResponse:
        created: list[VendorOut] = []
        errors: list[VendorBulkRowError] = []
        seen_emails: set[str] = set()
        seen_phones: set[str] = set()

        for idx, row_payload in enumerate(payload.vendors, start=1):
            email_key = str(row_payload.email).strip().lower()
            phone_key = row_payload.phone.strip()
            if email_key in seen_emails:
                errors.append(
                    VendorBulkRowError(
                        row=idx,
                        name=row_payload.name,
                        error=f"Duplicate email in upload: '{row_payload.email}'.",
                    )
                )
                continue
            if phone_key in seen_phones:
                errors.append(
                    VendorBulkRowError(
                        row=idx,
                        name=row_payload.name,
                        error=f"Duplicate phone in upload: '{row_payload.phone}'.",
                    )
                )
                continue

            try:
                async with self.session.begin_nested():
                    created_vendor = await self.create_vendor(actor, row_payload)
                created.append(created_vendor)
                seen_emails.add(email_key)
                seen_phones.add(phone_key)
            except Exception as exc:
                errors.append(
                    VendorBulkRowError(
                        row=idx,
                        name=row_payload.name,
                        error=getattr(exc, "message", None) or str(exc),
                    )
                )

        return VendorBulkImportResponse(
            created_count=len(created),
            failed_count=len(errors),
            errors=errors,
            created_vendors=created,
        )

    async def bulk_upload_file(
        self, actor: User, raw_bytes: bytes, filename: str
    ) -> VendorBulkImportResponse:
        rows = self._parse_upload_rows(raw_bytes, filename)
        if not rows:
            raise ValidationError("Uploaded file contains no vendor rows.")

        created: list[VendorOut] = []
        errors: list[VendorBulkRowError] = []
        seen_emails: set[str] = set()
        seen_phones: set[str] = set()

        for row_num, raw_row in rows:
            normalized = self._normalize_row(raw_row)
            try:
                parsed = VendorCreateRequest.model_validate(normalized)
            except PydanticValidationError as exc:
                msg = "; ".join(
                    f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}"
                    for err in exc.errors()
                )
                errors.append(
                    VendorBulkRowError(
                        row=row_num,
                        name=str(normalized.get("name") or "") or None,
                        error=msg,
                    )
                )
                continue

            email_key = str(parsed.email).strip().lower()
            phone_key = parsed.phone.strip()
            if email_key in seen_emails:
                errors.append(
                    VendorBulkRowError(
                        row=row_num,
                        name=parsed.name,
                        error=f"Duplicate email in upload: '{parsed.email}'.",
                    )
                )
                continue
            if phone_key in seen_phones:
                errors.append(
                    VendorBulkRowError(
                        row=row_num,
                        name=parsed.name,
                        error=f"Duplicate phone in upload: '{parsed.phone}'.",
                    )
                )
                continue

            try:
                async with self.session.begin_nested():
                    created_vendor = await self.create_vendor(actor, parsed)
                created.append(created_vendor)
                seen_emails.add(email_key)
                seen_phones.add(phone_key)
            except Exception as exc:
                errors.append(
                    VendorBulkRowError(
                        row=row_num,
                        name=parsed.name,
                        error=getattr(exc, "message", None) or str(exc),
                    )
                )

        return VendorBulkImportResponse(
            created_count=len(created),
            failed_count=len(errors),
            errors=errors,
            created_vendors=created,
        )

    def _parse_upload_rows(
        self, raw_bytes: bytes, filename: str
    ) -> list[tuple[int, dict[str, Any]]]:
        lower = filename.lower()
        if lower.endswith(".xlsx") or lower.endswith(".xls"):
            try:
                import openpyxl
            except ImportError as exc:
                raise ValidationError(
                    "Excel upload requires openpyxl on the server. Please upload a CSV file."
                ) from exc

            wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
            ws = wb.active
            if ws is None:
                return []
            all_rows = list(ws.iter_rows(values_only=True))
            if len(all_rows) < 2:
                return []
            headers = [str(h).strip() if h is not None else "" for h in all_rows[0]]
            parsed_rows: list[tuple[int, dict[str, Any]]] = []
            for idx, values in enumerate(all_rows[1:], start=2):
                if not any(v is not None and str(v).strip() != "" for v in values):
                    continue
                row_dict = {
                    headers[i]: ("" if i >= len(values) or values[i] is None else str(values[i]))
                    for i in range(len(headers))
                    if headers[i]
                }
                parsed_rows.append((idx, row_dict))
            return parsed_rows

        try:
            text_content = raw_bytes.decode("utf-8-sig")
        except UnicodeDecodeError:
            text_content = raw_bytes.decode("latin-1")

        reader = csv.DictReader(io.StringIO(text_content))
        if not reader.fieldnames:
            return []
        csv_rows: list[tuple[int, dict[str, Any]]] = []
        for idx, row in enumerate(reader, start=2):
            if not any(v is not None and str(v).strip() != "" for v in row.values()):
                continue
            csv_rows.append((idx, {k: (v or "") for k, v in row.items() if k}))
        return csv_rows

    def _normalize_row(self, raw_row: dict[str, Any]) -> dict[str, Any]:
        normalized: dict[str, Any] = {}
        for key, value in raw_row.items():
            canonical = _HEADER_ALIASES.get(key.strip().lower())
            if canonical:
                normalized[canonical] = str(value).strip() if value is not None else ""
        if normalized.get("website") == "":
            normalized["website"] = None
        if normalized.get("vendor_code") == "":
            normalized["vendor_code"] = None
        if normalized.get("country") == "":
            normalized["country"] = None
        if normalized.get("postal_code") == "":
            normalized["postal_code"] = None
        return normalized

    @staticmethod
    def build_import_template_csv() -> bytes:
        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow(
            [
                "vendor_name",
                "contact_person",
                "email",
                "phone",
                "website",
                "address",
                "city",
                "state",
                "country",
                "postal_code",
            ]
        )
        writer.writerow(
            [
                "ElectroSupply Co.",
                "John Smith",
                "contact@vendor.com",
                "+1-555-0123",
                "https://www.vendor.com",
                "123 Industrial Blvd",
                "Tech City",
                "CA",
                "USA",
                "90210",
            ]
        )
        return output.getvalue().encode("utf-8")
