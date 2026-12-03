"""Pydantic schemas for Stage I-4 Material Compatible Assets and Material Documents."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator


def _clean_optional_text(value: str | None, *, max_length: int) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        return None
    if len(cleaned) > max_length:
        raise ValueError(f"Value must not exceed {max_length} characters.")
    return cleaned


def _clean_document_type(value: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("document_type must not be blank.")
    if len(cleaned) > 50:
        raise ValueError("document_type must not exceed 50 characters.")
    return cleaned


# =============================================================================
# Compatible Assets Schemas
# =============================================================================


class CompatibleAssetLinkRequest(BaseModel):
    """Request payload to link a single compatible Asset to a Material."""

    model_config = ConfigDict(extra="forbid")

    asset_id: UUID
    compatibility_note: str | None = None

    @field_validator("compatibility_note")
    @classmethod
    def validate_note(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)


class ReplaceCompatibleAssetsRequest(BaseModel):
    """Request payload to atomically replace the full set of compatible Assets for a Material."""

    model_config = ConfigDict(extra="forbid")

    items: list[CompatibleAssetLinkRequest] = Field(default_factory=list, max_length=250)

    @field_validator("items")
    @classmethod
    def validate_unique_asset_ids(
        cls,
        v: list[CompatibleAssetLinkRequest],
    ) -> list[CompatibleAssetLinkRequest]:
        seen: set[UUID] = set()
        for item in v:
            if item.asset_id in seen:
                raise ValueError(
                    f"Duplicate asset_id '{item.asset_id}' in compatible assets list."
                )
            seen.add(item.asset_id)
        return v


class MaterialCompatibleAssetOut(BaseModel):
    """Output representation of a Material-to-Asset compatibility link."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_id: UUID
    asset_id: UUID
    asset_code: str
    asset_name: str
    asset_level: str
    asset_status: str
    is_archived: bool
    manufacturer: str | None = None
    model: str | None = None
    compatibility_note: str | None = None
    created_by_user_id: UUID | None = None
    created_at: datetime


class MaterialCompatibleAssetListResponse(BaseModel):
    """List wrapper for a Material's compatible Assets."""

    items: list[MaterialCompatibleAssetOut]
    total: int


# =============================================================================
# Material Documents Schemas
# =============================================================================


class MaterialAttachExistingDocumentRequest(BaseModel):
    """Request payload to attach an existing org-scoped core.file_objects record to a Material."""

    model_config = ConfigDict(extra="forbid")

    file_object_id: UUID
    document_type: str = Field(default="DOCUMENT", max_length=50)
    caption: str | None = None
    sort_order: int = Field(default=0, ge=0)

    @field_validator("document_type")
    @classmethod
    def validate_doc_type(cls, v: str) -> str:
        return _clean_document_type(v)

    @field_validator("caption")
    @classmethod
    def validate_caption(cls, v: str | None) -> str | None:
        return _clean_optional_text(v, max_length=500)


class MaterialDocumentOut(BaseModel):
    """Output representation of a Material document linked to core.file_objects."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    material_id: UUID
    file_object_id: UUID
    file_name: str
    content_type: str
    file_size_bytes: int
    checksum_sha256: str
    document_type: str
    caption: str | None = None
    sort_order: int
    created_by_user_id: UUID | None = None
    uploaded_by_user_id: UUID | None = None
    uploaded_by_name: str | None = None
    created_at: datetime


class MaterialDocumentListResponse(BaseModel):
    """List wrapper for a Material's attached documents."""

    items: list[MaterialDocumentOut]
    total: int
