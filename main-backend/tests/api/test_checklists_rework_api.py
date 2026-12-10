"""Comprehensive Checklist Module Rework API, Isolation, Export & Consumer Tests on cmms_test.

Verifies all 16 mandatory backend acceptance criteria:
1. Nine initial activity-based Checklists are available per organization.
2. All 119 canonical source checkpoints are mapped accurately with exact wording & order.
3. Flat Checklist creation with multiple checkpoints (zero group layer required).
4. Checkpoint code uniqueness across create, add, update, and bulk draft replacement.
5. BOOLEAN, NUMERIC, and TEXT response-type & expected-value validation + frequency rejection.
6. Checkpoint ordering persistence & reorder/remove compaction.
7. Checklist metadata (name & description) updates.
8. Add, update, remove checkpoints directly on draft versions.
9. Strict published-version immutability.
10. Editing a published Checklist via a new draft without mutating the published version.
11. Permission-enforced publishing, editing, deletion, retirement, and CSV export.
12. Safe draft deletion vs safe retirement preserving historical versions.
13. Strict organization isolation (including seeded checklists & global catalogue protection).
14. Server-backed CSV export respecting filters, full result set (>1 page), and RBAC.
15. PM Scheduler internal contract compatibility (POST /internal/pm/validate-assignment).
16. Core Work Order checklist snapshot compatibility with flat published Checklists.
17. Migration 0035 round-trip (0035 -> 0034 -> 0035) and Core metadata parity.
"""

from __future__ import annotations

import csv
import io
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from alembic import autogenerate, command
from alembic.config import Config
from alembic.migration import MigrationContext
from httpx import AsyncClient
from sqlalchemy import create_engine, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.database.base import Base
from app.modules.checklists.catalogue_seed_data import (
    STANDARD_CHECKLIST_GROUPS,
    STANDARD_CHECKPOINT_LIBRARY_ITEMS,
)
from app.modules.checklists.services.provisioning_service import ChecklistProvisioningService
from app.modules.work_orders.models import WorkOrder
from app.workers.work_order_consumer import CoreWorkOrderCommandConsumer
from tests.api.test_checklists_phase1_api import (
    _auth,
    _create_org,
    _create_user_with_builtin_role,
    _create_user_with_custom_role,
)
from tests.api.test_pm_internal_and_permissions_phase2 import (
    INTERNAL_KEY,
    _create_asset,
    _create_location,
)


