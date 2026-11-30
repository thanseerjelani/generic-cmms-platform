"""Comprehensive backend tests for Stage AM-4D.1: Asset Export and Bulk Upload.

Covers:
- Export: CSV (with BOM and formula defense), XLSX (typed cells), scopes (Selected, All Matching, Current Page),
  filter parity, location scoping, and 5,000-row limit.
- Import: Template generation, CSV/XLSX parsing, size & row limits, formula-cell rejection,
  field validation (enums, dates, metrics, capacity unit), batched entity resolution (Category, Location,
  Department, Parent), duplicate warnings (serial and name), intra-file parent rejection, and dry-run purity.
- Token & Commit: HMAC-SHA256 signature verification, tamper rejection, expiry rejection,
  wrong-user/wrong-org rejection, atomic transaction commit, sequential asset code generation,
  idempotent replay protection, and rollback on failure.
"""

from __future__ import annotations

import asyncio
import base64
import csv
import io
import json
import re
import time
import zlib
from datetime import date, datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from uuid import UUID, uuid4

import openpyxl
import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.assets.enums import AssetLevel, AssetStatus, CriticalityRating
from app.modules.assets.models.asset import Asset
from app.modules.assets.models.asset_category import AssetCategory
from app.modules.assets.schemas.export_import import (
    AssetExportFormat,
    AssetExportRequest,
    AssetExportScope,
)
from app.modules.assets.services import asset_export_service as export_module
from app.modules.assets.services import asset_import_service as import_module
from app.modules.assets.services.asset_export_service import AssetExportService, sanitize_csv_cell
from app.modules.assets.services.asset_import_service import TEMPLATE_COLUMNS, AssetImportService
from app.modules.identity.models import AuditLog, Department, User
from app.modules.locations.models.location import Location


async def _create_test_env(
    org_name: str = "AM4D Test Org",
    role_code: str = "MANAGER",
) -> tuple[UUID, User, str, AsyncSession]:
    """Helper to provision test organization, admin user, token, and active session."""
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    session = session_factory()

    org_id = uuid4()
    await session.execute(
        text(
            "INSERT INTO core.organizations (id, name, industry, country_code) "
            "VALUES (:id, :name, 'Manufacturing', 'IN');"
        ),
        {"id": org_id, "name": org_name},
    )

    user_id = uuid4()
    email = f"user_{uuid4().hex[:8]}@test.com"
    await session.execute(
        text(
            """
            INSERT INTO core.users (
                id, organization_id, email, normalized_email, full_name, status,
                created_at, updated_at
            ) VALUES (
                :id, :org_id, :email, :email, 'AM4D Test User', 'ACTIVE',
                now(), now()
            );
            """
        ),
        {"id": user_id, "org_id": org_id, "email": email},
    )

    res_role = await session.execute(
        text("SELECT id FROM core.roles WHERE code = :code"),
        {"code": role_code},
    )
    role_id = res_role.scalar_one()
    await session.execute(
        text(
            """
            INSERT INTO core.user_roles (user_id, role_id)
            VALUES (:user_id, :role_id);
            """
        ),
        {"user_id": user_id, "role_id": role_id},
    )
    await session.commit()

    res_user = await session.execute(select(User).where(User.id == user_id))
    user = res_user.scalar_one()
    token = encode_access_token(user.id, settings)
    return org_id, user, token, session


class TestAssetExportUnit:
    """Unit tests for CSV/XLSX export generators, sanitizers, and limits."""

    def test_sanitize_csv_cell_formula_injection_defense(self) -> None:
        """String values with formula characters must be prepended with a single quote."""
        assert sanitize_csv_cell("=cmd|'/C calc'!A0") == "'=cmd|'/C calc'!A0"
        assert sanitize_csv_cell("+12345") == "'+12345"
        assert sanitize_csv_cell("-calc") == "'-calc"
        assert sanitize_csv_cell("@SUM(1,2)") == "'@SUM(1,2)"
        assert sanitize_csv_cell("\tTabbed") == "'\tTabbed"
        assert sanitize_csv_cell("\rReturn") == "'\rReturn"

    def test_sanitize_csv_cell_preserves_legitimate_numeric_and_date_types(self) -> None:
        """Legitimate negative numbers, decimals, and dates must NOT be corrupted."""
        assert sanitize_csv_cell(-42) == -42
        assert sanitize_csv_cell(-3.1415) == -3.1415
        assert sanitize_csv_cell(Decimal("-100.50")) == Decimal("-100.50")
        assert sanitize_csv_cell(date(2026, 11, 30)) == "2026-11-30"
        assert sanitize_csv_cell(True) == "YES"
        assert sanitize_csv_cell(False) == "NO"
        assert sanitize_csv_cell(None) == ""
        assert sanitize_csv_cell("Normal Text") == "Normal Text"

    @pytest.mark.anyio
    async def test_generate_template_csv_and_xlsx(self) -> None:
        """Template generator produces valid blank and sample files."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        # 1. Blank CSV
        csv_bytes, media_type, _filename = service.generate_template(
            format_type="csv", sample=False
        )
        assert media_type == "text/csv; charset=utf-8"
        assert csv_bytes.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM
        text_csv = csv_bytes.decode("utf-8-sig")
        lines = [line.strip() for line in text_csv.splitlines() if line.strip()]
        assert len(lines) == 1
        assert "Asset Name" in lines[0]
        assert "Location Code" in lines[0]

        # 2. Sample CSV
        sample_csv_bytes, _, _ = service.generate_template(format_type="csv", sample=True)
        sample_text = sample_csv_bytes.decode("utf-8-sig")
        sample_lines = [line.strip() for line in sample_text.splitlines() if line.strip()]
        assert len(sample_lines) == 2
        assert "Primary Air Compressor #1" in sample_lines[1]

        # 3. Blank XLSX
        xlsx_bytes, xlsx_media, _ = service.generate_template(format_type="xlsx", sample=False)
        assert "spreadsheetml" in xlsx_media
        wb = openpyxl.load_workbook(io.BytesIO(xlsx_bytes))
        ws = wb.active
        assert ws.max_row == 1
        assert ws.cell(1, 1).value == "Asset Name"

        # 4. Sample XLSX
        sample_xlsx_bytes, _, _ = service.generate_template(format_type="xlsx", sample=True)
        wb_sample = openpyxl.load_workbook(io.BytesIO(sample_xlsx_bytes))
        ws_sample = wb_sample.active
        assert ws_sample.max_row == 2
        assert ws_sample.cell(2, 1).value == "Primary Air Compressor #1"


class AsyncMockSession:
    """Minimal mock session for pure in-memory unit tests."""

    async def execute(self, *args: object, **kwargs: object) -> object:
        return None

    async def scalar(self, *args: object, **kwargs: object) -> object:
        return None


class TestAssetImportUnit:
    """Unit tests for upload file parsing, security defenses, and token cryptography."""

    def test_parse_csv_duplicate_header_rejected(self) -> None:
        """File with duplicate headers must be rejected."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        csv_content = b"Asset Name,Status,Asset Name\r\nPump 1,Active,Pump 1\r\n"
        with pytest.raises(Exception) as exc:
            service.parse_upload_file(csv_content, "test.csv")
        assert "duplicate column header" in str(exc.value).lower()

    def test_parse_csv_missing_required_asset_name_header(self) -> None:
        """File missing 'Asset Name' header must be rejected."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        csv_content = b"Status,Location Code,Description\r\nActive,LOC-01,Test\r\n"
        with pytest.raises(Exception) as exc:
            service.parse_upload_file(csv_content, "test.csv")
        assert "asset name" in str(exc.value).lower()

    def test_parse_csv_file_size_exceeded(self) -> None:
        """Files exceeding 5 MB must be rejected."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        large_payload = b"Asset Name\r\n" + b"A" * (5 * 1024 * 1024 + 10)
        with pytest.raises(Exception) as exc:
            service.parse_upload_file(large_payload, "large.csv")
        assert "5 mb" in str(exc.value).lower()

    def test_parse_xlsx_formula_cell_rejected(self) -> None:
        """XLSX containing formula cell must be strictly rejected."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(["Asset Name", "Planned Production Time (hours)"])
        ws.append(["Malicious Asset", "=SUM(A1:A10)"])
        out = io.BytesIO()
        wb.save(out)

        with pytest.raises(Exception) as exc:
            service.parse_upload_file(out.getvalue(), "formula.xlsx")
        assert "formula cell" in str(exc.value).lower()

    def test_token_signing_tamper_and_expiry(self) -> None:
        """Signed HMAC token must reject tampering and expiry."""
        session = AsyncMockSession()
        service = AssetImportService(session)  # type: ignore[arg-type]

        user_id = uuid4()
        org_id = uuid4()
        now_ts = int(time.time())
        clean_rows = [{"name": "Pump A", "status": "ACTIVE"}]

        # 1. Generate valid token
        token = service._generate_validation_token(
            user_id=user_id,
            organization_id=org_id,
            file_checksum="fakehash123",
            source_format="csv",
            total_rows=1,
            clean_rows=clean_rows,
            issued_at=now_ts,
        )
        assert "." in token

        # 2. Verify valid token
        payload, unpacked = service.verify_validation_token(token, user_id, org_id)
        assert payload["sub"] == str(user_id)
        assert payload["org_id"] == str(org_id)
        assert len(unpacked) == 1
        assert unpacked[0]["name"] == "Pump A"

        # 3. Tampered signature
        tampered_token = token[:-4] + "AAAA"
        with pytest.raises(Exception) as exc:
            service.verify_validation_token(tampered_token, user_id, org_id)
        assert "signature" in str(exc.value).lower()

        # 4. Wrong user binding
        other_user = uuid4()
        with pytest.raises(Exception) as exc:
            service.verify_validation_token(token, other_user, org_id)
        assert "different user" in str(exc.value).lower()

        # 5. Wrong organization binding
        other_org = uuid4()
        with pytest.raises(Exception) as exc:
            service.verify_validation_token(token, user_id, other_org)
        assert "different organization" in str(exc.value).lower()

        # 6. Expired token (issued 20 minutes ago)
        expired_token = service._generate_validation_token(
            user_id=user_id,
            organization_id=org_id,
            file_checksum="fakehash123",
            source_format="csv",
            total_rows=1,
            clean_rows=clean_rows,
            issued_at=now_ts - 1200,
        )
        with pytest.raises(Exception) as exc:
            service.verify_validation_token(expired_token, user_id, org_id)
        assert "expired" in str(exc.value).lower()


@pytest.mark.anyio
async def test_api_export_template_csv_and_xlsx(real_db_client: AsyncClient) -> None:
    """GET /api/v1/assets/export/template downloads blank and sample templates."""
    _org_id, _, token, session = await _create_test_env("Export Template Org")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Blank CSV template
    r1 = await real_db_client.get("/api/v1/assets/export/template?format=csv", headers=headers)
    assert r1.status_code == 200
    assert "text/csv" in r1.headers["content-type"]
    assert "filename=" in r1.headers["content-disposition"]
    assert r1.content.startswith(b"\xef\xbb\xbf")  # UTF-8 BOM

    # 2. Sample XLSX template
    r2 = await real_db_client.get(
        "/api/v1/assets/export/template?format=xlsx&sample=true", headers=headers
    )
    assert r2.status_code == 200
    assert "spreadsheetml" in r2.headers["content-type"]
    assert len(r2.content) > 100
    await session.close()


@pytest.mark.anyio
async def test_api_export_restricted_location_scope(real_db_client: AsyncClient) -> None:
    """Restricted location scope limits export records to user's permitted locations."""
    org_id, user, token, session = await _create_test_env("Export Scope Org", role_code="MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    # Create 2 locations: Site 1 and Site 2
    site1 = Location(
        location_code=f"SITE1-{uuid4().hex[:4].upper()}",
        name="Permitted Site 1",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    site2 = Location(
        location_code=f"SITE2-{uuid4().hex[:4].upper()}",
        name="Forbidden Site 2",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    session.add_all([site1, site2])
    await session.flush()

    # Restrict user to Site 1
    await session.execute(
        text(
            "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) "
            "VALUES (:uid, :lid, now())"
        ),
        {"uid": user.id, "lid": site1.id},
    )

    # Asset 1 in Site 1, Asset 2 in Site 2
    a1 = Asset(
        organization_id=org_id,
        asset_code=f"ASSET-0001{uuid4().hex[:4]}",
        name="Site 1 In-Scope Asset",
        location_id=site1.id,
        status=AssetStatus.ACTIVE.value,
    )
    a2 = Asset(
        organization_id=org_id,
        asset_code=f"ASSET-0002{uuid4().hex[:4]}",
        name="Site 2 Out-Of-Scope Asset",
        location_id=site2.id,
        status=AssetStatus.ACTIVE.value,
    )
    session.add_all([a1, a2])
    await session.commit()

    # 1. All Matching Scope should only return Asset 1
    r_all = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "all_matching"},
        headers=headers,
    )
    assert r_all.status_code == 200
    csv_all = r_all.content.decode("utf-8-sig")
    assert "Site 1 In-Scope Asset" in csv_all
    assert "Site 2 Out-Of-Scope Asset" not in csv_all

    # 2. Current Page Scope should only return Asset 1
    r_page = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "current_page", "page": 1, "page_size": 10},
        headers=headers,
    )
    assert r_page.status_code == 200
    csv_page = r_page.content.decode("utf-8-sig")
    assert "Site 1 In-Scope Asset" in csv_page
    assert "Site 2 Out-Of-Scope Asset" not in csv_page

    await session.close()


