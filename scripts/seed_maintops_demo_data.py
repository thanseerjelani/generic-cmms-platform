"""Idempotent MaintOps Development Database Seeding Script (MAINTOPS-DEMO-SEED-V1).

Usage:
  python scripts/seed_maintops_demo_data.py --dry-run
  python scripts/seed_maintops_demo_data.py --apply
  python scripts/seed_maintops_demo_data.py --verify
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "main-backend"))

from app.core.config import get_settings  # noqa: E402
from app.core.security import encode_access_token  # noqa: E402

MARKER = "MAINTOPS-DEMO-SEED-V1"
GATEWAY_BASE = "http://127.0.0.1:8080/api/v1"
ACME_ORG_ID = UUID("04b8c97f-b257-4119-bb3d-fe4e77f62d81")

ADMIN_ID = UUID("d5cce942-fb07-46bd-8063-f0f487453f29")  # Harshith
MANAGER_ID = UUID("40a90b10-d71a-4ce5-a821-f0964a3e9c13")  # Marcus Vance
TECH_A_ID = UUID("ee509fa0-a214-4284-b1ea-933903b91981")  # Thanseer
TECH_B_ID = UUID("9783f726-fafd-4312-ae51-b1ed37d3962a")  # Abhishek

TEAM_SHARED_ID = UUID("36e333d3-7f7a-4cef-af6f-994f7068e8ce")  # 101 Manufacturing (A & B)
TEAM_B_ONLY_ID = UUID("0a0c068c-9cd6-4879-b30f-ffd665eef257")  # 02 Maint (B only)

MINIMAL_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
)
MINIMAL_PDF = (
    b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
)


def _make_minimal_mp4() -> bytes:
    ftyp = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isomiso2"
    moov = b"\x00\x00\x00\x08moov"
    return ftyp + moov


MINIMAL_MP4 = _make_minimal_mp4()


def _headers_for(user_id: UUID) -> dict[str, str]:
    settings = get_settings()
    token = encode_access_token(user_id, settings)
    return {"Authorization": f"Bearer {token}"}


async def _load_db_inventory() -> dict[str, Any]:
    s = get_settings()
    if s.postgres_db != "generic_cmms_v1":
        raise RuntimeError(
            f"Refusing to run against unexpected database '{s.postgres_db}'. Expected 'generic_cmms_v1'."
        )
    engine = create_async_engine(s.async_database_url)
    async with engine.connect() as conn:
        assets = (
            await conn.execute(
                text(
                    """
                    SELECT id, asset_code, name, location_id
                    FROM core.assets
                    WHERE organization_id = :org_id AND status = 'ACTIVE'
                    ORDER BY asset_code
                    """
                ),
                {"org_id": ACME_ORG_ID},
            )
        ).all()
        checklists = (
            await conn.execute(
                text(
                    """
                    SELECT ct.id, ct.template_code, ct.name, ct.current_published_version_id
                    FROM core.checklist_templates ct
                    WHERE ct.organization_id = :org_id
                      AND ct.is_active = true
                      AND ct.current_published_version_id IS NOT NULL
                    ORDER BY ct.template_code
                    """
                ),
                {"org_id": ACME_ORG_ID},
            )
        ).all()
        checkpoints_by_ver: dict[str, list[dict[str, Any]]] = {}
        for _, _, _, ver_id in checklists:
            cps = (
                await conn.execute(
                    text(
                        """
                        SELECT id, code, prompt_snapshot, response_type, is_required
                        FROM core.checklist_template_checkpoints
                        WHERE template_version_id = :vid
                        ORDER BY display_order, code
                        """
                    ),
                    {"vid": ver_id},
                )
            ).all()
            checkpoints_by_ver[str(ver_id)] = [
                {
                    "id": str(r[0]),
                    "code": r[1],
                    "prompt": r[2],
                    "response_type": r[3],
                    "is_required": r[4],
                }
                for r in cps
            ]
    await engine.dispose()
    return {
        "assets": [
            {"id": str(r[0]), "code": r[1], "name": r[2], "location_id": str(r[3]) if r[3] else None}
            for r in assets
        ],
        "checklists": [
            {"id": str(r[0]), "code": r[1], "name": r[2], "version_id": str(r[3])}
            for r in checklists
        ],
        "checkpoints_by_ver": checkpoints_by_ver,
    }


def _ensure_demo_checklist(client: httpx.Client, admin_hdr: dict[str, str]) -> dict[str, Any]:
    demo_name = f"{MARKER}: Precision Telemetry & Multi-Type Checks"
    res = client.get(
        f"{GATEWAY_BASE}/checklist-templates",
        params={"search": MARKER, "page_size": 50},
        headers=admin_hdr,
    )
    res.raise_for_status()
    for item in res.json().get("items", []):
        if item["name"] == demo_name and item.get("current_published_version_id"):
            det = client.get(
                f"{GATEWAY_BASE}/checklist-templates/{item['id']}",
                headers=admin_hdr,
            )
            det.raise_for_status()
            d = det.json()
            return {
                "id": d["id"],
                "code": d["template_code"],
                "name": d["name"],
                "version_id": d["current_published_version_id"],
                "checkpoints": d["current_version"]["checkpoints"],
                "reused": True,
            }

    create_res = client.post(
        f"{GATEWAY_BASE}/checklist-templates",
        headers=admin_hdr,
        json={
            "name": demo_name,
            "description": f"{MARKER} multi-type checklist (BOOLEAN, NUMERIC, TEXT)",
            "checkpoints": [
                {
                    "code": "DEMO-BOOL-01",
                    "prompt_snapshot": "Verify emergency stop circuit and safety interlock",
                    "response_type": "BOOLEAN",
                    "is_required": True,
                    "expected_value": "true",
                },
                {
                    "code": "DEMO-NUM-01",
                    "prompt_snapshot": "Measure spindle bearing temperature",
                    "response_type": "NUMERIC",
                    "is_required": True,
                    "unit": "C",
                    "expected_value": "45",
                },
                {
                    "code": "DEMO-TXT-01",
                    "prompt_snapshot": "Record abnormal vibration or noise observations",
                    "response_type": "TEXT",
                    "is_required": False,
                },
            ],
        },
    )
    create_res.raise_for_status()
    created = create_res.json()
    ver_id = created["current_version"]["id"]
    pub_res = client.post(
        f"{GATEWAY_BASE}/checklist-template-versions/{ver_id}/publish",
        headers=admin_hdr,
    )
    pub_res.raise_for_status()
    det = client.get(f"{GATEWAY_BASE}/checklist-templates/{created['id']}", headers=admin_hdr)
    det.raise_for_status()
    d = det.json()
    return {
        "id": d["id"],
        "code": d["template_code"],
        "name": d["name"],
        "version_id": d["current_published_version_id"],
        "checkpoints": d["current_version"]["checkpoints"],
        "reused": False,
    }


def _find_existing_batches(client: httpx.Client, admin_hdr: dict[str, str]) -> dict[str, dict[str, Any]]:
    res = client.get(
        f"{GATEWAY_BASE}/pm/assignments",
        params={"search": MARKER, "page_size": 100},
        headers=admin_hdr,
    )
    res.raise_for_status()
    return {item["name"]: item for item in res.json().get("items", []) if item.get("name")}


def _create_and_activate_batch(
    client: httpx.Client,
    admin_hdr: dict[str, str],
    existing: dict[str, dict[str, Any]],
    *,
    name: str,
    description: str,
    version_ids: list[str],
    assignee_type: str,
    assignee_user_id: str | None,
    assignee_team_id: str | None,
    effective_start_date: date,
    first_due_mode: str,
    asset_ids: list[str],
    checkpoint_rules: list[dict[str, Any]],
    pause_after: bool = False,
) -> dict[str, Any]:
    if name in existing:
        det = client.get(
            f"{GATEWAY_BASE}/pm/assignments/{existing[name]['id']}",
            headers=admin_hdr,
        )
        det.raise_for_status()
        return {"batch": det.json(), "reused": True}

    payload: dict[str, Any] = {
        "name": name,
        "description": description,
        "checklist_template_version_ids": version_ids,
        "assignee_type": assignee_type,
        "assignee_user_id": assignee_user_id,
        "assignee_team_id": assignee_team_id,
        "effective_start_date": effective_start_date.isoformat(),
        "first_due_mode": first_due_mode,
        "asset_ids": asset_ids,
        "checkpoint_rules": checkpoint_rules,
    }
    cr = client.post(f"{GATEWAY_BASE}/pm/assignments", headers=admin_hdr, json=payload)
    if cr.status_code >= 400:
        raise RuntimeError(f"POST /pm/assignments {cr.status_code}: {cr.text}")
    batch = cr.json()
    act = client.post(
        f"{GATEWAY_BASE}/pm/assignments/{batch['id']}/activate",
        headers=admin_hdr,
        json={},
    )
    if act.status_code >= 400:
        raise RuntimeError(f"POST /pm/assignments/{batch['id']}/activate {act.status_code}: {act.text}")
    if pause_after:
        p = client.post(
            f"{GATEWAY_BASE}/pm/assignments/{batch['id']}/pause",
            headers=admin_hdr,
            json={"reason": f"{MARKER} paused schedule demonstration"},
        )
        p.raise_for_status()
    det = client.get(f"{GATEWAY_BASE}/pm/assignments/{batch['id']}", headers=admin_hdr)
    det.raise_for_status()
    return {"batch": det.json(), "reused": False}


def _wait_for_batch_work_orders(
    client: httpx.Client,
    wo_hdr: dict[str, str],
    batch_id: str,
    expected_count: int,
    timeout_s: float = 45.0,
) -> list[dict[str, Any]]:
    admin_hdr = _headers_for(ADMIN_ID)
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        occs_res = client.get(
            f"{GATEWAY_BASE}/pm/occurrences",
            params={"assignment_batch_id": batch_id, "page_size": 50},
            headers=admin_hdr,
        )
        occs_res.raise_for_status()
        items = occs_res.json().get("items", [])
        wo_ids = [o["work_order_id"] for o in items if o.get("work_order_id")]
        if len(wo_ids) >= expected_count:
            wos = []
            for wid in wo_ids:
                wr = client.get(f"{GATEWAY_BASE}/work-orders/{wid}", headers=wo_hdr)
                wr.raise_for_status()
                wos.append(wr.json())
            return wos
        time.sleep(2.0)
    raise TimeoutError(
        f"Timed out waiting for {expected_count} generated Work Orders for batch {batch_id}"
    )


def _start_wo(client: httpx.Client, actor_hdr: dict[str, str], mgr_hdr: dict[str, str], wo: dict[str, Any]) -> None:
    wo_id = wo["id"]
    if wo["status"] not in ("OPEN", "ASSIGNED"):
        return
    st = client.post(f"{GATEWAY_BASE}/work-orders/{wo_id}/start", headers=actor_hdr, json={})
    if st.status_code == 409:
        ap = client.post(f"{GATEWAY_BASE}/work-orders/{wo_id}/approve", headers=mgr_hdr, json={"notes": f"{MARKER} approved"})
        if ap.status_code >= 400:
            raise RuntimeError(f"POST /approve {ap.status_code}: {ap.text}")
        st = client.post(f"{GATEWAY_BASE}/work-orders/{wo_id}/start", headers=actor_hdr, json={})
    if st.status_code >= 400:
        raise RuntimeError(f"POST /start {st.status_code}: {st.text}")


def _complete_wo(
    client: httpx.Client,
    actor_hdr: dict[str, str],
    mgr_hdr: dict[str, str],
    wo: dict[str, Any],
    *,
    bool_val: bool,
    num_val: str | None,
    text_val: str | None,
    remarks: str,
    upload_photo: bool = False,
    upload_pdf: bool = False,
    upload_mp4: bool = False,
) -> dict[str, Any]:
    wo_id = wo["id"]
    _start_wo(client, actor_hdr, mgr_hdr, wo)

    rules = wo["checklist"]["checkpoint_rules_snapshot"]
    resp_items = []
    for r in rules:
        item: dict[str, Any] = {
            "checklist_template_version_id": r["checklist_template_version_id"],
            "template_checkpoint_id": r["template_checkpoint_id"],
            "remarks": remarks,
        }
        if r["response_type"] == "BOOLEAN":
            item["boolean_value"] = bool_val
        elif r["response_type"] == "NUMERIC":
            item["numeric_value"] = num_val if num_val is not None else "42.0"
        else:
            item["text_value"] = text_val if text_val is not None else "Verified OK"
        resp_items.append(item)

    if resp_items:
        sv = client.put(
            f"{GATEWAY_BASE}/work-orders/{wo_id}/execution/responses",
            headers=actor_hdr,
            json={"responses": resp_items},
        )
        sv.raise_for_status()

    first_rule = rules[0]
    if upload_photo:
        up = client.post(
            f"{GATEWAY_BASE}/work-orders/{wo_id}/execution/evidence",
            headers=actor_hdr,
            data={
                "checklist_template_version_id": first_rule["checklist_template_version_id"],
                "template_checkpoint_id": first_rule["template_checkpoint_id"],
                "evidence_type": "PHOTO",
            },
            files={"file": ("demo-inspection.png", MINIMAL_PNG, "image/png")},
        )
        up.raise_for_status()

    if upload_pdf and len(rules) > 1:
        r2 = rules[1]
        up_pdf = client.post(
            f"{GATEWAY_BASE}/work-orders/{wo_id}/execution/evidence",
            headers=actor_hdr,
            data={
                "checklist_template_version_id": r2["checklist_template_version_id"],
                "template_checkpoint_id": r2["template_checkpoint_id"],
                "evidence_type": "DOCUMENT",
            },
            files={"file": ("calibration-report.pdf", MINIMAL_PDF, "application/pdf")},
        )
        up_pdf.raise_for_status()

    if upload_mp4 and len(rules) > 2:
        r3 = rules[2]
        up_mp4 = client.post(
            f"{GATEWAY_BASE}/work-orders/{wo_id}/execution/evidence",
            headers=actor_hdr,
            data={
                "checklist_template_version_id": r3["checklist_template_version_id"],
                "template_checkpoint_id": r3["template_checkpoint_id"],
                "evidence_type": "VIDEO",
            },
            files={"file": ("spindle-run.mp4", MINIMAL_MP4, "video/mp4")},
        )
        up_mp4.raise_for_status()

    sub = client.post(
        f"{GATEWAY_BASE}/work-orders/{wo_id}/execution/submit",
        headers=actor_hdr,
        json={"notes": f"{MARKER} completed via execution API"},
    )
    sub.raise_for_status()
    return sub.json()


def build_plan(inv: dict[str, Any]) -> dict[str, Any]:
    assets = [a for a in inv["assets"] if a["code"].startswith("ASSET-")]
    return {
        "marker": MARKER,
        "org_id": str(ACME_ORG_ID),
        "tech_a": {"id": str(TECH_A_ID), "name": "Thanseer"},
        "tech_b": {"id": str(TECH_B_ID), "name": "Abhishek"},
        "team_shared": {"id": str(TEAM_SHARED_ID), "name": "101 Manufacturing"},
        "team_b_only": {"id": str(TEAM_B_ONLY_ID), "name": "02 Maint"},
        "selected_assets": assets[:15],
        "batches": [
            f"{MARKER}-B1: Direct Tech A Multi-Checklist (2 assets, IMMEDIATE)",
            f"{MARKER}-B2: Direct Tech A Single-Checklist (2 assets, IMMEDIATE)",
            f"{MARKER}-B3: Team 101 Manufacturing Multi-Checklist (3 assets, IMMEDIATE)",
            f"{MARKER}-B4: Direct Tech B Single-Checklist (2 assets, IMMEDIATE)",
            f"{MARKER}-B5: Team 02 Maint (B only) Single-Checklist (1 asset, IMMEDIATE)",
            f"{MARKER}-B6: Upcoming Tech A MONTH/YEAR (2 assets, INTERVAL_AFTER_EFFECTIVE)",
            f"{MARKER}-B7: Paused Tech A Schedule (1 asset, INTERVAL_AFTER_EFFECTIVE -> PAUSED)",
            f"{MARKER}-B8: Cancelled & Skipped Occurrence Tech A (2 assets, IMMEDIATE)",
        ],
    }


def apply_seed(inv: dict[str, Any]) -> dict[str, Any]:
    admin_hdr = _headers_for(ADMIN_ID)
    mgr_hdr = _headers_for(MANAGER_ID)
    tech_a_hdr = _headers_for(TECH_A_ID)
    tech_b_hdr = _headers_for(TECH_B_ID)

    today = date.today()
    assets = [a for a in inv["assets"] if a["code"].startswith("ASSET-")]
    assert len(assets) >= 15, f"Expected at least 15 ASSET-* machines, found {len(assets)}"
    cl_by_code = {c["code"]: c for c in inv["checklists"]}

    with httpx.Client(timeout=30.0) as client:
        demo_cl = _ensure_demo_checklist(client, admin_hdr)
        existing_batches = _find_existing_batches(client, admin_hdr)

        demo_cps = sorted(demo_cl["checkpoints"], key=lambda x: x["display_order"])
        chk02 = cl_by_code["CHK-000002"]
        chk03 = cl_by_code["CHK-000003"]
        chk05 = cl_by_code["CHK-000005"]
        chk06 = cl_by_code["CHK-000006"]
        chk07 = cl_by_code["CHK-000007"]
        chk08 = cl_by_code["CHK-000008"]
        chk09 = cl_by_code["CHK-000009"]
        chk10 = cl_by_code["CHK-000010"]

        cps02 = inv["checkpoints_by_ver"][chk02["version_id"]]
        cps03 = inv["checkpoints_by_ver"][chk03["version_id"]]
        cps05 = inv["checkpoints_by_ver"][chk05["version_id"]]
        cps06 = inv["checkpoints_by_ver"][chk06["version_id"]]
        cps07 = inv["checkpoints_by_ver"][chk07["version_id"]]
        cps08 = inv["checkpoints_by_ver"][chk08["version_id"]]
        cps09 = inv["checkpoints_by_ver"][chk09["version_id"]]
        cps10 = inv["checkpoints_by_ver"][chk10["version_id"]]

        # Batch 1: Direct Tech A Multi-Checklist (ASSET-000002, ASSET-000003)
        b1 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B1",
            description=f"{MARKER} Direct Tech A multi-checklist (Cleaning + Telemetry)",
            version_ids=[demo_cl["version_id"], chk02["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_A_ID),
            assignee_team_id=None,
            effective_start_date=today - timedelta(days=2),
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[1]["id"], assets[2]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": demo_cl["version_id"],
                    "template_checkpoint_id": demo_cps[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "REQUIRED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
                {
                    "checklist_template_version_id": demo_cl["version_id"],
                    "template_checkpoint_id": demo_cps[1]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "WEEK",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "OPTIONAL",
                },
                {
                    "checklist_template_version_id": demo_cl["version_id"],
                    "template_checkpoint_id": demo_cps[2]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "WEEK",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "OPTIONAL",
                    "document_evidence_policy": "DISABLED",
                },
                {
                    "checklist_template_version_id": chk02["version_id"],
                    "template_checkpoint_id": cps02[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
            ],
        )

        # Batch 2: Direct Tech A Single-Checklist (ASSET-000004, ASSET-000005)
        b2 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B2",
            description=f"{MARKER} Direct Tech A lubrication checks",
            version_ids=[chk03["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_A_ID),
            assignee_team_id=None,
            effective_start_date=today - timedelta(days=1),
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[3]["id"], assets[4]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk03["version_id"],
                    "template_checkpoint_id": cps03[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 7,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "OPTIONAL",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
        )

        # Batch 3: Team 101 Manufacturing Multi-Checklist (ASSET-000006, 07, 08)
        b3 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B3",
            description=f"{MARKER} Shared Team 101 Manufacturing multi-checklist",
            version_ids=[chk08["version_id"], demo_cl["version_id"]],
            assignee_type="TEAM",
            assignee_user_id=None,
            assignee_team_id=str(TEAM_SHARED_ID),
            effective_start_date=today,
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[5]["id"], assets[6]["id"], assets[7]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk08["version_id"],
                    "template_checkpoint_id": cps08[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 2,
                    "interval_unit": "WEEK",
                    "photo_evidence_policy": "REQUIRED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
                {
                    "checklist_template_version_id": demo_cl["version_id"],
                    "template_checkpoint_id": demo_cps[1]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 2,
                    "interval_unit": "WEEK",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
            ],
        )

        # Batch 4: Direct Tech B (ASSET-000009, ASSET-000010)
        b4 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B4",
            description=f"{MARKER} Direct Tech B electrical checks",
            version_ids=[chk09["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_B_ID),
            assignee_team_id=None,
            effective_start_date=today,
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[8]["id"], assets[9]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk09["version_id"],
                    "template_checkpoint_id": cps09[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 3,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
        )

        # Batch 5: Team 02 Maint (Tech B only) (ASSET-000011)
        b5 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B5",
            description=f"{MARKER} Team 02 Maint (Tech B only) filtration checks",
            version_ids=[chk05["version_id"]],
            assignee_type="TEAM",
            assignee_user_id=None,
            assignee_team_id=str(TEAM_B_ONLY_ID),
            effective_start_date=today,
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[10]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk05["version_id"],
                    "template_checkpoint_id": cps05[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "WEEK",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
        )

        # Batch 6: Upcoming Future Schedules Tech A (MONTH & YEAR) (ASSET-000012, ASSET-000013)
        b6 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B6",
            description=f"{MARKER} Upcoming monthly & yearly PM schedules for Tech A",
            version_ids=[chk06["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_A_ID),
            assignee_team_id=None,
            effective_start_date=today,
            first_due_mode="INTERVAL_AFTER_EFFECTIVE",
            asset_ids=[assets[11]["id"], assets[12]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk06["version_id"],
                    "template_checkpoint_id": cps06[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "MONTH",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
                {
                    "checklist_template_version_id": chk06["version_id"],
                    "template_checkpoint_id": cps06[1]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "YEAR",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                },
            ],
        )

        # Batch 7: Paused Schedule Tech A (ASSET-000014)
        b7 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B7",
            description=f"{MARKER} Paused alignment schedule for Tech A",
            version_ids=[chk07["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_A_ID),
            assignee_team_id=None,
            effective_start_date=today,
            first_due_mode="INTERVAL_AFTER_EFFECTIVE",
            asset_ids=[assets[13]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk07["version_id"],
                    "template_checkpoint_id": cps07[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 1,
                    "interval_unit": "MONTH",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
            pause_after=True,
        )

        # Batch 8: Cancelled & Skipped Occurrence Tech A (ASSET-000015, ASSET-000016)
        b8 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B8",
            description=f"{MARKER} Cancelled WO and Skipped occurrence scenarios",
            version_ids=[chk10["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_A_ID),
            assignee_team_id=None,
            effective_start_date=today,
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[14]["id"], assets[15]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk10["version_id"],
                    "template_checkpoint_id": cps10[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 5,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
        )

        # Batch 9: Extra Direct Tech B (ASSET-000017) so Abhishek has both ASSIGNED and IN_PROGRESS
        b9 = _create_and_activate_batch(
            client,
            admin_hdr,
            existing_batches,
            name=f"{MARKER}-B9",
            description=f"{MARKER} Direct Tech B additional schedule",
            version_ids=[chk09["version_id"]],
            assignee_type="TECHNICIAN",
            assignee_user_id=str(TECH_B_ID),
            assignee_team_id=None,
            effective_start_date=today,
            first_due_mode="IMMEDIATE",
            asset_ids=[assets[16]["id"]],
            checkpoint_rules=[
                {
                    "checklist_template_version_id": chk09["version_id"],
                    "template_checkpoint_id": cps09[0]["id"],
                    "frequency_type": "TIME_BASED",
                    "interval_value": 5,
                    "interval_unit": "DAY",
                    "photo_evidence_policy": "DISABLED",
                    "video_evidence_policy": "DISABLED",
                    "document_evidence_policy": "DISABLED",
                }
            ],
        )

        # Wait for evaluator + RabbitMQ + Core WO consumer to generate WOs for immediate batches
        wos_b1 = _wait_for_batch_work_orders(client, mgr_hdr, b1["batch"]["id"], 2)
        wos_b2 = _wait_for_batch_work_orders(client, mgr_hdr, b2["batch"]["id"], 2)
        wos_b3 = _wait_for_batch_work_orders(client, mgr_hdr, b3["batch"]["id"], 3)
        wos_b4 = _wait_for_batch_work_orders(client, mgr_hdr, b4["batch"]["id"], 2)
        wos_b5 = _wait_for_batch_work_orders(client, mgr_hdr, b5["batch"]["id"], 1)
        wos_b8 = _wait_for_batch_work_orders(client, mgr_hdr, b8["batch"]["id"], 2)
        wos_b9 = _wait_for_batch_work_orders(client, mgr_hdr, b9["batch"]["id"], 1)

        # Drive Work Order states idempotently
        wos_b1.sort(key=lambda w: w["asset_id"])
        if wos_b1[0]["status"] not in ("COMPLETED", "CLOSED"):
            _complete_wo(
                client,
                tech_a_hdr,
                mgr_hdr,
                wos_b1[0],
                bool_val=False,
                num_val="43.8",
                text_val="Minor belt hum noted during run",
                remarks=f"{MARKER} Tech A multi-checklist submission",
                upload_photo=True,
                upload_pdf=True,
                upload_mp4=True,
            )
            cl = client.post(
                f"{GATEWAY_BASE}/work-orders/{wos_b1[0]['id']}/close",
                headers=mgr_hdr,
                json={"notes": f"{MARKER} closed after review"},
            )
            cl.raise_for_status()
        if wos_b1[1]["status"] in ("OPEN", "ASSIGNED"):
            _start_wo(client, tech_a_hdr, mgr_hdr, wos_b1[1])
            # Save partial draft (missing required photo -> incomplete execution)
            r0 = wos_b1[1]["checklist"]["checkpoint_rules_snapshot"][0]
            client.put(
                f"{GATEWAY_BASE}/work-orders/{wos_b1[1]['id']}/execution/responses",
                headers=tech_a_hdr,
                json={
                    "responses": [
                        {
                            "checklist_template_version_id": r0["checklist_template_version_id"],
                            "template_checkpoint_id": r0["template_checkpoint_id"],
                            "boolean_value": True,
                            "remarks": f"{MARKER} draft saved awaiting photo",
                        }
                    ]
                },
            ).raise_for_status()

        wos_b2.sort(key=lambda w: w["asset_id"])
        if wos_b2[0]["status"] not in ("COMPLETED", "CLOSED"):
            _complete_wo(
                client,
                tech_a_hdr,
                mgr_hdr,
                wos_b2[0],
                bool_val=True,
                num_val=None,
                text_val=None,
                remarks=f"{MARKER} Tech A lubrication completed",
                upload_photo=True,
            )
        if wos_b2[1]["status"] in ("OPEN", "ASSIGNED"):
            _start_wo(client, tech_a_hdr, mgr_hdr, wos_b2[1])
            client.post(
                f"{GATEWAY_BASE}/work-orders/{wos_b2[1]['id']}/hold",
                headers=tech_a_hdr,
                json={"reason": f"{MARKER} awaiting spare seal"},
            ).raise_for_status()

        wos_b3.sort(key=lambda w: w["asset_id"])
        if wos_b3[0]["status"] not in ("COMPLETED", "CLOSED"):
            _complete_wo(
                client,
                tech_a_hdr,
                mgr_hdr,
                wos_b3[0],
                bool_val=True,
                num_val="41.2",
                text_val="Team 101 work completed by Thanseer",
                remarks=f"{MARKER} Team WO submitted by Tech A",
                upload_photo=True,
            )
        if wos_b3[1]["status"] not in ("COMPLETED", "CLOSED"):
            _complete_wo(
                client,
                tech_b_hdr,
                mgr_hdr,
                wos_b3[1],
                bool_val=False,
                num_val="47.5",
                text_val="Team 101 work completed by Abhishek",
                remarks=f"{MARKER} Team WO submitted by Tech B",
                upload_photo=True,
            )

        wos_b4.sort(key=lambda w: w["asset_id"])
        if wos_b4[0]["status"] not in ("COMPLETED", "CLOSED"):
            _complete_wo(
                client,
                tech_b_hdr,
                mgr_hdr,
                wos_b4[0],
                bool_val=True,
                num_val=None,
                text_val=None,
                remarks=f"{MARKER} Direct Tech B submission",
            )
        if wos_b4[1]["status"] in ("OPEN", "ASSIGNED"):
            _start_wo(client, tech_b_hdr, mgr_hdr, wos_b4[1])
            r0 = wos_b4[1]["checklist"]["checkpoint_rules_snapshot"][0]
            client.put(
                f"{GATEWAY_BASE}/work-orders/{wos_b4[1]['id']}/execution/responses",
                headers=tech_b_hdr,
                json={
                    "responses": [
                        {
                            "checklist_template_version_id": r0["checklist_template_version_id"],
                            "template_checkpoint_id": r0["template_checkpoint_id"],
                            "boolean_value": True,
                            "remarks": f"{MARKER} Abhishek in-progress draft",
                        }
                    ]
                },
            ).raise_for_status()

        if wos_b5[0]["status"] in ("OPEN", "ASSIGNED"):
            _start_wo(client, tech_b_hdr, mgr_hdr, wos_b5[0])

        wos_b8.sort(key=lambda w: w["asset_id"])
        if wos_b8[0]["status"] != "CANCELLED":
            client.post(
                f"{GATEWAY_BASE}/work-orders/{wos_b8[0]['id']}/cancel",
                headers=mgr_hdr,
                json={"reason": f"{MARKER} machine out of service"},
            ).raise_for_status()
        if wos_b8[1]["status"] != "CANCELLED":
            client.post(
                f"{GATEWAY_BASE}/work-orders/{wos_b8[1]['id']}/cancel",
                headers=mgr_hdr,
                json={"reason": f"{MARKER} cancelled prior to skip"},
            ).raise_for_status()
            occ_id = wos_b8[1]["origin"]["pm_occurrence_id"]
            # Wait briefly if needed, then skip occurrence
            skip_res = client.post(
                f"{GATEWAY_BASE}/pm/occurrences/{occ_id}/skip",
                headers=admin_hdr,
                json={"reason": f"{MARKER} planner skipped cycle"},
            )
            if skip_res.status_code >= 400:
                print("NOTE skip_res:", skip_res.status_code, skip_res.text)

        return {
            "demo_checklist": demo_cl,
            "batches": [b1["batch"], b2["batch"], b3["batch"], b4["batch"], b5["batch"], b6["batch"], b7["batch"], b8["batch"], b9["batch"]],
            "work_order_ids": [w["id"] for w in (wos_b1 + wos_b2 + wos_b3 + wos_b4 + wos_b5 + wos_b8 + wos_b9)],
        }


def verify_seed() -> dict[str, Any]:
    admin_hdr = _headers_for(ADMIN_ID)
    mgr_hdr = _headers_for(MANAGER_ID)
    tech_a_hdr = _headers_for(TECH_A_ID)
    tech_b_hdr = _headers_for(TECH_B_ID)
    today = date.today()
    from_at = datetime.combine(today - timedelta(days=7), datetime.min.time(), tzinfo=timezone.utc).isoformat()
    to_at = datetime.combine(today + timedelta(days=45), datetime.max.time(), tzinfo=timezone.utc).isoformat()

    with httpx.Client(timeout=30.0) as client:
        mgr_wos = client.get(f"{GATEWAY_BASE}/work-orders", params={"page_size": 100}, headers=mgr_hdr).json()
        tech_a_wos = client.get(f"{GATEWAY_BASE}/work-orders", params={"page_size": 100}, headers=tech_a_hdr).json()
        tech_b_wos = client.get(f"{GATEWAY_BASE}/work-orders", params={"page_size": 100}, headers=tech_b_hdr).json()

        tech_a_team_wos = client.get(
            f"{GATEWAY_BASE}/work-orders",
            params={"assignee_type": "TEAM", "page_size": 100},
            headers=tech_a_hdr,
        )

        admin_scheds = client.get(f"{GATEWAY_BASE}/pm/schedules", params={"page_size": 100}, headers=admin_hdr).json()
        tech_a_scheds = client.get(f"{GATEWAY_BASE}/pm/schedules", params={"page_size": 100}, headers=tech_a_hdr).json()
        tech_b_scheds = client.get(f"{GATEWAY_BASE}/pm/schedules", params={"page_size": 100}, headers=tech_b_hdr).json()

        cal = client.get(
            f"{GATEWAY_BASE}/pm/calendar",
            params={"from_at": from_at, "to_at": to_at, "page_size": 200},
            headers=admin_hdr,
        ).json()
        today_sum = client.get(f"{GATEWAY_BASE}/pm/assignments/today-summary", headers=admin_hdr).json()

        subs_probe = client.get(f"{GATEWAY_BASE}/work-orders/submissions", headers=mgr_hdr)

        return {
            "manager_wo_total": mgr_wos["total"],
            "tech_a_wo_total": tech_a_wos["total"],
            "tech_b_wo_total": tech_b_wos["total"],
            "tech_a_team_filter_status": tech_a_team_wos.status_code,
            "admin_schedule_total": admin_scheds["total"],
            "tech_a_schedule_total": tech_a_scheds["total"],
            "tech_b_schedule_total": tech_b_scheds["total"],
            "calendar_items": cal["total"],
            "today_summary_machines": len(today_sum.get("machines", [])),
            "gateway_submissions_status": subs_probe.status_code,
        }


def main() -> None:
    parser = argparse.ArgumentParser(description="MaintOps Demo Data Seeder")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()

    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    inv = asyncio.run(_load_db_inventory())

    if args.dry_run:
        print(json.dumps(build_plan(inv), indent=2))
    elif args.apply:
        res = apply_seed(inv)
        print(json.dumps(res, indent=2, default=str))
    elif args.verify:
        res = verify_seed()
        print(json.dumps(res, indent=2, default=str))
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