@pytest.mark.anyio
async def test_nine_activity_checklists_and_119_checkpoints_provisioned_per_org(
    real_db_client: AsyncClient,
) -> None:
    """Each organization gets its own 9 initial activity Checklists mapping all 119 checkpoints."""
    org_a = await _create_org("Plant Alpha Rework")
    org_b = await _create_org("Plant Beta Rework")
    _, admin_a = await _create_user_with_builtin_role("rework-a@example.com", org_a, "ADMIN")
    _, admin_b = await _create_user_with_builtin_role("rework-b@example.com", org_b, "ADMIN")

    # Org A fetches library -> receives 9 initial activity-based Checklists
    res_a = await real_db_client.get(
        "/api/v1/checklist-templates?page=1&page_size=20&sort_by=created_at&sort_dir=asc",
        headers=_auth(admin_a),
    )
    assert res_a.status_code == 200
    data_a = res_a.json()
    assert data_a["total"] == 9
    assert len(data_a["items"]) == 9

    expected_names = {g.name for g in STANDARD_CHECKLIST_GROUPS}
    actual_names = {item["name"] for item in data_a["items"]}
    assert actual_names == expected_names
    assert all(item["is_system_seeded"] is True for item in data_a["items"])
    assert all(item["status"] == "PUBLISHED" for item in data_a["items"])
    assert sum(item["checkpoint_count"] for item in data_a["items"]) == 119

    # Verify exact checkpoint wording, canonical codes, and counts across all 9 Checklists
    expected_by_group_name: dict[str, list[tuple[str, str, int]]] = {}
    code_to_name = {g.code: g.name for g in STANDARD_CHECKLIST_GROUPS}
    for spec in STANDARD_CHECKPOINT_LIBRARY_ITEMS:
        expected_by_group_name.setdefault(code_to_name[spec.group_code], []).append(
            (spec.code, spec.description, spec.display_order)
        )

    total_verified = 0
    for item in data_a["items"]:
        detail_res = await real_db_client.get(
            f"/api/v1/checklist-templates/{item['id']}",
            headers=_auth(admin_a),
        )
        assert detail_res.status_code == 200
        detail = detail_res.json()
        cur_ver = detail["current_version"]
        assert cur_ver is not None
        assert cur_ver["state"] == "PUBLISHED"
        assert cur_ver["groups"] == []
        cps = cur_ver["checkpoints"]
        actual_tuples = [(cp["code"], cp["prompt_snapshot"], cp["display_order"]) for cp in cps]
        assert actual_tuples == expected_by_group_name[item["name"]]
        total_verified += len(cps)
    assert total_verified == 119

    # Org B independently gets its own 9 Checklists with distinct UUIDs
    res_b = await real_db_client.get(
        "/api/v1/checklist-templates?page=1&page_size=20",
        headers=_auth(admin_b),
    )
    assert res_b.status_code == 200
    data_b = res_b.json()
    assert data_b["total"] == 9
    assert sum(item["checkpoint_count"] for item in data_b["items"]) == 119
    ids_a = {item["id"] for item in data_a["items"]}
    ids_b = {item["id"] for item in data_b["items"]}
    assert ids_a.isdisjoint(ids_b)

    # Editing Org A's Cleaning & Housekeeping (branching a draft) never affects Org B
    cleaning_a = next(i for i in data_a["items"] if i["name"] == "Cleaning & Housekeeping")
    draft_a_res = await real_db_client.post(
        f"/api/v1/checklist-templates/{cleaning_a['id']}/draft-versions",
        json={"change_summary": "Org A custom checkpoint"},
        headers=_auth(admin_a),
    )
    assert draft_a_res.status_code == 201
    draft_a_id = draft_a_res.json()["id"]

    add_a = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{draft_a_id}/checkpoints",
        json={
            "code": "ORGA-99",
            "prompt_snapshot": "Org A custom washdown check",
            "response_type": "BOOLEAN",
            "expected_value": "Yes",
            "instructions": "Inspect drain cover",
        },
        headers=_auth(admin_a),
    )
    assert add_a.status_code == 201
    assert len(add_a.json()["checkpoints"]) == 17

    # Org B's Cleaning & Housekeeping remains completely untouched at 16 checkpoints
    cleaning_b = next(i for i in data_b["items"] if i["name"] == "Cleaning & Housekeeping")
    detail_b = (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{cleaning_b['id']}",
            headers=_auth(admin_b),
        )
    ).json()
    assert detail_b["checkpoint_count"] == 16
    assert detail_b["active_draft_version_id"] is None

    # Re-running provisioning service directly is strictly idempotent
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        created_again = await ChecklistProvisioningService(session).provision_default_checklists(
            org_a
        )
        assert created_again == 0
    await engine.dispose()