@pytest.mark.anyio
async def test_api_import_restricted_location_scope_rejection(
    real_db_client: AsyncClient,
) -> None:
    """Import validation rejects locations outside the user's permitted location scope."""
    _org_id, user, token, session = await _create_test_env(
        "Import Loc Scope Org", role_code="MANAGER"
    )
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    # Create Site 1 (permitted) and Site 2 (forbidden)
    loc_site1_code = f"SITE1-{uuid4().hex[:4].upper()}"
    loc_site2_code = f"SITE2-{uuid4().hex[:4].upper()}"
    site1 = Location(
        location_code=loc_site1_code,
        name="Site 1 Permitted",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    site2 = Location(
        location_code=loc_site2_code,
        name="Site 2 Forbidden",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    session.add_all([site1, site2])
    await session.flush()

    # Restrict user to Site 1
    await session.execute(
        text(
            "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) "
            "VALUES (:uid, :lid, now())"
        ),
        {"uid": user.id, "lid": site1.id},
    )
    await session.commit()

    # Upload file attempting to assign asset to Site 2
    csv_lines = [
        "Asset Name,Status,Location Code",
        f"Unauthorized Asset,Active,{loc_site2_code}",
    ]
    files = {"file": ("out_of_scope.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_data = val_resp.json()

    assert val_data["can_commit"] is False
    assert val_data["error_rows"] == 1
    assert val_data["rows"][0]["errors"][0]["code"] == "LOCATION_OUT_OF_SCOPE"
    assert "outside your permitted" in val_data["rows"][0]["errors"][0]["message"]

    await session.close()


@pytest.mark.anyio
async def test_api_import_commit_location_scope_changed_rejection(
    real_db_client: AsyncClient,
) -> None:
    """Commit must reject token if user's location scope changed after validation."""
    _org_id, user, token, session = await _create_test_env("Scope Changed Org", role_code="MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    site1_code = f"S1-{uuid4().hex[:4].upper()}"
    site2_code = f"S2-{uuid4().hex[:4].upper()}"
    site1 = Location(
        location_code=site1_code, name="Site 1", location_type_id=loc_type_id, status="ACTIVE"
    )
    site2 = Location(
        location_code=site2_code, name="Site 2", location_type_id=loc_type_id, status="ACTIVE"
    )
    session.add_all([site1, site2])
    await session.flush()

    # User initially scoped to Site 1
    await session.execute(
        text(
            "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) VALUES (:uid, :lid, now())"
        ),
        {"uid": user.id, "lid": site1.id},
    )
    await session.commit()

    # Validate file referencing Site 1
    csv_lines = ["Asset Name,Status,Location Code", f"Pump S1,Active,{site1_code}"]
    files = {"file": ("pump_s1.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_token = val_resp.json()["validation_token"]

    # Revoke user's Site 1 access and switch to Site 2
    await session.execute(
        text("UPDATE core.user_location_scopes SET location_id = :s2 WHERE user_id = :uid"),
        {"s2": site2.id, "uid": user.id},
    )
    await session.commit()

    # Commit attempt must fail because Site 1 is no longer in scope
    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    assert commit_resp.status_code == 422
    assert "LOCATION_OUT_OF_SCOPE" in commit_resp.text

    await session.close()


@pytest.mark.anyio
async def test_api_import_commit_user_permission_revoked(
    real_db_client: AsyncClient,
) -> None:
    """Commit must return 403 Forbidden if user's assets.create permission was revoked."""
    _org_id, user, token, session = await _create_test_env("Perm Revoked Org", role_code="MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    csv_lines = ["Asset Name,Status", "Perm Test Asset,Active"]
    files = {"file": ("perm.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_token = val_resp.json()["validation_token"]

    # Demote user from MANAGER to TECHNICIAN (TECHNICIAN only has assets.read, not assets.create)
    res_tech = await session.execute(text("SELECT id FROM core.roles WHERE code = 'TECHNICIAN'"))
    tech_role_id = res_tech.scalar_one()
    await session.execute(
        text("UPDATE core.user_roles SET role_id = :new_role WHERE user_id = :uid"),
        {"new_role": tech_role_id, "uid": user.id},
    )
    await session.commit()

    # Commit must be rejected by permission check (403 Forbidden)
    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    assert commit_resp.status_code == 403

    await session.close()


@pytest.mark.anyio
async def test_api_import_ambiguous_department_name_rejection(
    real_db_client: AsyncClient,
) -> None:
    """Department name fallback is rejected when ambiguous (multiple departments share the same name)."""
    org_id, _, token, session = await _create_test_env("Ambiguous Dept Org")
    headers = {"Authorization": f"Bearer {token}"}

    # Two departments with same name "Quality Lab" but distinct codes
    dept1 = Department(
        organization_id=org_id,
        department_code=f"QL-01-{uuid4().hex[:4].upper()}",
        name="Quality Lab",
    )
    dept2 = Department(
        organization_id=org_id,
        department_code=f"QL-02-{uuid4().hex[:4].upper()}",
        name="quality lab",
    )
    session.add_all([dept1, dept2])
    await session.commit()

    # 1. Specifying ambiguous name "Quality Lab" must fail with AMBIGUOUS_DEPARTMENT
    csv_ambig = [
        "Asset Name,Status,Department Code",
        "Spectrometer 01,Active,Quality Lab",
    ]
    files_ambig = {"file": ("ambig.csv", "\r\n".join(csv_ambig).encode("utf-8"), "text/csv")}
    r_ambig = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files_ambig, headers=headers
    )
    assert r_ambig.status_code == 200
    data_ambig = r_ambig.json()
    assert data_ambig["can_commit"] is False
    assert data_ambig["rows"][0]["errors"][0]["code"] == "AMBIGUOUS_DEPARTMENT"

    # 2. Specifying exact Department Code "QL-01-..." must succeed
    csv_exact = [
        "Asset Name,Status,Department Code",
        f"Spectrometer 01,Active,{dept1.department_code}",
    ]
    files_exact = {"file": ("exact.csv", "\r\n".join(csv_exact).encode("utf-8"), "text/csv")}
    r_exact = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files_exact, headers=headers
    )
    assert r_exact.status_code == 200
    data_exact = r_exact.json()
    assert data_exact["can_commit"] is True

    await session.close()


@pytest.mark.anyio
async def test_api_import_expired_token_committed_vs_never_committed(
    real_db_client: AsyncClient,
) -> None:
    """Expired never-committed token is rejected, but expired previously-committed token recovers result."""
    org_id, user, token, session = await _create_test_env("Expired Token Org")
    headers = {"Authorization": f"Bearer {token}"}

    import_service = AssetImportService(session)

    # 1. Expired never-committed token
    clean_rows = [{"name": "Ghost Pump", "status": "ACTIVE"}]
    expired_token = import_service._generate_validation_token(
        user_id=user.id,
        organization_id=org_id,
        file_checksum="checksum_abc",
        source_format="csv",
        total_rows=1,
        clean_rows=clean_rows,
        issued_at=int(time.time()) - 1000,  # issued 1000s ago, expired
    )

    r_never = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": expired_token},
        headers=headers,
    )
    assert r_never.status_code == 422
    assert "TOKEN_EXPIRED" in r_never.text

    # 2. Commit a fresh valid token first
    fresh_token = import_service._generate_validation_token(
        user_id=user.id,
        organization_id=org_id,
        file_checksum="checksum_fresh",
        source_format="csv",
        total_rows=1,
        clean_rows=clean_rows,
        issued_at=int(time.time()),
    )
    r_fresh = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": fresh_token},
        headers=headers,
    )
    assert r_fresh.status_code == 200
    original_result = r_fresh.json()
    assert original_result["imported_count"] == 1
    assert original_result["already_committed"] is False

    # Simulate token expiration by mocking time.time() forward 20 minutes
    with patch("time.time", return_value=time.time() + 1200):
        r_expired_retry = await real_db_client.post(
            "/api/v1/assets/import/commit",
            json={"validation_token": fresh_token},
            headers=headers,
        )
        assert r_expired_retry.status_code == 200
        retry_data = r_expired_retry.json()
        assert retry_data["already_committed"] is True
        assert retry_data["asset_codes"] == original_result["asset_codes"]

    await session.close()


@pytest.mark.anyio
async def test_api_export_import_roundtrip(real_db_client: AsyncClient) -> None:
    """Exported asset records can be cleanly re-imported as an import template."""
    org_id, _, token, session = await _create_test_env("Roundtrip Org")
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    cat = AssetCategory(organization_id=org_id, name="Conveyors", description="Belt systems")
    loc = Location(
        location_code=f"CONV-BAY-{uuid4().hex[:4].upper()}",
        name="Conveyor Bay",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    dept = Department(
        organization_id=org_id,
        department_code=f"DEPT-LOG-{uuid4().hex[:4].upper()}",
        name="Logistics Dept",
    )
    session.add_all([cat, loc, dept])
    await session.flush()

    # Asset with complete specification fields
    source_asset = Asset(
        organization_id=org_id,
        asset_code="ASSET-000888",
        name="High Speed Sorter Conveyor",
        status=AssetStatus.ACTIVE.value,
        asset_level=AssetLevel.EQUIPMENT.value,
        criticality_rating=CriticalityRating.HIGH.value,
        category_id=cat.id,
        location_id=loc.id,
        department_id=dept.id,
        manufacturer="Dematic",
        model="Crossbelt 2000",
        serial_number="DMT-554433",
        year_of_manufacture=2021,
        installation_date=date(2021, 3, 15),
        commissioning_date=date(2021, 4, 1),
        last_maintenance_date=date(2024, 1, 10),
        next_maintenance_date=date(2024, 7, 10),
        maintenance_type="Preventive",
        planned_production_time_hours=Decimal("180.00"),
        ideal_cycle_time_minutes=Decimal("0.80"),
        design_capacity=Decimal("3000.00"),
        capacity_unit="Items/Hour",
        description="Main parcel sorting loop",
        technical_specifications="2.5 m/s, 400V 50Hz, 15 kW drive",
    )
    session.add(source_asset)
    await session.commit()

    # 1. Export to CSV
    r_exp = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "all_matching"},
        headers=headers,
    )
    assert r_exp.status_code == 200
    csv_raw = r_exp.content.decode("utf-8-sig")

    # 2. Convert export CSV to import CSV by stripping system-generated columns
    f = io.StringIO(csv_raw)
    reader = csv.DictReader(f)
    exported_rows = list(reader)
    assert len(exported_rows) == 1
    exp_row = exported_rows[0]

    # Remove system-managed audit columns and rename name to avoid conflict
    import_headers = [col[1] for col in TEMPLATE_COLUMNS]
    exp_row["Asset Name"] = "Roundtrip Cloned Conveyor"
    # Ensure Department Code has the code (Export has 'Department Name')
    if "Department Name" in exp_row and "Department Code" not in exp_row:
        exp_row["Department Code"] = exp_row["Department Name"]

    out_csv = io.StringIO()
    writer = csv.DictWriter(
        out_csv, fieldnames=import_headers, extrasaction="ignore", lineterminator="\r\n"
    )
    writer.writeheader()
    writer.writerow(exp_row)
    reimport_bytes = out_csv.getvalue().encode("utf-8")

    # 3. Dry-run validate the re-import
    files = {"file": ("roundtrip.csv", reimport_bytes, "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_data = val_resp.json()
    assert val_data["can_commit"] is True
    assert val_data["valid_rows"] == 1
    assert val_data["error_rows"] == 0
    token = val_data["validation_token"]

    # 4. Commit the re-imported asset
    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit", json={"validation_token": token}, headers=headers
    )
    assert commit_resp.status_code == 200
    new_codes = commit_resp.json()["asset_codes"]
    assert len(new_codes) == 1

    # 5. Verify database values match source asset exactly
    res_clone = await session.execute(select(Asset).where(Asset.asset_code == new_codes[0]))
    clone = res_clone.scalar_one()

    assert clone.name == "Roundtrip Cloned Conveyor"
    assert clone.status == AssetStatus.ACTIVE.value
    assert clone.asset_level == AssetLevel.EQUIPMENT.value
    assert clone.criticality_rating == CriticalityRating.HIGH.value
    assert clone.category_id == cat.id
    assert clone.location_id == loc.id
    assert clone.department_id == dept.id
    assert clone.manufacturer == "Dematic"
    assert clone.model == "Crossbelt 2000"
    assert clone.serial_number == "DMT-554433"
    assert clone.year_of_manufacture == 2021
    assert clone.installation_date == date(2021, 3, 15)
    assert clone.commissioning_date == date(2021, 4, 1)
    assert clone.last_maintenance_date == date(2024, 1, 10)
    assert clone.next_maintenance_date == date(2024, 7, 10)
    assert clone.maintenance_type == "Preventive"
    assert clone.planned_production_time_hours == Decimal("180.00")
    assert clone.ideal_cycle_time_minutes == Decimal("0.80")
    assert clone.design_capacity == Decimal("3000.00")
    assert clone.capacity_unit == "Items/Hour"
    assert clone.description == "Main parcel sorting loop"
    assert clone.technical_specifications == "2.5 m/s, 400V 50Hz, 15 kW drive"

    await session.close()


@pytest.mark.anyio
async def test_api_export_all_matching_and_selected(real_db_client: AsyncClient) -> None:
    """POST /api/v1/assets/export supports all_matching and selected scopes with correct mapping."""
    org_id, _user, token, session = await _create_test_env("Export Scopes Org")
    headers = {"Authorization": f"Bearer {token}"}

    # Create category & assets
    cat = AssetCategory(
        organization_id=org_id,
        name="Turbine Fleet",
        description="Steam turbines",
    )
    session.add(cat)
    await session.flush()

    a1 = Asset(
        organization_id=org_id,
        asset_code="ASSET-000001",
        name="Steam Turbine 01",
        category_id=cat.id,
        asset_level=AssetLevel.EQUIPMENT.value,
        status=AssetStatus.ACTIVE.value,
        criticality_rating=CriticalityRating.HIGH.value,
        manufacturer="Siemens",
        model="SST-400",
        serial_number="SN-998811",
        year_of_manufacture=2020,
        installation_date=date(2020, 5, 10),
    )
    a2 = Asset(
        organization_id=org_id,
        asset_code="ASSET-000002",
        name="Auxiliary Pump 02",
        category_id=cat.id,
        asset_level=AssetLevel.COMPONENT.value,
        status=AssetStatus.UNDER_MAINTENANCE.value,
        criticality_rating=CriticalityRating.MEDIUM.value,
        manufacturer="Flowserve",
        model="HPX",
    )
    session.add_all([a1, a2])
    await session.commit()

    # 1. Export All Matching (CSV)
    req_csv = {
        "format": "csv",
        "scope": "all_matching",
        "search": "Turbine",
    }
    r_csv = await real_db_client.post("/api/v1/assets/export", json=req_csv, headers=headers)
    assert r_csv.status_code == 200
    csv_text = r_csv.content.decode("utf-8-sig")
    lines = [line.strip() for line in csv_text.splitlines() if line.strip()]
    assert len(lines) == 2  # Header + 1 matching turbine
    assert "Steam Turbine 01" in lines[1]
    assert "ASSET-000001" in lines[1]
    assert "Siemens" in lines[1]

    # 2. Export Selected (XLSX)
    req_xlsx = {
        "format": "xlsx",
        "scope": "selected",
        "asset_ids": [str(a2.id)],
    }
    r_xlsx = await real_db_client.post("/api/v1/assets/export", json=req_xlsx, headers=headers)
    assert r_xlsx.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(r_xlsx.content))
    ws = wb.active
    assert ws.max_row == 2
    assert ws.cell(2, 1).value == "ASSET-000002"
    assert ws.cell(2, 2).value == "Auxiliary Pump 02"

    # 3. Selected asset out-of-scope or foreign ID rejected
    foreign_id = str(uuid4())
    req_foreign = {
        "format": "csv",
        "scope": "selected",
        "asset_ids": [foreign_id],
    }
    r_foreign = await real_db_client.post(
        "/api/v1/assets/export", json=req_foreign, headers=headers
    )
    assert r_foreign.status_code == 422
    assert "outside your permitted" in r_foreign.text

    await session.close()


@pytest.mark.anyio
async def test_api_export_archived_filtering_and_formula_defense(
    real_db_client: AsyncClient,
) -> None:
    """Export adheres to archive filter semantics and escapes formula injection strings."""
    org_id, _, token, session = await _create_test_env("Export Defense Org")
    headers = {"Authorization": f"Bearer {token}"}

    # Active asset with formula-trigger string in description
    a1 = Asset(
        organization_id=org_id,
        asset_code="ASSET-000010",
        name="Safe Pump",
        status=AssetStatus.ACTIVE.value,
        description="=cmd|'/C calc'!A0",
    )
    # Archived asset
    a2 = Asset(
        organization_id=org_id,
        asset_code="ASSET-000011",
        name="Decommissioned Crusher",
        status=AssetStatus.DECOMMISSIONED.value,
        archived_at=datetime.now(timezone.utc),
    )
    session.add_all([a1, a2])
    await session.commit()

    # 1. Default export excludes archived asset
    r_default = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "all_matching"},
        headers=headers,
    )
    assert r_default.status_code == 200
    csv_default = r_default.content.decode("utf-8-sig")
    assert "Safe Pump" in csv_default
    assert "Decommissioned Crusher" not in csv_default
    # Verify formula character was sanitized with single quote
    assert "'=cmd|'/C calc'!A0" in csv_default

    # 2. Export with include_archived=True includes archived asset
    r_arch = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "all_matching", "include_archived": True},
        headers=headers,
    )
    assert r_arch.status_code == 200
    csv_arch = r_arch.content.decode("utf-8-sig")
    assert "Safe Pump" in csv_arch
    assert "Decommissioned Crusher" in csv_arch

    await session.close()


@pytest.mark.anyio
async def test_api_export_current_page_and_limit_enforcement(
    real_db_client: AsyncClient,
) -> None:
    """Current page scope respects pagination limits, and queries > 5000 records are rejected."""
    org_id, _, token, session = await _create_test_env("Export Page Limit Org")
    headers = {"Authorization": f"Bearer {token}"}

    # Create 3 assets
    for i in range(1, 4):
        a = Asset(
            organization_id=org_id,
            asset_code=f"ASSET-0000{i:02d}",
            name=f"Paginated Asset {i}",
            status=AssetStatus.ACTIVE.value,
        )
        session.add(a)
    await session.commit()

    # 1. Export Current Page Only (page=1, page_size=2)
    req_page = {
        "format": "csv",
        "scope": "current_page",
        "page": 1,
        "page_size": 2,
    }
    r = await real_db_client.post("/api/v1/assets/export", json=req_page, headers=headers)
    assert r.status_code == 200
    csv_text = r.content.decode("utf-8-sig")
    lines = [line.strip() for line in csv_text.splitlines() if line.strip()]
    assert len(lines) == 3  # Header + 2 data rows

    # 2. Hard limit unit check: Mock count > 5000 raises EXPORT_LIMIT_EXCEEDED
    export_service = AssetExportService(session)
    export_req = AssetExportRequest(
        format=AssetExportFormat.CSV, scope=AssetExportScope.ALL_MATCHING
    )

    with patch.object(session, "scalar", return_value=5001):
        with pytest.raises(Exception) as exc:
            await export_service.export_assets(org_id, uuid4(), export_req)
        assert "5,000" in str(exc.value)

    await session.close()


@pytest.mark.anyio
async def test_api_import_validate_and_commit_full_lifecycle(
    real_db_client: AsyncClient,
) -> None:
    """Full import lifecycle: dry-run validation, token signing, atomic commit, and replay prevention."""
    org_id, _user, token, session = await _create_test_env("Import Lifecycle Org")
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    # Create master records in DB: category, location, department, parent asset
    cat = AssetCategory(
        organization_id=org_id,
        name="Machining Centers",
        description="CNC Lathes & Mills",
    )
    loc = Location(
        location_code="LOC-SHOP-01",
        name="Machine Shop Bay 1",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    dept = Department(
        organization_id=org_id,
        department_code="DEPT-PROD",
        name="Production Dept",
    )
    parent_asset = Asset(
        organization_id=org_id,
        asset_code="ASSET-000050",
        name="Primary Machining Cell",
        status=AssetStatus.ACTIVE.value,
        asset_level=AssetLevel.LINE.value,
    )
    session.add_all([cat, loc, dept, parent_asset])
    await session.commit()

    # 1. Build a valid CSV with 2 new assets
    csv_lines = [
        "Asset Name,Status,Asset Level,Criticality,Category Name,Location Code,Department Code,Parent Asset Code,Manufacturer,Model Number,Serial Number,Year of Manufacture,Installation Date,Planned Production Time (hours),Ideal Cycle Time (minutes),Design Capacity,Capacity Unit,Description",
        "CNC Mill Alpha,Active,Equipment,High,Machining Centers,LOC-SHOP-01,DEPT-PROD,ASSET-000050,Haas,VF-2,HAAS-998811,2022,2022-06-15,160.00,2.50,120.00,Parts/Hour,High precision 3-axis mill",
        "Coolant Skimmer Beta,Active,Component,Low,Unassigned,LOC-SHOP-01,DEPT-PROD,,Keller,KS-1,,2021,2021-08-10,,,,,Tramp oil belt skimmer",
    ]
    csv_bytes = "\r\n".join(csv_lines).encode("utf-8")

    # 2. POST /api/v1/assets/import/validate
    files = {"file": ("new_assets.csv", csv_bytes, "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_data = val_resp.json()
    assert val_data["can_commit"] is True
    assert val_data["total_rows"] == 2
    assert val_data["valid_rows"] == 2
    assert val_data["error_rows"] == 0
    assert val_data["validation_token"] is not None

    # Verify dry-run purity: no assets created yet
    asset_count = await session.scalar(
        select(func.count()).select_from(Asset).where(Asset.organization_id == org_id)
    )
    assert asset_count == 1  # only parent_asset exists

    val_token = val_data["validation_token"]

    # 3. POST /api/v1/assets/import/commit
    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    assert commit_resp.status_code == 200
    commit_data = commit_resp.json()
    assert commit_data["imported_count"] == 2
    assert len(commit_data["asset_codes"]) == 2
    assert commit_data["already_committed"] is False
    assert commit_data["asset_codes"][0].startswith("ASSET-")

    # Verify assets were persisted in DB with correct relationships
    res_db = await session.execute(
        select(Asset)
        .where(
            Asset.organization_id == org_id,
            Asset.asset_code.in_(commit_data["asset_codes"]),
        )
        .order_by(Asset.asset_code.asc())
    )
    created_assets = list(res_db.scalars().all())
    assert len(created_assets) == 2

    mill = next(a for a in created_assets if a.name == "CNC Mill Alpha")
    assert mill.category_id == cat.id
    assert mill.location_id == loc.id
    assert mill.department_id == dept.id
    assert mill.parent_asset_id == parent_asset.id
    assert mill.criticality_rating == "HIGH"
    assert mill.manufacturer == "Haas"
    assert mill.design_capacity == Decimal("120.00")
    assert mill.capacity_unit == "Parts/Hour"

    skimmer = next(a for a in created_assets if a.name == "Coolant Skimmer Beta")
    assert skimmer.category_id is None  # Unassigned resolved to None
    assert skimmer.parent_asset_id is None

    # 4. Idempotent Replay Prevention: repeated commit of same token returns original result
    replay_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    assert replay_resp.status_code == 200
    replay_data = replay_resp.json()
    assert replay_data["already_committed"] is True
    assert replay_data["imported_count"] == 2
    assert replay_data["asset_codes"] == commit_data["asset_codes"]

    # Verify no duplicate assets created
    total_after = await session.scalar(
        select(func.count()).select_from(Asset).where(Asset.organization_id == org_id)
    )
    assert total_after == 3  # parent + 2 imported

    await session.close()


@pytest.mark.anyio
async def test_api_import_validation_errors_diagnostics(real_db_client: AsyncClient) -> None:
    """Validate diagnostic errors for invalid status, unknown category, invalid date, and missing name."""
    _org_id, _, token, session = await _create_test_env("Import Errors Org")
    headers = {"Authorization": f"Bearer {token}"}

    csv_lines = [
        "Asset Name,Status,Asset Level,Criticality,Category Name,Installation Date,Design Capacity,Capacity Unit",
        ",Active,Equipment,High,Pumps,2022-01-01,100,GPM",  # Row 2: Empty Asset Name
        "Lathe 01,INVALID_STATUS,Equipment,High,Pumps,2022-01-01,100,GPM",  # Row 3: Invalid status
        "Drill 02,Active,INVALID_LEVEL,High,Pumps,2022-01-01,100,GPM",  # Row 4: Invalid level
        "Press 03,Active,Equipment,INVALID_CRIT,Pumps,2022-01-01,100,GPM",  # Row 5: Invalid crit
        "Grinder 04,Active,Equipment,Low,UNKNOWN_CATEGORY,2022-01-01,100,GPM",  # Row 6: Category not found
        "Saw 05,Active,Equipment,Low,,NOT_A_DATE,100,GPM",  # Row 7: Invalid date format
        "Feeder 06,Active,Equipment,Low,,2022-01-01,500,",  # Row 8: Design capacity missing unit
    ]
    csv_bytes = "\r\n".join(csv_lines).encode("utf-8")

    files = {"file": ("invalid_assets.csv", csv_bytes, "text/csv")}
    resp = await real_db_client.post("/api/v1/assets/import/validate", files=files, headers=headers)
    assert resp.status_code == 200
    data = resp.json()

    assert data["can_commit"] is False
    assert data["total_rows"] == 7
    assert data["error_rows"] == 7
    assert data["validation_token"] is None

    # Check row-level diagnostics
    diag_map = {row["row_number"]: row for row in data["rows"]}

    assert diag_map[2]["errors"][0]["code"] == "REQUIRED_FIELD_MISSING"
    assert diag_map[3]["errors"][0]["code"] == "INVALID_STATUS"
    assert diag_map[4]["errors"][0]["code"] == "INVALID_ASSET_LEVEL"
    assert diag_map[5]["errors"][0]["code"] == "INVALID_CRITICALITY"
    assert diag_map[6]["errors"][0]["code"] == "CATEGORY_NOT_FOUND"
    assert diag_map[7]["errors"][0]["code"] == "INVALID_DATE_FORMAT"
    assert diag_map[8]["errors"][0]["code"] == "CAPACITY_UNIT_REQUIRED"

    await session.close()


@pytest.mark.anyio
async def test_api_import_duplicate_serial_warnings_and_intra_file_parents(
    real_db_client: AsyncClient,
) -> None:
    """Duplicate serials produce warnings (can_commit=True), while intra-file parent produces error."""
    org_id, _, token, session = await _create_test_env("Import Warnings Org")
    headers = {"Authorization": f"Bearer {token}"}

    # Pre-existing asset in DB
    existing = Asset(
        organization_id=org_id,
        asset_code="ASSET-000100",
        name="Existing Transformer",
        status=AssetStatus.ACTIVE.value,
        serial_number="DUP-SN-001",
    )
    session.add(existing)
    await session.commit()

    # 1. Intra-batch duplicate serial & DB duplicate serial -> Warnings only
    csv_lines = [
        "Asset Name,Status,Serial Number",
        "Transformer Sub-A,Active,DUP-SN-001",  # matches DB serial
        "Transformer Sub-B,Active,BATCH-SN-99",  # batch serial 1
        "Transformer Sub-C,Active,BATCH-SN-99",  # batch serial 2 (intra-file duplicate)
    ]
    csv_bytes = "\r\n".join(csv_lines).encode("utf-8")
    files = {"file": ("dup_serials.csv", csv_bytes, "text/csv")}
    resp = await real_db_client.post("/api/v1/assets/import/validate", files=files, headers=headers)
    assert resp.status_code == 200
    data = resp.json()

    assert data["can_commit"] is True  # Warnings do not block commit!
    assert data["error_rows"] == 0
    assert data["warning_rows"] == 3
    assert data["validation_token"] is not None

    warn_codes = [w["code"] for r in data["rows"] for w in r["warnings"]]
    assert "DUPLICATE_SERIAL_IN_DB" in warn_codes
    assert "DUPLICATE_SERIAL_IN_BATCH" in warn_codes

    # 2. Intra-file parent reference -> Blocking Error
    csv_intra_parent = [
        "Asset Name,Status,Parent Asset Code",
        "Parent Robot Cell,Active,",
        "Welding Arm 01,Active,Parent Robot Cell",  # Not committed in DB!
    ]
    files_parent = {
        "file": (
            "intra_parent.csv",
            "\r\n".join(csv_intra_parent).encode("utf-8"),
            "text/csv",
        )
    }
    r_parent = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files_parent, headers=headers
    )
    assert r_parent.status_code == 200
    parent_data = r_parent.json()
    assert parent_data["can_commit"] is False
    assert parent_data["error_rows"] == 1
    err_msg = parent_data["rows"][1]["errors"][0]["message"]
    assert "intra-file parent references are not supported" in err_msg

    await session.close()


@pytest.mark.anyio
async def test_import_row_limit_exceeded() -> None:
    """Importing more than 1,000 rows must be rejected with MAX_ROWS_EXCEEDED."""
    session = AsyncMockSession()
    service = AssetImportService(session)  # type: ignore[arg-type]

    # Generate 1,001 data rows
    lines = ["Asset Name,Status"]
    for i in range(1001):
        lines.append(f"Asset Number {i},Active")
    csv_bytes = "\r\n".join(lines).encode("utf-8")

    with pytest.raises(Exception) as exc:
        service.parse_upload_file(csv_bytes, "too_many_rows.csv")
    assert "1,000" in str(exc.value)


@pytest.mark.anyio
async def test_api_import_commit_stale_token_revalidation(
    real_db_client: AsyncClient,
) -> None:
    """Commit must reject token if referenced category is archived after validation."""
    org_id, _user, token, session = await _create_test_env("Stale Token Org")
    headers = {"Authorization": f"Bearer {token}"}

    cat = AssetCategory(
        organization_id=org_id,
        name="Welding Equipment",
        description="Arc welders",
    )
    session.add(cat)
    await session.commit()

    # 1. Validate CSV referencing active category
    csv_lines = [
        "Asset Name,Status,Category Name",
        "MIG Welder 01,Active,Welding Equipment",
    ]
    files = {"file": ("welder.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_token = val_resp.json()["validation_token"]

    # 2. Archive the category before commit
    cat.archived_at = datetime.now(timezone.utc)
    cat.is_active = False
    await session.commit()

    # 3. Attempt commit with now-stale token
    commit_resp = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    assert commit_resp.status_code == 422
    assert "archived or deleted" in commit_resp.text

    await session.close()


@pytest.mark.anyio
async def test_api_import_commit_atomic_rollback_on_failure(
    real_db_client: AsyncClient,
) -> None:
    """Commit failure mid-batch must roll back entire transaction with 0 assets created."""
    org_id, user, token, session = await _create_test_env("Rollback Org")
    headers = {"Authorization": f"Bearer {token}"}

    csv_lines = [
        "Asset Name,Status",
        "Good Asset 01,Active",
        "Good Asset 02,Active",
    ]
    files = {"file": ("rollback.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_token = val_resp.json()["validation_token"]

    # Simulate an unexpected failure during asset code generation on row 2
    call_count = 0
    original_gen = import_module.generate_asset_code

    async def faulty_gen(sess: AsyncSession) -> str:
        nonlocal call_count
        call_count += 1
        if call_count >= 2:
            raise RuntimeError("Simulated DB sequence crash mid-batch!")
        return await original_gen(sess)

    with patch.object(import_module, "generate_asset_code", side_effect=faulty_gen):
        commit_resp = await real_db_client.post(
            "/api/v1/assets/import/commit",
            json={"validation_token": val_token},
            headers=headers,
        )
        assert commit_resp.status_code == 422
        assert "Simulated DB sequence crash" in commit_resp.text

    # Verify atomic rollback: 0 assets created in DB!
    total_assets = await session.scalar(
        select(func.count()).select_from(Asset).where(Asset.organization_id == org_id)
    )
    assert total_assets == 0

    # Verify no audit log committed for failed batch
    audit_count = await session.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.event_code == "ASSET_IMPORT_COMMITTED",
            AuditLog.actor_user_id == user.id,
        )
    )
    assert audit_count == 0

    await session.close()


@pytest.mark.anyio
async def test_api_import_concurrent_duplicate_commit(
    real_db_client: AsyncClient,
) -> None:
    """Concurrent commit requests with the same token serialize via advisory lock; exactly one batch is created."""
    org_id, _user, token, session = await _create_test_env("Concurrent Commit Org")
    headers = {"Authorization": f"Bearer {token}"}

    csv_lines = [
        "Asset Name,Status,Model",
        "Concurrent Heavy Pump A,Active,HP-500",
        "Concurrent Heavy Pump B,Active,HP-600",
    ]
    files = {"file": ("concurrent.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers
    )
    assert val_resp.status_code == 200
    val_data = val_resp.json()
    assert val_data["can_commit"] is True
    val_token = val_data["validation_token"]

    # Submit two commit requests concurrently using asyncio.gather
    req1 = real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    req2 = real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers,
    )
    resp1, resp2 = await asyncio.gather(req1, req2)

    assert resp1.status_code == 200
    assert resp2.status_code == 200
    d1 = resp1.json()
    d2 = resp2.json()

    # Both receive identical import results
    assert d1["imported_count"] == 2
    assert d2["imported_count"] == 2
    assert d1["asset_codes"] == d2["asset_codes"]
    assert d1["audit_correlation_id"] == d2["audit_correlation_id"]

    # Exactly one request is already_committed=False, and the other is already_committed=True
    committed_flags = [d1["already_committed"], d2["already_committed"]]
    assert False in committed_flags
    assert True in committed_flags

    # Database verification 1: Exactly 2 assets exist (one batch, no duplicates)
    created_codes = d1["asset_codes"]
    res_assets = await session.execute(
        select(Asset).where(
            Asset.asset_code.in_(created_codes),
            Asset.organization_id == org_id,
        )
    )
    assets = list(res_assets.scalars().all())
    assert len(assets) == 2
    asset_ids = [a.id for a in assets]

    # Database verification 2: Exactly 1 audit record exists in the replay ledger
    raw_payload = val_token.split(".")[0]
    padded_payload = raw_payload + "=" * (-len(raw_payload) % 4)
    jti = json.loads(base64.urlsafe_b64decode(padded_payload))["jti"]
    res_audit = await session.execute(
        text(
            "SELECT count(*) FROM core.audit_logs "
            "WHERE event_code = 'ASSET_IMPORT_COMMITTED' AND metadata->>'jti' = :jti"
        ),
        {"jti": jti},
    )
    assert res_audit.scalar_one() == 1

    # Database verification 3: Zero duplicate Asset Status History records created
    res_history = await session.execute(
        text("SELECT count(*) FROM core.asset_status_history WHERE asset_id = ANY(:aids)"),
        {"aids": asset_ids},
    )
    assert res_history.scalar_one() == 0

    await session.close()


@pytest.mark.anyio
async def test_api_import_token_identity_and_organization_binding(
    real_db_client: AsyncClient,
) -> None:
    """Validation tokens are cryptographically bound to the issuing user and tenant organization."""
    settings = get_settings()
    org_a_id, _user_a, token_a, session_a = await _create_test_env("Org A Binding Test")
    headers_a = {"Authorization": f"Bearer {token_a}"}

    # 1. User A validates a CSV
    csv_lines = ["Asset Name,Status,Description", "Binding Test Asset,Active,Org A Asset"]
    files = {"file": ("binding.csv", "\r\n".join(csv_lines).encode("utf-8"), "text/csv")}
    val_resp = await real_db_client.post(
        "/api/v1/assets/import/validate", files=files, headers=headers_a
    )
    assert val_resp.status_code == 200
    val_token = val_resp.json()["validation_token"]

    # 2. User B in Org A (same tenant, different user) attempts to commit User A's token
    user_b_id = uuid4()
    email_b = f"user_b_{uuid4().hex[:8]}@test.com"
    await session_a.execute(
        text(
            """
            INSERT INTO core.users (
                id, organization_id, email, normalized_email, full_name, status,
                created_at, updated_at
            ) VALUES (
                :id, :org_id, :email, :email, 'User B', 'ACTIVE', now(), now()
            );
            """
        ),
        {"id": user_b_id, "org_id": org_a_id, "email": email_b},
    )
    res_role = await session_a.execute(text("SELECT id FROM core.roles WHERE code = 'MANAGER'"))
    role_id = res_role.scalar_one()
    await session_a.execute(
        text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:user_id, :role_id);"),
        {"user_id": user_b_id, "role_id": role_id},
    )
    await session_a.commit()
    token_b = encode_access_token(user_b_id, settings)
    headers_b = {"Authorization": f"Bearer {token_b}"}

    commit_resp_b = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers_b,
    )
    assert commit_resp_b.status_code == 422
    assert "TOKEN_USER_MISMATCH" in commit_resp_b.text
    assert "Validation token belongs to a different user" in commit_resp_b.text

    # 3. User C in Org B (different tenant organization) attempts to commit User A's token
    _org_b_id, user_c, token_c, session_b = await _create_test_env("Org B Separate Tenant")
    headers_c = {"Authorization": f"Bearer {token_c}"}

    commit_resp_c = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers_c,
    )
    assert commit_resp_c.status_code == 422
    assert "TOKEN_USER_MISMATCH" in commit_resp_c.text or "TOKEN_ORG_MISMATCH" in commit_resp_c.text

    # 4. Token explicitly forged with mismatched org_id for User C produces TOKEN_ORG_MISMATCH
    import_service_b = AssetImportService(session_b)
    mismatched_org_token = import_service_b._generate_validation_token(
        user_id=user_c.id,
        organization_id=org_a_id,  # Org A token handed to User C in Org B
        file_checksum="mismatch_hash",
        source_format="csv",
        total_rows=1,
        clean_rows=[{"name": "Cross Org Infiltrator", "status": "ACTIVE"}],
        issued_at=int(time.time()),
    )
    commit_resp_mismatch = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": mismatched_org_token},
        headers=headers_c,
    )
    assert commit_resp_mismatch.status_code == 422
    assert "TOKEN_ORG_MISMATCH" in commit_resp_mismatch.text
    assert "Validation token belongs to a different organization" in commit_resp_mismatch.text

    # 5. Verify no assets were created by unauthorized attempts
    count_assets = await session_a.scalar(
        select(func.count()).select_from(Asset).where(Asset.name == "Binding Test Asset")
    )
    assert count_assets == 0

    # Verify no audit logs recorded for User B or User C
    audit_unauthorized = await session_a.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(AuditLog.actor_user_id.in_([user_b_id, user_c.id]))
    )
    assert audit_unauthorized == 0

    # 6. Original User A successfully commits the token
    commit_resp_a = await real_db_client.post(
        "/api/v1/assets/import/commit",
        json={"validation_token": val_token},
        headers=headers_a,
    )
    assert commit_resp_a.status_code == 200
    res_a_data = commit_resp_a.json()
    assert res_a_data["imported_count"] == 1
    assert res_a_data["already_committed"] is False

    # Confirm asset exists in Org A now
    created_asset = await session_a.scalar(
        select(Asset).where(Asset.asset_code == res_a_data["asset_codes"][0])
    )
    assert created_asset is not None
    assert created_asset.organization_id == org_a_id
    assert created_asset.name == "Binding Test Asset"

    await session_a.close()
    await session_b.close()