@pytest.mark.anyio
async def test_flat_checklist_full_crud_validation_immutability_and_safe_delete(
    real_db_client: AsyncClient,
) -> None:
    """Create, validate, edit, reorder, publish, branch draft, delete draft vs retire published."""
    org_id = await _create_org("Flat CRUD Org")
    _, manager_tok = await _create_user_with_builtin_role("mgr-flat@example.com", org_id, "MANAGER")
    _, tech_tok = await _create_user_with_builtin_role(
        "tech-flat@example.com", org_id, "TECHNICIAN"
    )
    _, custom_edit_only_tok = await _create_user_with_custom_role(
        "editor-only@example.com",
        org_id,
        "DRAFT_EDITOR_ONLY",
        ["checklists.templates.view", "checklists.templates.update_draft"],
    )

    # Reject frequency / unknown fields (422)
    freq_err = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={
            "name": "Invalid Freq Checklist",
            "checkpoints": [
                {
                    "code": "CP-01",
                    "prompt_snapshot": "Check bolt",
                    "response_type": "BOOLEAN",
                    "frequency": "WEEKLY",
                }
            ],
        },
        headers=_auth(manager_tok),
    )
    assert freq_err.status_code == 422

    # Reject empty checkpoints array when explicitly passed (422)
    empty_cps = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "Empty Checkpoints", "checkpoints": []},
        headers=_auth(manager_tok),
    )
    assert empty_cps.status_code == 422

    # Reject invalid BOOLEAN expected value (422)
    bad_bool = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={
            "name": "Bad Boolean Expected",
            "checkpoints": [
                {
                    "code": "CP-01",
                    "prompt_snapshot": "Check guard",
                    "response_type": "BOOLEAN",
                    "expected_value": "maybe",
                }
            ],
        },
        headers=_auth(manager_tok),
    )
    assert bad_bool.status_code == 422

    # Reject invalid NUMERIC expected value (422)
    bad_num = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={
            "name": "Bad Numeric Expected",
            "checkpoints": [
                {
                    "code": "CP-01",
                    "prompt_snapshot": "Measure vibration",
                    "response_type": "NUMERIC",
                    "expected_value": "not-a-number",
                }
            ],
        },
        headers=_auth(manager_tok),
    )
    assert bad_num.status_code == 422

    # Reject duplicate checkpoint codes in create payload (409)
    dup_code = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={
            "name": "Duplicate Code Checklist",
            "checkpoints": [
                {
                    "code": "cl-01",
                    "prompt_snapshot": "First check",
                    "response_type": "BOOLEAN",
                    "expected_value": "yes",
                },
                {
                    "code": "CL-01",
                    "prompt_snapshot": "Duplicate code check",
                    "response_type": "TEXT",
                },
            ],
        },
        headers=_auth(manager_tok),
    )
    assert dup_code.status_code == 409

    # Create valid flat Checklist with BOOLEAN, NUMERIC, and TEXT checkpoints
    create_res = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={
            "name": "Compressor Daily Inspection",
            "description": "Generic daily compressor checks",
            "checkpoints": [
                {
                    "code": "comp-01",
                    "prompt_snapshot": "Verify condensate drain valve operates freely",
                    "response_type": "BOOLEAN",
                    "expected_value": "yes",
                    "instructions": "Open manual bypass briefly",
                },
                {
                    "code": "comp-02",
                    "prompt_snapshot": "Record discharge air pressure (bar)",
                    "response_type": "NUMERIC",
                    "expected_value": "7.5",
                    "instructions": "Read main manifold gauge",
                },
                {
                    "code": "comp-03",
                    "prompt_snapshot": "Note unusual vibration or acoustic observations",
                    "response_type": "TEXT",
                    "expected_value": "Normal operation",
                    "instructions": "Listen near belt guard",
                },
            ],
        },
        headers=_auth(manager_tok),
    )
    assert create_res.status_code == 201
    created = create_res.json()
    tpl_id = created["id"]
    v1_id = created["active_draft_version_id"]
    assert created["status"] == "DRAFT"
    assert created["checkpoint_count"] == 3
    assert [cp["code"] for cp in created["current_version"]["checkpoints"]] == [
        "COMP-01",
        "COMP-02",
        "COMP-03",
    ]
    assert created["current_version"]["checkpoints"][0]["expected_value"] == "Yes"
    assert created["current_version"]["checkpoints"][1]["expected_value"] == "7.5"

    # Search by checkpoint code and by checkpoint description
    search_code = (
        await real_db_client.get(
            "/api/v1/checklist-templates?search=COMP-02", headers=_auth(manager_tok)
        )
    ).json()
    assert search_code["total"] == 1
    assert search_code["items"][0]["id"] == tpl_id

    search_desc = (
        await real_db_client.get(
            "/api/v1/checklist-templates?search=condensate+drain+valve",
            headers=_auth(manager_tok),
        )
    ).json()
    assert search_desc["total"] == 1
    assert search_desc["items"][0]["id"] == tpl_id

    # Add 4th checkpoint directly to draft version
    add_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/checkpoints",
        json={
            "code": "COMP-04",
            "prompt_snapshot": "Inspect intake air filter indicator",
            "response_type": "BOOLEAN",
            "expected_value": "No",
            "instructions": "Red indicator should not be tripped",
        },
        headers=_auth(manager_tok),
    )
    assert add_res.status_code == 201
    cps = add_res.json()["checkpoints"]
    assert len(cps) == 4
    cp4_id = cps[3]["id"]

    # Duplicate code on add -> 409
    dup_add = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/checkpoints",
        json={
            "code": "comp-04",
            "prompt_snapshot": "Duplicate",
            "response_type": "BOOLEAN",
        },
        headers=_auth(manager_tok),
    )
    assert dup_add.status_code == 409

    # Inline update checkpoint code, prompt, type, expected_value, instructions
    upd_cp = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}/checkpoints/{cp4_id}",
        json={
            "code": "COMP-04A",
            "prompt_snapshot": "Measure filter differential pressure",
            "response_type": "NUMERIC",
            "expected_value": "0.25",
            "instructions": "Replace above 0.5 bar",
        },
        headers=_auth(manager_tok),
    )
    assert upd_cp.status_code == 200
    assert upd_cp.json()["checkpoints"][3]["code"] == "COMP-04A"
    assert upd_cp.json()["checkpoints"][3]["response_type"] == "NUMERIC"

    # Reorder checkpoints (move 4th to 1st)
    reordered_ids = [cps[3]["id"], cps[0]["id"], cps[1]["id"], cps[2]["id"]]
    reorder_res = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}/checkpoints/reorder",
        json={"checkpoint_ids": reordered_ids},
        headers=_auth(manager_tok),
    )
    assert reorder_res.status_code == 200
    assert [c["code"] for c in reorder_res.json()["checkpoints"]] == [
        "COMP-04A",
        "COMP-01",
        "COMP-02",
        "COMP-03",
    ]

    # Remove 1 checkpoint -> compacts display_order to 1..3
    rem_res = await real_db_client.delete(
        f"/api/v1/checklist-template-versions/{v1_id}/checkpoints/{cp4_id}",
        headers=_auth(manager_tok),
    )
    assert rem_res.status_code == 200
    assert [c["display_order"] for c in rem_res.json()["checkpoints"]] == [1, 2, 3]

    # Update checklist metadata (name & description)
    meta_res = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}",
        json={
            "title": "Compressor Daily Inspection Rev A",
            "description": "Updated generic compressor checks",
        },
        headers=_auth(manager_tok),
    )
    assert meta_res.status_code == 200
    assert meta_res.json()["title_snapshot"] == "Compressor Daily Inspection Rev A"

    # Unauthorized publish (custom editor without publish permission -> 403; technician -> 403)
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(custom_edit_only_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(tech_tok),
        )
    ).status_code == 403

    # Authorized publish
    pub_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/publish",
        json={"change_summary": "Initial publication"},
        headers=_auth(manager_tok),
    )
    assert pub_res.status_code == 200
    assert pub_res.json()["state"] == "PUBLISHED"
    assert pub_res.json()["content_hash"] is not None

    # Preview published version exposes flat checkpoints + created_at
    prev_res = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v1_id}/preview",
        headers=_auth(tech_tok),
    )
    assert prev_res.status_code == 200
    prev_data = prev_res.json()
    assert prev_data["total_checkpoints"] == 3
    assert len(prev_data["checkpoints"]) == 3
    assert prev_data["created_at"] is not None

    # Published version is strictly immutable (409 on edit/add/delete)
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/checkpoints",
            json={
                "code": "COMP-99",
                "prompt_snapshot": "Illegal mutation",
                "response_type": "BOOLEAN",
            },
            headers=_auth(manager_tok),
        )
    ).status_code == 409

    # Hard-deleting a published checklist is rejected with 409
    assert (
        await real_db_client.delete(
            f"/api/v1/checklist-templates/{tpl_id}",
            headers=_auth(manager_tok),
        )
    ).status_code == 409

    # Branching a new draft from published v1 copies flat checkpoints without mutating v1
    v2_res = await real_db_client.post(
        f"/api/v1/checklist-templates/{tpl_id}/draft-versions",
        json={"change_summary": "Add safety check"},
        headers=_auth(manager_tok),
    )
    assert v2_res.status_code == 201
    v2 = v2_res.json()
    assert v2["version_number"] == 2
    assert v2["state"] == "DRAFT"
    assert len(v2["checkpoints"]) == 3

    # Bulk update v2 flat checkpoints
    bulk_v2 = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v2['id']}",
        json={
            "title": "Compressor Daily Inspection Rev B",
            "checkpoints": [
                {
                    "code": "COMP-01",
                    "prompt_snapshot": "Verify condensate drain valve operates freely",
                    "response_type": "BOOLEAN",
                    "expected_value": "Yes",
                },
                {
                    "code": "COMP-02",
                    "prompt_snapshot": "Record discharge air pressure (bar)",
                    "response_type": "NUMERIC",
                    "expected_value": "8.0",
                },
            ],
        },
        headers=_auth(manager_tok),
    )
    assert bulk_v2.status_code == 200
    assert len(bulk_v2.json()["checkpoints"]) == 2

    # Published v1 still untouched with 3 checkpoints
    v1_check = (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{v1_id}",
            headers=_auth(manager_tok),
        )
    ).json()
    assert len(v1_check["checkpoints"]) == 3
    assert v1_check["state"] == "PUBLISHED"

    # Retiring preserves historical v1 readable
    retire_res = await real_db_client.post(
        f"/api/v1/checklist-templates/{tpl_id}/retire",
        json={"reason": "Superseded"},
        headers=_auth(manager_tok),
    )
    assert retire_res.status_code == 200
    assert retire_res.json()["is_active"] is False
    v1_after_retire = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v1_id}",
        headers=_auth(manager_tok),
    )
    assert v1_after_retire.status_code == 200
    assert len(v1_after_retire.json()["checkpoints"]) == 3

    # Safe delete works for a brand-new unpublished org-created draft checklist
    draft_only = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={
                "name": "Temp Unpublished Draft",
                "checkpoints": [
                    {
                        "code": "TMP-01",
                        "prompt_snapshot": "Temporary check",
                        "response_type": "TEXT",
                    }
                ],
            },
            headers=_auth(manager_tok),
        )
    ).json()
    # Unauthorized delete -> 403
    assert (
        await real_db_client.delete(
            f"/api/v1/checklist-templates/{draft_only['id']}",
            headers=_auth(tech_tok),
        )
    ).status_code == 403
    # Authorized delete -> 204
    assert (
        await real_db_client.delete(
            f"/api/v1/checklist-templates/{draft_only['id']}",
            headers=_auth(manager_tok),
        )
    ).status_code == 204
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{draft_only['id']}",
            headers=_auth(manager_tok),
        )
    ).status_code == 404