@pytest.mark.anyio
async def test_api_export_selected_scope_restricted_location_rejection(
    real_db_client: AsyncClient,
) -> None:
    """User with restricted location scope cannot export out-of-scope assets via selected scope."""
    org_id, user, token, session = await _create_test_env(
        "Export Selected Scope Org", role_code="MANAGER"
    )
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    # Create Site 1 (permitted) and Site 2 (forbidden)
    site1 = Location(
        location_code=f"SEL-S1-{uuid4().hex[:4].upper()}",
        name="Permitted Site 1",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    site2 = Location(
        location_code=f"SEL-S2-{uuid4().hex[:4].upper()}",
        name="Forbidden Site 2",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    session.add_all([site1, site2])
    await session.flush()

    # Restrict user to Site 1
    await session.execute(
        text(
            "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) "
            "VALUES (:uid, :lid, now())"
        ),
        {"uid": user.id, "lid": site1.id},
    )

    # Asset 1 in Site 1 (permitted), Asset 2 in Site 2 (forbidden)
    a1 = Asset(
        organization_id=org_id,
        asset_code=f"ASSET-S1-{uuid4().hex[:4]}",
        name="Site 1 In-Scope Machine",
        location_id=site1.id,
        status=AssetStatus.ACTIVE.value,
    )
    a2 = Asset(
        organization_id=org_id,
        asset_code=f"ASSET-S2-{uuid4().hex[:4]}",
        name="Site 2 Out-Of-Scope Machine",
        location_id=site2.id,
        status=AssetStatus.ACTIVE.value,
    )
    session.add_all([a1, a2])
    await session.commit()

    # 1. Caller submits selected scope containing ONLY out-of-scope Asset 2
    r_forbidden = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "selected", "asset_ids": [str(a2.id)]},
        headers=headers,
    )
    assert r_forbidden.status_code == 422
    assert "SELECTED_ASSETS_OUT_OF_SCOPE" in r_forbidden.text
    assert "outside your permitted location scope" in r_forbidden.text
    # Verify no asset data leaked
    assert "Site 2 Out-Of-Scope Machine" not in r_forbidden.text

    # 2. Caller submits mixed selected scope (Asset 1 in-scope + Asset 2 out-of-scope)
    r_mixed = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "selected", "asset_ids": [str(a1.id), str(a2.id)]},
        headers=headers,
    )
    assert r_mixed.status_code == 422
    assert "SELECTED_ASSETS_OUT_OF_SCOPE" in r_mixed.text
    assert str(a2.id) in r_mixed.text

    # 3. Caller submits selected scope containing ONLY permitted in-scope Asset 1
    r_permitted = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "csv", "scope": "selected", "asset_ids": [str(a1.id)]},
        headers=headers,
    )
    assert r_permitted.status_code == 200
    csv_permitted = r_permitted.content.decode("utf-8-sig")
    assert "Site 1 In-Scope Machine" in csv_permitted
    assert "Site 2 Out-Of-Scope Machine" not in csv_permitted

    await session.close()


# =============================================================================
# Scope E: PDF Export & CORS Content-Disposition Exposure (AM-4D.2)
# =============================================================================


def _extract_pdf_text(pdf_bytes: bytes) -> str:
    """Decompress ReportLab ASCII85/FlateDecode streams inside a PDF and extract rendered text."""
    chunks: list[str] = []
    for match in re.finditer(rb"stream[\r\n]+(.*?)endstream", pdf_bytes, re.DOTALL):
        raw_stream = match.group(1).strip()
        decoded_bytes = raw_stream
        # ReportLab uses /Filter [/ASCII85Decode /FlateDecode] by default
        if raw_stream.endswith(b"~>"):
            try:
                decoded_bytes = base64.a85decode(raw_stream, adobe=True)
            except Exception:
                decoded_bytes = raw_stream
        try:
            decoded = zlib.decompress(decoded_bytes).decode("latin-1", errors="ignore")
        except zlib.error:
            decoded = decoded_bytes.decode("latin-1", errors="ignore")
        chunks.append(decoded)
    combined = "\n".join(chunks)
    # ReportLab encodes text literals in (...) inside BT..ET blocks; unescape \( \) \\
    tokens = re.findall(r"\(([^()]*)\)", combined)
    cleaned = [t.replace(r"\(", "(").replace(r"\)", ")").replace(r"\\", "\\") for t in tokens]
    return " ".join(cleaned)