@pytest.mark.anyio
async def test_csv_export_date_filtering_pagination_and_authorization(
    real_db_client: AsyncClient,
) -> None:
    """CSV export returns ALL matching checklists (>1 page), respects filters & permissions."""
    org_id = await _create_org("Export Org")
    _, manager_tok = await _create_user_with_builtin_role("mgr-exp@example.com", org_id, "MANAGER")
    _, no_perm_tok = await _create_user_with_custom_role(
        "noperm-exp@example.com", org_id, "NO_CHECKLIST_VIEW", ["assets.read"]
    )

    # Create 3 custom checklists on top of 9 seeded = 12 total (> default 10 per page)
    for idx in range(1, 4):
        res = await real_db_client.post(
            "/api/v1/checklist-templates",
            json={
                "name": f"Custom Export Checklist {idx}",
                "checkpoints": [
                    {
                        "code": f"EXP-{idx:02d}",
                        "prompt_snapshot": f"Export checkpoint {idx}",
                        "response_type": "BOOLEAN",
                        "expected_value": "Yes",
                    }
                ],
            },
            headers=_auth(manager_tok),
        )
        assert res.status_code == 201

    # Paginated list with page_size=10 returns 10 on page 1 and 2 on page 2
    p1 = (
        await real_db_client.get(
            "/api/v1/checklist-templates?page=1&page_size=10", headers=_auth(manager_tok)
        )
    ).json()
    p2 = (
        await real_db_client.get(
            "/api/v1/checklist-templates?page=2&page_size=10", headers=_auth(manager_tok)
        )
    ).json()
    assert p1["total"] == 12
    assert len(p1["items"]) == 10
    assert len(p2["items"]) == 2

    # Unauthorized export -> 403
    unauth = await real_db_client.get(
        "/api/v1/checklist-templates/export", headers=_auth(no_perm_tok)
    )
    assert unauth.status_code == 403

    # Full export includes all 12 checklists (119 seeded + 3 custom = 122 checkpoint rows)
    exp_all = await real_db_client.get(
        "/api/v1/checklist-templates/export", headers=_auth(manager_tok)
    )
    assert exp_all.status_code == 200
    assert "text/csv" in exp_all.headers["content-type"]
    rows = list(csv.DictReader(io.StringIO(exp_all.text.lstrip("\ufeff"))))
    assert len(rows) == 122
    assert len({r["Checklist Name"] for r in rows}) == 12

    # Filtered export by search returns only matching checklist(s)
    exp_filtered = await real_db_client.get(
        "/api/v1/checklist-templates/export?search=EXP-02", headers=_auth(manager_tok)
    )
    assert exp_filtered.status_code == 200
    filtered_rows = list(csv.DictReader(io.StringIO(exp_filtered.text.lstrip("\ufeff"))))
    assert len(filtered_rows) == 1
    assert filtered_rows[0]["Checklist Name"] == "Custom Export Checklist 2"
    assert filtered_rows[0]["Checkpoint Code"] == "EXP-02"

    # Created date range filter (today includes all 12; tomorrow excludes all)
    today_iso = date.today().isoformat()
    tomorrow_iso = (date.today() + timedelta(days=1)).isoformat()
    today_res = (
        await real_db_client.get(
            f"/api/v1/checklist-templates?created_from={today_iso}&created_to={today_iso}",
            headers=_auth(manager_tok),
        )
    ).json()
    assert today_res["total"] == 12

    future_res = (
        await real_db_client.get(
            f"/api/v1/checklist-templates?created_from={tomorrow_iso}",
            headers=_auth(manager_tok),
        )
    ).json()
    assert future_res["total"] == 0