def _count_pdf_pages(pdf_bytes: bytes) -> int:
    """Count /Type /Page dictionary objects (excluding /Pages) in a PDF."""
    return len(re.findall(rb"/Type\s*/Page\b(?!s)", pdf_bytes))


@pytest.mark.anyio
async def test_api_export_pdf_all_matching_selected_and_current_page(
    real_db_client: AsyncClient,
) -> None:
    """POST /api/v1/assets/export supports PDF with valid signature, headers, scopes, and safe text."""
    org_id, _, token, session = await _create_test_env("PDF Export Org")
    headers = {"Authorization": f"Bearer {token}"}

    cat = AssetCategory(organization_id=org_id, name="Compressors & Pneumatics", description="Air")
    session.add(cat)
    await session.flush()

    a1 = Asset(
        organization_id=org_id,
        asset_code="ASSET-PDF-001",
        name='Turbine <Alpha & "Beta">',
        category_id=cat.id,
        asset_level=AssetLevel.EQUIPMENT.value,
        status=AssetStatus.ACTIVE.value,
        criticality_rating=CriticalityRating.CRITICAL.value,
        manufacturer="Siemens",
        model="SST-400",
        serial_number="SN-PDF-01",
    )
    a2 = Asset(
        organization_id=org_id,
        asset_code="ASSET-PDF-002",
        name="Auxiliary Cooling Fan",
        category_id=cat.id,
        asset_level=AssetLevel.COMPONENT.value,
        status=AssetStatus.UNDER_MAINTENANCE.value,
        criticality_rating=CriticalityRating.MEDIUM.value,
        manufacturer="EbmPapst",
        model="K3G",
        serial_number="SN-PDF-02",
    )
    session.add_all([a1, a2])
    await session.commit()

    # 1. All Matching PDF
    r_all = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "all_matching", "search": "Turbine"},
        headers=headers,
    )
    assert r_all.status_code == 200
    assert r_all.headers["content-type"].startswith("application/pdf")
    disp = r_all.headers["content-disposition"]
    assert "attachment;" in disp
    assert "maintops_assets_export_" in disp and ".pdf" in disp
    assert r_all.content.startswith(b"%PDF-")

    pdf_text = _extract_pdf_text(r_all.content)
    assert "MaintOps" in pdf_text
    assert "Asset Register" in pdf_text
    assert "ASSET-PDF-001" in pdf_text
    assert "Turbine" in pdf_text
    assert "Alpha" in pdf_text
    assert "Siemens" in pdf_text
    assert "Page 1 of 1" in pdf_text
    assert "ASSET-PDF-002" not in pdf_text

    # 2. Selected PDF
    r_sel = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "selected", "asset_ids": [str(a2.id)]},
        headers=headers,
    )
    assert r_sel.status_code == 200
    assert r_sel.content.startswith(b"%PDF-")
    sel_text = _extract_pdf_text(r_sel.content)
    assert "ASSET-PDF-002" in sel_text
    assert "Auxiliary Cooling Fan" in sel_text
    assert "ASSET-PDF-001" not in sel_text

    # 3. Current Page PDF
    r_page = await real_db_client.post(
        "/api/v1/assets/export",
        json={
            "format": "pdf",
            "scope": "current_page",
            "page": 1,
            "page_size": 1,
            "sort_by": "asset_code",
            "sort_desc": False,
        },
        headers=headers,
    )
    assert r_page.status_code == 200
    assert r_page.content.startswith(b"%PDF-")
    page_text = _extract_pdf_text(r_page.content)
    assert "ASSET-PDF-001" in page_text
    assert "ASSET-PDF-002" not in page_text

    await session.close()


@pytest.mark.anyio
async def test_api_export_pdf_location_scope_and_archived_filtering(
    real_db_client: AsyncClient,
) -> None:
    """PDF export enforces user location scope and archived filtering identically to CSV/XLSX."""
    org_id, user, token, session = await _create_test_env("PDF Scope Org", role_code="MANAGER")
    headers = {"Authorization": f"Bearer {token}"}

    res_type = await session.execute(text("SELECT id FROM core.location_types LIMIT 1"))
    loc_type_id = res_type.scalar_one()

    site1 = Location(
        location_code=f"PDF-S1-{uuid4().hex[:4].upper()}",
        name="PDF Permitted Site",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    site2 = Location(
        location_code=f"PDF-S2-{uuid4().hex[:4].upper()}",
        name="PDF Forbidden Site",
        location_type_id=loc_type_id,
        status="ACTIVE",
    )
    session.add_all([site1, site2])
    await session.flush()

    await session.execute(
        text(
            "INSERT INTO core.user_location_scopes (user_id, location_id, created_at) "
            "VALUES (:uid, :lid, now())"
        ),
        {"uid": user.id, "lid": site1.id},
    )

    a_active = Asset(
        organization_id=org_id,
        asset_code="ASSET-PDF-IN1",
        name="In-Scope Active Press",
        location_id=site1.id,
        status=AssetStatus.ACTIVE.value,
    )
    a_archived = Asset(
        organization_id=org_id,
        asset_code="ASSET-PDF-ARC",
        name="In-Scope Archived Press",
        location_id=site1.id,
        status=AssetStatus.DECOMMISSIONED.value,
        archived_at=datetime.now(timezone.utc),
    )
    a_forbidden = Asset(
        organization_id=org_id,
        asset_code="ASSET-PDF-OUT",
        name="Forbidden Site Press",
        location_id=site2.id,
        status=AssetStatus.ACTIVE.value,
    )
    session.add_all([a_active, a_archived, a_forbidden])
    await session.commit()

    # 1. Current Assets PDF excludes archived and out-of-scope assets
    r_curr = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "all_matching", "is_archived": False},
        headers=headers,
    )
    assert r_curr.status_code == 200
    curr_text = _extract_pdf_text(r_curr.content)
    assert "ASSET-PDF-IN1" in curr_text
    assert "ASSET-PDF-ARC" not in curr_text
    assert "ASSET-PDF-OUT" not in curr_text

    # 2. Archived-only PDF includes archived in-scope asset only
    r_arc = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "all_matching", "is_archived": True},
        headers=headers,
    )
    assert r_arc.status_code == 200
    arc_text = _extract_pdf_text(r_arc.content)
    assert "ASSET-PDF-ARC" in arc_text
    assert "ASSET-PDF-IN1" not in arc_text
    assert "ASSET-PDF-OUT" not in arc_text

    # 3. Selected PDF with forbidden asset returns 422 JSON error (never a PDF)
    r_forbid = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "selected", "asset_ids": [str(a_forbidden.id)]},
        headers=headers,
    )
    assert r_forbid.status_code == 422
    assert "application/json" in r_forbid.headers["content-type"]
    assert "SELECTED_ASSETS_OUT_OF_SCOPE" in r_forbid.text

    await session.close()