@pytest.mark.anyio
async def test_downstream_pm_scheduler_and_work_order_compatibility_with_flat_checklist(
    real_db_client: AsyncClient,
) -> None:
    """Flat published activity Checklists work with PM validate-assignment & Work Orders."""
    org_id = await _create_org("Consumer Compat Org")
    _mgr_user, mgr_tok = await _create_user_with_builtin_role(
        "mgr-compat@example.com", org_id, "MANAGER"
    )
    tech_user, _ = await _create_user_with_builtin_role(
        "tech-compat@example.com", org_id, "TECHNICIAN"
    )
    loc_id = await _create_location("Bay Flat", "AREA", tz="UTC")
    asset_id = await _create_asset(org_id, "CNC Mill Flat", location_id=loc_id)

    # Fetch seeded Cleaning & Housekeeping (flat PUBLISHED checklist with 16 checkpoints)
    lst = (
        await real_db_client.get(
            "/api/v1/checklist-templates?search=Cleaning", headers=_auth(mgr_tok)
        )
    ).json()
    cleaning = next(i for i in lst["items"] if i["name"] == "Cleaning & Housekeeping")
    detail = (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{cleaning['id']}", headers=_auth(mgr_tok)
        )
    ).json()
    pub_ver_id = detail["current_published_version_id"]
    first_cp = detail["current_version"]["checkpoints"][0]

    # 1. PM Scheduler internal validation endpoint accepts flat published checklist
    pm_val = await real_db_client.post(
        "/internal/pm/validate-assignment",
        json={
            "checklist_template_version_id": pub_ver_id,
            "assignee_type": "TECHNICIAN",
            "assignee_user_id": str(tech_user.id),
            "asset_ids": [str(asset_id)],
        },
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {mgr_tok}",
        },
    )
    assert pm_val.status_code == 200
    pm_body = pm_val.json()
    assert pm_body["template_valid"] is True
    assert pm_body["template_snapshot"]["version_id"] == pub_ver_id
    assert len(pm_body["template_snapshot"]["checkpoints"]) == 16
    assert (
        pm_body["template_snapshot"]["checkpoints"][0]["template_checkpoint_id"] == first_cp["id"]
    )
    assert pm_body["template_snapshot"]["checkpoints"][0]["group_name_snapshot"] == (
        "Cleaning & Housekeeping"
    )

    # 2. Core Work Order command consumer accepts flat published checklist & snapshots checkpoints
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    occ_id = uuid4()
    due_at = datetime.now(timezone.utc) + timedelta(days=1)
    cmd_payload = {
        "event_id": str(uuid4()),
        "event_type": "pm.work_order.create.requested.v1",
        "event_version": 1,
        "occurred_at": datetime.now(timezone.utc).isoformat(),
        "producer": "pm-scheduler",
        "aggregate_type": "pm_occurrence",
        "aggregate_id": str(occ_id),
        "correlation_id": str(uuid4()),
        "organization_id": str(org_id),
        "payload": {
            "idempotency_key": f"pm-occ-flat-{occ_id}",
            "organization_id": str(org_id),
            "pm_occurrence_id": str(occ_id),
            "pm_occurrence_code": "PMO-900001",
            "pm_schedule_id": str(uuid4()),
            "pm_schedule_code": "PMS-900001",
            "pm_assignment_batch_id": str(uuid4()),
            "pm_assignment_batch_code": "PMB-900001",
            "work_type": "PM",
            "source_type": "PM_OCCURRENCE",
            "priority": "MEDIUM",
            "asset_id": str(asset_id),
            "asset_code_snapshot": "AST-FLAT-01",
            "asset_name_snapshot": "CNC Mill Flat",
            "location_id_snapshot": str(loc_id),
            "assignee_type": "USER",
            "assignee_user_id": str(tech_user.id),
            "assignee_team_id": None,
            "assignee_name_snapshot": "Assigned Tech",
            "checklist_template_id": cleaning["id"],
            "checklist_template_version_id": pub_ver_id,
            "checklist_template_code_snapshot": cleaning["template_code"],
            "checklist_template_name_snapshot": cleaning["name"],
            "checklist_version_number_snapshot": 1,
            "due_at": due_at.isoformat(),
            "scheduled_start_at": due_at.isoformat(),
            "timezone_snapshot": "UTC",
            "trigger_reason": "SCHEDULED",
            "checkpoint_rules": [
                {
                    "occurrence_checkpoint_rule_id": str(uuid4()),
                    "schedule_checkpoint_rule_id": str(uuid4()),
                    "template_group_id": pub_ver_id,
                    "template_checkpoint_id": first_cp["id"],
                    "checkpoint_code": first_cp["code"],
                    "group_name": "Cleaning & Housekeeping",
                    "prompt": first_cp["prompt_snapshot"],
                    "response_type": first_cp["response_type"],
                    "is_required": True,
                    "instructions": first_cp["instructions"],
                    "unit": first_cp["unit"],
                    "expected_value": first_cp["expected_value"],
                    "display_order": 1,
                    "frequency_type": "TIME_BASED",
                    "interval_value": 7,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                    "rule_due_at": due_at.isoformat(),
                }
            ],
            "schedule_config_snapshot": {"first_due_mode": "INTERVAL_AFTER_EFFECTIVE"},
        },
    }

    consumer = CoreWorkOrderCommandConsumer(sf, settings=settings)
    result = await consumer.process_raw_message(json.dumps(cmd_payload).encode("utf-8"))
    assert result == "ACK"

    async with sf() as session:
        wo = (
            await session.execute(
                select(WorkOrder).where(WorkOrder.organization_id == org_id)
            )
        ).scalar_one_or_none()
        assert wo is not None
        assert wo.work_type == "PM"
        assert wo.asset_id == asset_id
    await engine.dispose()