@pytest.mark.anyio
async def test_api_export_pdf_empty_result_and_limit_enforcement(
    real_db_client: AsyncClient,
) -> None:
    """Empty PDF export returns valid register PDF; oversized export returns 422 JSON error."""
    org_id, _, token, session = await _create_test_env("PDF Edge Org")
    headers = {"Authorization": f"Bearer {token}"}

    # 1. Empty result set -> valid PDF with empty notice
    r_empty = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "all_matching"},
        headers=headers,
    )
    assert r_empty.status_code == 200
    assert r_empty.headers["content-type"].startswith("application/pdf")
    assert r_empty.content.startswith(b"%PDF-")
    empty_text = _extract_pdf_text(r_empty.content)
    assert "No assets matched the selected export criteria" in empty_text

    # 2. Oversized export -> 422 JSON error (not PDF)
    for i in range(3):
        session.add(
            Asset(
                organization_id=org_id,
                asset_code=f"ASSET-LIM-{i:03d}",
                name=f"Limit Asset {i}",
                status=AssetStatus.ACTIVE.value,
            )
        )
    await session.commit()

    with patch.object(export_module, "MAX_EXPORT_ROWS", 2):
        r_over = await real_db_client.post(
            "/api/v1/assets/export",
            json={"format": "pdf", "scope": "all_matching"},
            headers=headers,
        )
        assert r_over.status_code == 422
        assert "application/json" in r_over.headers["content-type"]
        assert "EXPORT_LIMIT_EXCEEDED" in r_over.text

    await session.close()