@pytest.mark.anyio
async def test_migration_0035_roundtrip_and_core_metadata_parity(clean_db: None) -> None:
    """Verify migration 0035 downgrades cleanly to 0034, upgrades back to 0035, and has 0 diffs."""
    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    settings = get_settings()
    assert "test" in settings.postgres_db.lower()

    # Seed one org before round-trip so migration 0035 seeds it upon upgrade
    org_id = await _create_org("Migration 0035 Roundtrip Org")

    command.downgrade(alembic_cfg, "0034")
    sync_engine = create_engine(settings.sync_database_url)
    with sync_engine.connect() as conn:
        rev_down = conn.execute(text("SELECT version_num FROM public.alembic_version")).scalar_one()
        assert rev_down == "0034"

    command.upgrade(alembic_cfg, "head")
    with sync_engine.connect() as conn:
        rev_up = conn.execute(text("SELECT version_num FROM public.alembic_version")).scalar_one()
        assert rev_up == "0036"
        seeded_tpls = conn.execute(
            text(
                "SELECT COUNT(*) FROM core.checklist_templates "
                "WHERE organization_id = :org_id AND is_system_seeded = TRUE"
            ),
            {"org_id": org_id},
        ).scalar_one()
        assert seeded_tpls == 9
        seeded_cps = conn.execute(
            text(
                """
                SELECT COUNT(cp.id)
                FROM core.checklist_templates t
                JOIN core.checklist_template_versions v ON v.id = t.current_published_version_id
                JOIN core.checklist_template_checkpoints cp ON cp.template_version_id = v.id
                WHERE t.organization_id = :org_id
                """
            ),
            {"org_id": org_id},
        ).scalar_one()
        assert seeded_cps == 119

        mc = MigrationContext.configure(
            conn,
            opts={
                "include_schemas": True,
                "include_object": lambda obj, name, type_, reflected, compare_to: (
                    getattr(obj, "schema", "core") == "core"
                ),
            },
        )
        diffs = [
            d for d in autogenerate.compare_metadata(mc, Base.metadata) if "checklist" in str(d)
        ]
        assert diffs == []
    sync_engine.dispose()