@pytest.mark.anyio
async def test_api_export_pdf_multipage_pagination_and_repeating_headers(
    real_db_client: AsyncClient,
) -> None:
    """Multi-page PDF export creates multiple pages with accurate page numbers and headers."""
    org_id, _, token, session = await _create_test_env("PDF MultiPage Org")
    headers = {"Authorization": f"Bearer {token}"}

    for i in range(1, 36):
        session.add(
            Asset(
                organization_id=org_id,
                asset_code=f"ASSET-MP-{i:04d}",
                name=f"Multi-Page Industrial Unit {i:02d}",
                asset_level=AssetLevel.EQUIPMENT.value,
                status=AssetStatus.ACTIVE.value,
                criticality_rating=CriticalityRating.HIGH.value,
                manufacturer="Atlas Copco",
                model=f"GA-{i:02d}",
                serial_number=f"SN-MP-{i:04d}",
            )
        )
    await session.commit()

    r_mp = await real_db_client.post(
        "/api/v1/assets/export",
        json={
            "format": "pdf",
            "scope": "all_matching",
            "sort_by": "asset_code",
            "sort_desc": False,
        },
        headers=headers,
    )
    assert r_mp.status_code == 200
    assert r_mp.content.startswith(b"%PDF-")

    page_count = _count_pdf_pages(r_mp.content)
    assert page_count >= 2

    mp_text = _extract_pdf_text(r_mp.content)
    assert f"Page 1 of {page_count}" in mp_text
    assert f"Page {page_count} of {page_count}" in mp_text
    assert "ASSET-MP-0001" in mp_text
    assert "ASSET-MP-0035" in mp_text

    await session.close()


@pytest.mark.anyio
async def test_api_export_cors_exposes_content_disposition(
    real_db_client: AsyncClient,
) -> None:
    """Cross-origin export and template responses expose Content-Disposition via CORS."""
    _, _, token, session = await _create_test_env("CORS Export Org")
    origin = "http://localhost:5173"
    headers = {"Authorization": f"Bearer {token}", "Origin": origin}

    # 1. PDF Export response exposes Content-Disposition
    r_pdf = await real_db_client.post(
        "/api/v1/assets/export",
        json={"format": "pdf", "scope": "all_matching"},
        headers=headers,
    )
    assert r_pdf.status_code == 200
    expose_hdr = r_pdf.headers.get("access-control-expose-headers", "")
    assert "Content-Disposition" in expose_hdr
    assert ".pdf" in r_pdf.headers.get("content-disposition", "")

    # 2. Template Download response exposes Content-Disposition
    r_tpl = await real_db_client.get(
        "/api/v1/assets/export/template?format=csv&sample=false",
        headers=headers,
    )
    assert r_tpl.status_code == 200
    tpl_expose_hdr = r_tpl.headers.get("access-control-expose-headers", "")
    assert "Content-Disposition" in tpl_expose_hdr
    assert ".csv" in r_tpl.headers.get("content-disposition", "")

    await session.close()

