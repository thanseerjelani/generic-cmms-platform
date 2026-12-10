"""Comprehensive Phase 1 Checklist API, RBAC, Org-Isolation & Migration tests on cmms_test.

Verifies:
1. Seeded 9 standard groups & 119 checkpoint library rows, search/group filtering,
   pagination, provenance, zero frequency columns, and idempotent re-seeding.
2. Template creation with unique server-generated CHK-000001 codes, org-scoped name
   uniqueness, and rejection of unknown/frequency/interval/Work Order fields.
3. Draft editing: metadata updates, add/remove/reorder groups, add/update/remove/reorder
   checkpoints with explicit BOOLEAN/NUMERIC/TEXT response types.
4. Publishing validation (reject empty template & empty group), atomic publish with
   deterministic SHA-256 content_hash, and strict published version immutability.
5. Creating a new draft version from a published version without mutating the source.
6. Version history, version preview, and two-version diff comparison (added, removed,
   reordered, modified groups/checkpoints including response-type changes).
7. Version and template retirement without hard-deleting historical published versions.
8. Audit logging in ``core.audit_logs`` across all mutating actions.
9. Organization isolation (cross-org access returns 404 without leaking existence).
10. Full RBAC matrix across ADMIN, MANAGER, SUPERVISOR, TECHNICIAN, and a custom role.
11. Migration ``0030`` downgrade -> upgrade round-trip on isolated ``cmms_test``.
"""

from __future__ import annotations

from pathlib import Path
from uuid import UUID, uuid4

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token
from app.modules.checklists.permissions import (
    ALL_PHASE1_CHECKLIST_PERMISSIONS,
    BUILTIN_ROLE_CHECKLIST_GRANTS,
)
from app.modules.identity.models import User


async def _create_org(name: str) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with session_factory() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code) "
                "VALUES (:id, :name, 'Manufacturing', 'IN');"
            ),
            {"id": org_id, "name": name},
        )
        await session.commit()
    await engine.dispose()
    return org_id


async def _create_user_with_builtin_role(
    email: str,
    org_id: UUID,
    role_code: str,
) -> tuple[User, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        user_id = uuid4()
        user_code = f"USR-{uuid4().hex[:6].upper()}"
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": org_id,
                "code": user_code,
                "email": email.lower(),
                "name": f"Checklist {role_code} User",
            },
        )
        role_id = (
            await session.execute(
                text(
                    "SELECT id FROM core.roles "
                    "WHERE code = :code AND is_system = TRUE AND organization_id IS NULL;"
                ),
                {"code": role_code},
            )
        ).scalar_one()
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
        user = (await session.execute(select(User).where(User.id == user_id))).scalar_one()
        token = encode_access_token(user.id, settings)
    await engine.dispose()
    return user, token


async def _create_user_with_custom_role(
    email: str,
    org_id: UUID,
    role_name: str,
    permission_codes: list[str],
) -> tuple[User, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        role_id = uuid4()
        role_code = f"CUSTOM_{uuid4().hex[:8].upper()}"
        await session.execute(
            text(
                """
                INSERT INTO core.roles (
                    id, organization_id, code, name, description, is_system, is_active,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :name, 'Custom checklist test role', FALSE, TRUE,
                    now(), now()
                );
                """
            ),
            {"id": role_id, "org_id": org_id, "code": role_code, "name": role_name},
        )
        for perm_code in permission_codes:
            await session.execute(
                text(
                    """
                    INSERT INTO core.role_permissions (role_id, permission_id)
                    SELECT :rid, p.id FROM core.permissions p WHERE p.code = :pcode;
                    """
                ),
                {"rid": role_id, "pcode": perm_code},
            )

        user_id = uuid4()
        user_code = f"USR-{uuid4().hex[:6].upper()}"
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, 'ACTIVE',
                    now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": org_id,
                "code": user_code,
                "email": email.lower(),
                "name": f"Custom {role_name} User",
            },
        )
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
        user = (await session.execute(select(User).where(User.id == user_id))).scalar_one()
        token = encode_access_token(user.id, settings)
    await engine.dispose()
    return user, token


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.anyio
async def test_catalogue_schema_seeded_counts_filtering_and_zero_frequency(
    real_db_client: AsyncClient,
) -> None:
    """Verify 6 core tables, zero frequency columns, exact 9 groups & 119 library rows."""
    org_id = await _create_org("Catalogue Verify Org")
    _, admin_token = await _create_user_with_builtin_role(
        "cat-admin@example.com", org_id, "ADMIN"
    )

    # DB schema verification: all 6 tables in core, zero frequency columns
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        tables = set(
            (
                await session.execute(
                    text(
                        """
                        SELECT table_name FROM information_schema.tables
                        WHERE table_schema = 'core'
                          AND table_name IN (
                            'checklist_group_catalog',
                            'checkpoint_library_items',
                            'checklist_templates',
                            'checklist_template_versions',
                            'checklist_template_groups',
                            'checklist_template_checkpoints'
                          );
                        """
                    )
                )
            ).scalars()
        )
        assert len(tables) == 6

        cols = (
            await session.execute(
                text(
                    """
                    SELECT table_name, column_name
                    FROM information_schema.columns
                    WHERE table_schema = 'core'
                      AND table_name IN (
                        'checklist_group_catalog',
                        'checkpoint_library_items',
                        'checklist_templates',
                        'checklist_template_versions',
                        'checklist_template_groups',
                        'checklist_template_checkpoints'
                      );
                    """
                )
            )
        ).all()
        for tbl, col in cols:
            assert "frequency" not in col.lower(), f"Unexpected frequency column {tbl}.{col}"
            assert "interval" not in col.lower(), f"Unexpected interval column {tbl}.{col}"
            assert "recurrence" not in col.lower(), f"Unexpected recurrence column {tbl}.{col}"

        # Idempotent re-insert check: ON CONFLICT DO NOTHING must not duplicate
        await session.execute(
            text(
                """
                INSERT INTO core.checklist_group_catalog (
                    code, name, display_order, is_system, is_active
                ) VALUES ('CLEANING_HOUSEKEEPING', 'Cleaning & Housekeeping', 1, TRUE, TRUE)
                ON CONFLICT (code) DO NOTHING;
                """
            )
        )
        await session.commit()
    await engine.dispose()

    # API: GET /api/v1/checklist-groups
    groups_res = await real_db_client.get(
        "/api/v1/checklist-groups", headers=_auth(admin_token)
    )
    assert groups_res.status_code == 200
    groups_data = groups_res.json()
    assert groups_data["total"] == 9
    assert len(groups_data["items"]) == 9
    assert sum(g["checkpoint_count"] for g in groups_data["items"]) == 119
    assert groups_data["items"][0]["name"] == "Cleaning & Housekeeping"
    assert groups_data["items"][8]["name"] == "Functional / General Condition Checks"

    # API: GET /api/v1/checkpoint-library (all 119)
    lib_res = await real_db_client.get(
        "/api/v1/checkpoint-library?page=1&page_size=200", headers=_auth(admin_token)
    )
    assert lib_res.status_code == 200
    lib_data = lib_res.json()
    assert lib_data["total"] == 119
    assert len(lib_data["items"]) == 119
    first_item = lib_data["items"][0]
    assert first_item["source_document"] == "Preventive_Maintenance_Checklists_Categorized.docx"
    assert first_item["source_pages"].startswith("Pages 4")
    assert "source_frequency_note" not in first_item
    assert "frequency" not in first_item

    # Filter by group_code and search
    filtered_res = await real_db_client.get(
        "/api/v1/checkpoint-library?group_code=MECHANICAL_INSPECTION_WEAR_REPLACEMENT&search=co-centre",
        headers=_auth(admin_token),
    )
    assert filtered_res.status_code == 200
    filtered_data = filtered_res.json()
    assert filtered_data["total"] == 1
    assert filtered_data["items"][0]["description"] == "Check co-centre chuck condition."
    assert filtered_data["items"][0]["source_pages"] == "Page 29"


@pytest.mark.anyio
async def test_template_full_lifecycle_immutability_diff_retire_and_audit(
    real_db_client: AsyncClient,
) -> None:
    """Test create, draft edit, validation, publish, immutability, v2 draft, diff, retire."""
    org_id = await _create_org("Lifecycle Manufacturing Org")
    _, manager_token = await _create_user_with_builtin_role(
        "pm-manager@example.com", org_id, "MANAGER"
    )

    # Fetch canonical groups & library items
    groups = (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(manager_token))
    ).json()["items"]
    g_clean = groups[0]
    g_lube = groups[1]
    g_hyd = groups[6]

    clean_items = (
        await real_db_client.get(
            f"/api/v1/checkpoint-library?group_id={g_clean['id']}",
            headers=_auth(manager_token),
        )
    ).json()["items"]
    lube_items = (
        await real_db_client.get(
            f"/api/v1/checkpoint-library?group_id={g_lube['id']}",
            headers=_auth(manager_token),
        )
    ).json()["items"]
    hyd_items = (
        await real_db_client.get(
            f"/api/v1/checkpoint-library?group_id={g_hyd['id']}",
            headers=_auth(manager_token),
        )
    ).json()["items"]

    # Reject forbidden frequency / template_code fields on create
    bad_freq = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "Bad Freq Template", "frequency": "MONTHLY"},
        headers=_auth(manager_token),
    )
    assert bad_freq.status_code == 422

    bad_code = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "Bad Code Template", "template_code": "CHK-999999"},
        headers=_auth(manager_token),
    )
    assert bad_code.status_code == 422

    # Create template 1 & template 2 -> unique sequential CHK-XXXXXX codes
    t1_res = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "CNC Machining Center PM", "description": "Standard PM template"},
        headers=_auth(manager_token),
    )
    assert t1_res.status_code == 201
    t1 = t1_res.json()
    assert t1["template_code"].startswith("CHK-")
    assert t1["version_count"] == 1
    assert t1["active_draft_version_number"] == 1
    assert t1["current_published_version_id"] is None
    v1_id = t1["active_draft_version_id"]

    # Case-insensitive duplicate name rejected with 409
    dup_res = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "  cnc machining center pm  "},
        headers=_auth(manager_token),
    )
    assert dup_res.status_code == 409

    t2_res = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "Surface Grinder PM"},
        headers=_auth(manager_token),
    )
    assert t2_res.status_code == 201
    assert t2_res.json()["template_code"] != t1["template_code"]

    # Reject publishing an empty draft (0 groups) -> 422
    empty_pub = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/publish",
        headers=_auth(manager_token),
    )
    assert empty_pub.status_code == 422

    # Update draft metadata
    meta_res = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}",
        json={
            "title": "CNC Machining Center PM Standard",
            "description": "Updated draft description",
            "change_summary": "Initial authoring",
        },
        headers=_auth(manager_token),
    )
    assert meta_res.status_code == 200
    assert meta_res.json()["title_snapshot"] == "CNC Machining Center PM Standard"

    # Add two groups to V1 draft
    add_g1 = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups",
        json={"group_catalog_id": g_clean["id"]},
        headers=_auth(manager_token),
    )
    assert add_g1.status_code == 201
    add_g2 = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups",
        json={"group_catalog_id": g_lube["id"]},
        headers=_auth(manager_token),
    )
    assert add_g2.status_code == 201
    v1_groups = add_g2.json()["groups"]
    assert [g["display_order"] for g in v1_groups] == [1, 2]
    tg_clean_id = v1_groups[0]["id"]
    tg_lube_id = v1_groups[1]["id"]

    # Duplicate group in same draft rejected with 409
    dup_g = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups",
        json={"group_catalog_id": g_clean["id"]},
        headers=_auth(manager_token),
    )
    assert dup_g.status_code == 409

    # Reorder groups [lube, clean] then back to [clean, lube]
    reorder_g = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/reorder",
        json={"group_ids": [tg_lube_id, tg_clean_id]},
        headers=_auth(manager_token),
    )
    assert reorder_g.status_code == 200
    assert [g["id"] for g in reorder_g.json()["groups"]] == [tg_lube_id, tg_clean_id]

    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/reorder",
        json={"group_ids": [tg_clean_id, tg_lube_id]},
        headers=_auth(manager_token),
    )

    # Reject publishing when groups have zero checkpoints -> 422
    empty_grp_pub = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/publish",
        headers=_auth(manager_token),
    )
    assert empty_grp_pub.status_code == 422

    # Reject missing or invalid response_type, and reject frequency field on checkpoint add
    no_rt = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}/checkpoints",
        json={"source_library_item_id": clean_items[0]["id"]},
        headers=_auth(manager_token),
    )
    assert no_rt.status_code == 422

    freq_cp = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}/checkpoints",
        json={
            "source_library_item_id": clean_items[0]["id"],
            "response_type": "BOOLEAN",
            "frequency": "WEEKLY",
        },
        headers=_auth(manager_token),
    )
    assert freq_cp.status_code == 422

    # Add 2 checkpoints to Cleaning group (BOOLEAN & TEXT) and 1 to Lubrication (BOOLEAN)
    cp1_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}/checkpoints",
        json={
            "source_library_item_id": clean_items[0]["id"],
            "response_type": "BOOLEAN",
            "is_required": True,
        },
        headers=_auth(manager_token),
    )
    assert cp1_res.status_code == 201

    cp2_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}/checkpoints",
        json={
            "source_library_item_id": clean_items[1]["id"],
            "response_type": "TEXT",
            "is_required": False,
            "instructions": "Note any debris",
        },
        headers=_auth(manager_token),
    )
    assert cp2_res.status_code == 201
    clean_cps = cp2_res.json()["groups"][0]["checkpoints"]
    assert [c["display_order"] for c in clean_cps] == [1, 2]

    # Reorder checkpoints in Cleaning group
    cp_reorder = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}/checkpoints/reorder",
        json={"checkpoint_ids": [clean_cps[1]["id"], clean_cps[0]["id"]]},
        headers=_auth(manager_token),
    )
    assert cp_reorder.status_code == 200
    assert [c["code"] for c in cp_reorder.json()["groups"][0]["checkpoints"]] == [
        clean_cps[1]["code"],
        clean_cps[0]["code"],
    ]

    # Add checkpoint to Lubrication group
    cp3_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_lube_id}/checkpoints",
        json={
            "source_library_item_id": lube_items[0]["id"],
            "response_type": "BOOLEAN",
            "is_required": True,
        },
        headers=_auth(manager_token),
    )
    assert cp3_res.status_code == 201

    # Retiring a DRAFT version must fail with 409
    retire_draft = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/retire",
        headers=_auth(manager_token),
    )
    assert retire_draft.status_code == 409

    # Publish V1
    pub_v1_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/publish",
        json={"change_summary": "Approved V1 baseline"},
        headers=_auth(manager_token),
    )
    assert pub_v1_res.status_code == 200
    v1_pub = pub_v1_res.json()
    assert v1_pub["state"] == "PUBLISHED"
    assert v1_pub["published_at"] is not None
    assert v1_pub["content_hash"] is not None
    assert len(v1_pub["content_hash"]) == 64

    # Preview published V1
    preview_res = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v1_id}/preview",
        headers=_auth(manager_token),
    )
    assert preview_res.status_code == 200
    preview = preview_res.json()
    assert preview["total_groups"] == 2
    assert preview["total_checkpoints"] == 3
    assert preview["content_hash"] == v1_pub["content_hash"]
    preview_req_by_code = {
        cp["code"]: cp["is_required"]
        for grp in preview["groups"]
        for cp in grp["checkpoints"]
    }
    assert preview_req_by_code[clean_items[0]["code"]] is True
    assert preview_req_by_code[clean_items[1]["code"]] is False
    assert preview_req_by_code[lube_items[0]["code"]] is True

    # STRICT IMMUTABILITY: all edits against published V1 must fail with 409
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{v1_id}",
            json={"title": "Illegal Mutation"},
            headers=_auth(manager_token),
        )
    ).status_code == 409
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/groups",
            json={"group_catalog_id": g_hyd["id"]},
            headers=_auth(manager_token),
        )
    ).status_code == 409
    assert (
        await real_db_client.delete(
            f"/api/v1/checklist-template-versions/{v1_id}/groups/{tg_clean_id}",
            headers=_auth(manager_token),
        )
    ).status_code == 409
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(manager_token),
        )
    ).status_code == 409

    # Create V2 draft from published V1
    v2_res = await real_db_client.post(
        f"/api/v1/checklist-templates/{t1['id']}/draft-versions",
        json={"change_summary": "Add hydraulic checks and switch lube to numeric"},
        headers=_auth(manager_token),
    )
    assert v2_res.status_code == 201
    v2 = v2_res.json()
    v2_id = v2["id"]
    assert v2["version_number"] == 2
    assert v2["state"] == "DRAFT"
    assert v2["source_version_id"] == v1_id
    assert len(v2["groups"]) == 2
    v2_req_by_code = {
        cp["code"]: cp["is_required"]
        for grp in v2["groups"]
        for cp in grp["checkpoints"]
    }
    assert v2_req_by_code[clean_items[0]["code"]] is True
    assert v2_req_by_code[clean_items[1]["code"]] is False
    assert v2_req_by_code[lube_items[0]["code"]] is True

    # Creating a second concurrent draft must fail with 409
    second_draft = await real_db_client.post(
        f"/api/v1/checklist-templates/{t1['id']}/draft-versions",
        headers=_auth(manager_token),
    )
    assert second_draft.status_code == 409

    # Edit V2: change Lubrication checkpoint response_type BOOLEAN -> NUMERIC, add unit,
    # remove 1 cleaning checkpoint, add Hydraulic group + NUMERIC checkpoint, reorder groups
    v2_clean_grp = v2["groups"][0]
    v2_lube_grp = v2["groups"][1]
    v2_lube_cp = v2_lube_grp["checkpoints"][0]
    v2_clean_cp_to_remove = v2_clean_grp["checkpoints"][0]

    upd_cp = await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v2_id}/groups/{v2_lube_grp['id']}/checkpoints/{v2_lube_cp['id']}",
        json={
            "response_type": "NUMERIC",
            "unit": "L",
            "expected_value": ">= 2.0",
        },
        headers=_auth(manager_token),
    )
    assert upd_cp.status_code == 200

    rem_cp = await real_db_client.delete(
        f"/api/v1/checklist-template-versions/{v2_id}/groups/{v2_clean_grp['id']}/checkpoints/{v2_clean_cp_to_remove['id']}",
        headers=_auth(manager_token),
    )
    assert rem_cp.status_code == 200

    add_hyd_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v2_id}/groups",
        json={"group_catalog_id": g_hyd["id"]},
        headers=_auth(manager_token),
    )
    assert add_hyd_res.status_code == 201
    v2_hyd_grp_id = add_hyd_res.json()["groups"][2]["id"]

    add_hyd_cp = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v2_id}/groups/{v2_hyd_grp_id}/checkpoints",
        json={
            "source_library_item_id": hyd_items[0]["id"],
            "response_type": "NUMERIC",
            "unit": "bar",
            "expected_value": "40-60",
        },
        headers=_auth(manager_token),
    )
    assert add_hyd_cp.status_code == 201

    # Reorder groups in V2 so Lubrication is first
    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v2_id}/groups/reorder",
        json={"group_ids": [v2_lube_grp["id"], v2_clean_grp["id"], v2_hyd_grp_id]},
        headers=_auth(manager_token),
    )

    # Confirm V1 published snapshot is 100% unchanged after V2 edits
    v1_recheck = (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{v1_id}",
            headers=_auth(manager_token),
        )
    ).json()
    assert v1_recheck["content_hash"] == v1_pub["content_hash"]
    assert len(v1_recheck["groups"]) == 2
    assert v1_recheck["groups"][1]["checkpoints"][0]["response_type"] == "BOOLEAN"

    # Publish V2
    pub_v2_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v2_id}/publish",
        headers=_auth(manager_token),
    )
    assert pub_v2_res.status_code == 200
    v2_pub = pub_v2_res.json()
    assert v2_pub["state"] == "PUBLISHED"
    assert v2_pub["content_hash"] != v1_pub["content_hash"]

    # Version history lists V2 then V1
    hist_res = await real_db_client.get(
        f"/api/v1/checklist-templates/{t1['id']}/versions",
        headers=_auth(manager_token),
    )
    assert hist_res.status_code == 200
    assert [v["version_number"] for v in hist_res.json()["items"]] == [2, 1]

    # Compare V1 -> V2
    cmp_res = await real_db_client.get(
        f"/api/v1/checklist-templates/{t1['id']}/versions/compare"
        f"?from_version_id={v1_id}&to_version_id={v2_id}",
        headers=_auth(manager_token),
    )
    assert cmp_res.status_code == 200
    cmp_data = cmp_res.json()
    assert cmp_data["summary"]["has_changes"] is True
    assert cmp_data["summary"]["groups_added"] == 1
    assert cmp_data["summary"]["groups_reordered"] == 2
    assert cmp_data["summary"]["checkpoints_added"] == 1
    assert cmp_data["summary"]["checkpoints_removed"] == 1
    assert cmp_data["summary"]["checkpoints_modified"] == 1
    lube_diff = next(
        c for c in cmp_data["checkpoint_changes"] if c["code"] == lube_items[0]["code"]
    )
    assert lube_diff["response_type_before"] == "BOOLEAN"
    assert lube_diff["response_type_after"] == "NUMERIC"

    # Retire V2 -> clears current_published_version_id, keeps V2 readable (no hard delete)
    retire_v2 = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v2_id}/retire",
        json={"reason": "Superseded by revised SOP"},
        headers=_auth(manager_token),
    )
    assert retire_v2.status_code == 200
    assert retire_v2.json()["state"] == "RETIRED"
    assert retire_v2.json()["retired_at"] is not None

    t1_after_v2_retire = (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{t1['id']}",
            headers=_auth(manager_token),
        )
    ).json()
    assert t1_after_v2_retire["current_published_version_id"] is None
    assert t1_after_v2_retire["is_active"] is True

    # Historical V2 still readable & immutable
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{v2_id}",
            headers=_auth(manager_token),
        )
    ).status_code == 200
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{v2_id}",
            json={"title": "Cannot edit retired"},
            headers=_auth(manager_token),
        )
    ).status_code == 409

    # Retire entire template -> marks remaining published V1 RETIRED, blocks new drafts
    retire_tpl = await real_db_client.post(
        f"/api/v1/checklist-templates/{t1['id']}/retire",
        json={"reason": "Equipment line decommissioned"},
        headers=_auth(manager_token),
    )
    assert retire_tpl.status_code == 200
    assert retire_tpl.json()["is_active"] is False
    assert all(v["state"] == "RETIRED" for v in retire_tpl.json()["versions"])

    assert (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{t1['id']}/draft-versions",
            headers=_auth(manager_token),
        )
    ).status_code == 409

    # Verify Core audit logs recorded all major lifecycle actions
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        event_codes = set(
            (
                await session.execute(
                    text(
                        "SELECT event_code FROM core.audit_logs "
                        "WHERE event_code LIKE 'checklists.%';"
                    )
                )
            ).scalars()
        )
        added_cp_metas = list(
            (
                await session.execute(
                    text(
                        "SELECT metadata FROM core.audit_logs "
                        "WHERE event_code = 'checklists.template_checkpoint.added';"
                    )
                )
            ).scalars()
        )
    await engine.dispose()

    assert len(added_cp_metas) >= 3
    assert all("is_required" in m for m in added_cp_metas)
    assert {m["is_required"] for m in added_cp_metas} == {True, False}

    expected_events = {
        "checklists.template.created",
        "checklists.template_version.draft_updated",
        "checklists.template_group.added",
        "checklists.template_group.reordered",
        "checklists.template_checkpoint.added",
        "checklists.template_checkpoint.updated",
        "checklists.template_checkpoint.removed",
        "checklists.template_checkpoint.reordered",
        "checklists.template_version.published",
        "checklists.template_version.draft_created",
        "checklists.template_version.retired",
        "checklists.template.retired",
    }
    assert expected_events.issubset(event_codes)


@pytest.mark.anyio
async def test_organization_isolation_returns_404_without_leakage(
    real_db_client: AsyncClient,
) -> None:
    """Templates and versions from Org A must never be visible or mutable by Org B."""
    org_a = await _create_org("Organization Alpha")
    org_b = await _create_org("Organization Beta")
    _, admin_a = await _create_user_with_builtin_role("a-admin@example.com", org_a, "ADMIN")
    _, admin_b = await _create_user_with_builtin_role("b-admin@example.com", org_b, "ADMIN")

    # Org A creates a template
    created = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Shared Machine Name PM"},
            headers=_auth(admin_a),
        )
    ).json()
    tpl_a_id = created["id"]
    ver_a_id = created["active_draft_version_id"]

    # Org B can use the same template name independently (org-scoped uniqueness)
    org_b_same_name = await real_db_client.post(
        "/api/v1/checklist-templates",
        json={"name": "Shared Machine Name PM"},
        headers=_auth(admin_b),
    )
    assert org_b_same_name.status_code == 201

    # Org B list returns Org B's 9 initial activity checklists + 1 custom (never Org A's)
    list_b = (
        await real_db_client.get("/api/v1/checklist-templates", headers=_auth(admin_b))
    ).json()
    assert list_b["total"] == 10
    assert tpl_a_id not in {item["id"] for item in list_b["items"]}

    # Every direct Org B access to Org A template/version returns 404 (never 403)
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_a_id}", headers=_auth(admin_b)
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_a_id}/versions", headers=_auth(admin_b)
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{ver_a_id}", headers=_auth(admin_b)
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{ver_a_id}/preview", headers=_auth(admin_b)
        )
    ).status_code == 404
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{ver_a_id}",
            json={"title": "Cross Org Tamper"},
            headers=_auth(admin_b),
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{ver_a_id}/publish",
            headers=_auth(admin_b),
        )
    ).status_code == 404
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{tpl_a_id}/retire",
            headers=_auth(admin_b),
        )
    ).status_code == 404
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_a_id}/versions/compare"
            f"?from_version_id={ver_a_id}&to_version_id={ver_a_id}",
            headers=_auth(admin_b),
        )
    ).status_code == 404


@pytest.mark.anyio
async def test_rbac_matrix_builtin_roles_and_custom_role(
    real_db_client: AsyncClient,
) -> None:
    """Enforce Phase 1 permissions for ADMIN, MANAGER, SUPERVISOR, TECHNICIAN, and custom role."""
    org_id = await _create_org("RBAC Verification Org")
    _, admin_tok = await _create_user_with_builtin_role("r-admin@example.com", org_id, "ADMIN")
    _, mgr_tok = await _create_user_with_builtin_role("r-mgr@example.com", org_id, "MANAGER")
    _, sup_tok = await _create_user_with_builtin_role("r-sup@example.com", org_id, "SUPERVISOR")
    _, tech_tok = await _create_user_with_builtin_role("r-tech@example.com", org_id, "TECHNICIAN")
    _, custom_pub_tok = await _create_user_with_custom_role(
        "r-custom@example.com",
        org_id,
        "Checklist Publisher Only",
        ["checklists.templates.view", "checklists.templates.publish"],
    )

    # Verify DB built-in role permission grants match specification exactly
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        rows = (
            await session.execute(
                text(
                    """
                    SELECT r.code, p.code
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    JOIN core.permissions p ON p.id = rp.permission_id
                    WHERE p.module_code = 'checklists'
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL;
                    """
                )
            )
        ).all()
    await engine.dispose()

    db_grants: dict[str, set[str]] = {}
    for role_code, perm_code in rows:
        db_grants.setdefault(role_code, set()).add(perm_code)
    for role_code, expected_perms in BUILTIN_ROLE_CHECKLIST_GRANTS.items():
        assert db_grants.get(role_code, set()) == set(expected_perms)

    # All 4 built-in roles can view standard catalogue
    groups = (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(admin_tok))
    ).json()["items"]
    g_clean = groups[0]
    for tok in (mgr_tok, sup_tok, tech_tok):
        assert (
            await real_db_client.get("/api/v1/checklist-groups", headers=_auth(tok))
        ).status_code == 200
        assert (
            await real_db_client.get("/api/v1/checkpoint-library", headers=_auth(tok))
        ).status_code == 200

    # Custom role without checklists.catalogue.view receives 403
    assert (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(custom_pub_tok))
    ).status_code == 403

    # Shared global catalogue is strictly read-only over HTTP even for ADMIN
    lib_payload = {
        "group_catalog_id": g_clean["id"],
        "code": "CUSTOM-CAT-001",
        "description": "Verify protective acrylic shield cleanliness.",
    }
    for tok in (admin_tok, mgr_tok, sup_tok, tech_tok, custom_pub_tok):
        assert (
            await real_db_client.post(
                "/api/v1/checkpoint-library", json=lib_payload, headers=_auth(tok)
            )
        ).status_code == 405

    # MANAGER creates and populates a valid draft template
    tpl = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "RBAC Drill Press PM"},
            headers=_auth(mgr_tok),
        )
    ).json()
    tpl_id = tpl["id"]
    v1_id = tpl["active_draft_version_id"]

    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}",
        json={
            "groups": [
                {
                    "group_catalog_id": g_clean["id"],
                    "checkpoints": [
                        {
                            "prompt_snapshot": "Clean drill table.",
                            "response_type": "BOOLEAN",
                            "is_required": True,
                        }
                    ],
                }
            ]
        },
        headers=_auth(mgr_tok),
    )

    # SUPERVISOR: view + compare allowed; create/edit/publish/retire denied (403)
    assert (
        await real_db_client.get(f"/api/v1/checklist-templates/{tpl_id}", headers=_auth(sup_tok))
    ).status_code == 200
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_id}/versions/compare"
            f"?from_version_id={v1_id}&to_version_id={v1_id}",
            headers=_auth(sup_tok),
        )
    ).status_code == 200
    assert (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Sup Forbidden"},
            headers=_auth(sup_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{v1_id}",
            json={"title": "Sup Edit"},
            headers=_auth(sup_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(sup_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{tpl_id}/retire",
            headers=_auth(sup_tok),
        )
    ).status_code == 403

    # TECHNICIAN: view/preview allowed; compare/create/edit/publish/retire denied (403)
    assert (
        await real_db_client.get(f"/api/v1/checklist-templates/{tpl_id}", headers=_auth(tech_tok))
    ).status_code == 200
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{v1_id}/preview", headers=_auth(tech_tok)
        )
    ).status_code == 200
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_id}/versions/compare"
            f"?from_version_id={v1_id}&to_version_id={v1_id}",
            headers=_auth(tech_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Tech Forbidden"},
            headers=_auth(tech_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(tech_tok),
        )
    ).status_code == 403

    # CUSTOM ROLE (only templates.view + templates.publish):
    # Denied create/update/compare/retire, ALLOWED to publish!
    assert (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Custom Create Denied"},
            headers=_auth(custom_pub_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{v1_id}",
            json={"title": "Custom Edit Denied"},
            headers=_auth(custom_pub_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-templates/{tpl_id}/versions/compare"
            f"?from_version_id={v1_id}&to_version_id={v1_id}",
            headers=_auth(custom_pub_tok),
        )
    ).status_code == 403
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(custom_pub_tok),
        )
    ).status_code == 200
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/retire",
            headers=_auth(custom_pub_tok),
        )
    ).status_code == 403


@pytest.mark.anyio
async def test_global_catalogue_readonly_and_custom_checkpoints_org_isolated(
    real_db_client: AsyncClient,
) -> None:
    """An org Admin cannot mutate global catalogue records or affect another org's content."""
    org_a = await _create_org("Catalogue Isolation Org A")
    org_b = await _create_org("Catalogue Isolation Org B")
    _, admin_a = await _create_user_with_builtin_role("iso-a@example.com", org_a, "ADMIN")
    _, admin_b = await _create_user_with_builtin_role("iso-b@example.com", org_b, "ADMIN")

    groups = (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(admin_a))
    ).json()["items"]
    g_clean = groups[0]
    first_lib_item = (
        await real_db_client.get(
            "/api/v1/checkpoint-library?page=1&page_size=5", headers=_auth(admin_a)
        )
    ).json()["items"][0]

    # Org A ADMIN (even with checklists.catalogue.manage granted) cannot mutate shared catalogue
    assert (
        await real_db_client.post(
            "/api/v1/checklist-groups",
            json={"code": "ROGUE", "name": "Rogue Group", "display_order": 99},
            headers=_auth(admin_a),
        )
    ).status_code == 405
    assert (
        await real_db_client.post(
            "/api/v1/checkpoint-library",
            json={
                "group_catalog_id": g_clean["id"],
                "code": "ORG-A-GLOBAL-LEAK",
                "description": "Org A private check",
            },
            headers=_auth(admin_a),
        )
    ).status_code == 405
    assert (
        await real_db_client.patch(
            f"/api/v1/checkpoint-library/{first_lib_item['id']}",
            json={"is_active": False},
            headers=_auth(admin_a),
        )
    ).status_code in (404, 405)
    assert (
        await real_db_client.delete(
            f"/api/v1/checkpoint-library/{first_lib_item['id']}",
            headers=_auth(admin_a),
        )
    ).status_code in (404, 405)

    # Org A authors a custom checkpoint (source_library_item_id = None) inside its own template
    tpl_a = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Org A Custom Procedure"},
            headers=_auth(admin_a),
        )
    ).json()
    v1_a_id = tpl_a["active_draft_version_id"]

    grp_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_a_id}/groups",
        json={"group_catalog_id": g_clean["id"]},
        headers=_auth(admin_a),
    )
    assert grp_res.status_code == 201
    tg_id = grp_res.json()["groups"][0]["id"]

    custom_prompt = "Verify Org-A proprietary laser guard interlock."
    cp_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_a_id}/groups/{tg_id}/checkpoints",
        json={
            "prompt_snapshot": custom_prompt,
            "response_type": "BOOLEAN",
            "is_required": True,
        },
        headers=_auth(admin_a),
    )
    assert cp_res.status_code == 201
    added_cp = cp_res.json()["groups"][0]["checkpoints"][0]
    assert added_cp["source_library_item_id"] is None
    assert added_cp["prompt_snapshot"] == custom_prompt

    pub_res = await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_a_id}/publish",
        headers=_auth(admin_a),
    )
    assert pub_res.status_code == 200

    # Org B's catalogue and template views are completely unaffected
    org_b_groups = (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(admin_b))
    ).json()
    assert org_b_groups["total"] == 9
    assert sum(g["checkpoint_count"] for g in org_b_groups["items"]) == 119

    org_b_lib = (
        await real_db_client.get(
            "/api/v1/checkpoint-library?search=proprietary",
            headers=_auth(admin_b),
        )
    ).json()
    assert org_b_lib["total"] == 0

    org_b_all_lib = (
        await real_db_client.get(
            "/api/v1/checkpoint-library?page=1&page_size=200",
            headers=_auth(admin_b),
        )
    ).json()
    assert org_b_all_lib["total"] == 119
    assert all(item["is_system"] is True for item in org_b_all_lib["items"])

    # Org B sees only its own 9 seeded activity checklists — never Org A's custom checklist
    org_b_tpls = (
        await real_db_client.get("/api/v1/checklist-templates", headers=_auth(admin_b))
    ).json()
    assert org_b_tpls["total"] == 9
    assert tpl_a["id"] not in {item["id"] for item in org_b_tpls["items"]}


@pytest.mark.anyio
async def test_template_retirement_with_active_draft_blocks_edits_and_publish_preserves_history(
    real_db_client: AsyncClient,
) -> None:
    """Retiring a template with an active DRAFT blocks edits/publish and keeps history intact."""
    org_id = await _create_org("Retirement Lifecycle Org")
    _, mgr_tok = await _create_user_with_builtin_role("ret-mgr@example.com", org_id, "MANAGER")

    groups = (
        await real_db_client.get("/api/v1/checklist-groups", headers=_auth(mgr_tok))
    ).json()["items"]
    g_clean = groups[0]
    g_lube = groups[1]

    # Case 1: Template with PUBLISHED V1 + active DRAFT V2
    tpl = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Lathe Retirement Verification"},
            headers=_auth(mgr_tok),
        )
    ).json()
    tpl_id = tpl["id"]
    v1_id = tpl["active_draft_version_id"]

    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}",
        json={
            "groups": [
                {
                    "group_catalog_id": g_clean["id"],
                    "checkpoints": [
                        {
                            "prompt_snapshot": "Clean lathe bed and ways.",
                            "response_type": "BOOLEAN",
                            "is_required": True,
                        }
                    ],
                }
            ]
        },
        headers=_auth(mgr_tok),
    )
    v1_pub = (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v1_id}/publish",
            headers=_auth(mgr_tok),
        )
    ).json()
    assert v1_pub["state"] == "PUBLISHED"
    v1_hash = v1_pub["content_hash"]
    v1_published_at = v1_pub["published_at"]

    # Branch valid publishable V2 DRAFT from published V1
    v2_draft = (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{tpl_id}/draft-versions",
            json={"change_summary": "Pending V2 draft"},
            headers=_auth(mgr_tok),
        )
    ).json()
    v2_id = v2_draft["id"]
    assert v2_draft["state"] == "DRAFT"

    # Retire template WHILE V2 DRAFT is open
    retired = (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{tpl_id}/retire",
            json={"reason": "Machine family retired"},
            headers=_auth(mgr_tok),
        )
    ).json()
    assert retired["is_active"] is False
    assert retired["current_published_version_id"] is None
    assert retired["active_draft_version_id"] is None
    assert retired["version_count"] == 2
    assert {v["state"] for v in retired["versions"]} == {"RETIRED"}

    # Editing or publishing the formerly-DRAFT V2 must be rejected (409)
    assert (
        await real_db_client.put(
            f"/api/v1/checklist-template-versions/{v2_id}",
            json={"title": "Illegal edit after retirement"},
            headers=_auth(mgr_tok),
        )
    ).status_code == 409
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v2_id}/groups",
            json={"group_catalog_id": g_lube["id"]},
            headers=_auth(mgr_tok),
        )
    ).status_code == 409
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{v2_id}/publish",
            headers=_auth(mgr_tok),
        )
    ).status_code == 409
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{tpl_id}/draft-versions",
            headers=_auth(mgr_tok),
        )
    ).status_code == 409

    # Historical published V1 remains fully readable with original content_hash & content
    v1_read = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v1_id}",
        headers=_auth(mgr_tok),
    )
    assert v1_read.status_code == 200
    v1_data = v1_read.json()
    assert v1_data["state"] == "RETIRED"
    assert v1_data["content_hash"] == v1_hash
    assert v1_data["published_at"] == v1_published_at
    assert len(v1_data["groups"]) == 1
    assert len(v1_data["groups"][0]["checkpoints"]) == 1

    v1_preview = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v1_id}/preview",
        headers=_auth(mgr_tok),
    )
    assert v1_preview.status_code == 200
    assert v1_preview.json()["total_checkpoints"] == 1

    # Historical V2 draft record is preserved read-only (never hard-deleted)
    v2_read = await real_db_client.get(
        f"/api/v1/checklist-template-versions/{v2_id}",
        headers=_auth(mgr_tok),
    )
    assert v2_read.status_code == 200
    assert v2_read.json()["state"] == "RETIRED"

    # Case 2: Template with ONLY an unpublished V1 DRAFT retired before first publish
    draft_only_tpl = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            json={"name": "Draft Only Retired Template"},
            headers=_auth(mgr_tok),
        )
    ).json()
    do_id = draft_only_tpl["id"]
    do_v1_id = draft_only_tpl["active_draft_version_id"]
    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{do_v1_id}",
        json={
            "groups": [
                {
                    "group_catalog_id": g_clean["id"],
                    "checkpoints": [
                        {
                            "prompt_snapshot": "Clean enclosure.",
                            "response_type": "BOOLEAN",
                            "is_required": True,
                        }
                    ],
                }
            ]
        },
        headers=_auth(mgr_tok),
    )
    do_retired = (
        await real_db_client.post(
            f"/api/v1/checklist-templates/{do_id}/retire",
            headers=_auth(mgr_tok),
        )
    ).json()
    assert do_retired["is_active"] is False
    assert do_retired["active_draft_version_id"] is None
    assert do_retired["versions"][0]["state"] == "RETIRED"
    assert (
        await real_db_client.post(
            f"/api/v1/checklist-template-versions/{do_v1_id}/publish",
            headers=_auth(mgr_tok),
        )
    ).status_code == 409
    assert (
        await real_db_client.get(
            f"/api/v1/checklist-template-versions/{do_v1_id}",
            headers=_auth(mgr_tok),
        )
    ).status_code == 200


@pytest.mark.anyio
async def test_migration_0030_downgrade_upgrade_roundtrip(clean_db: None) -> None:
    """Verify migration 0030 cleanly downgrades to 0029 and upgrades back to 0030."""
    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))

    settings = get_settings()
    assert "test" in settings.postgres_db.lower()
    engine = create_async_engine(settings.async_database_url)
    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    command.downgrade(alembic_cfg, "0029")
    async with session_factory() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0029"

        remaining_tables = (
            await session.execute(
                text(
                    """
                    SELECT count(*) FROM information_schema.tables
                    WHERE table_schema = 'core'
                      AND table_name IN (
                        'checklist_group_catalog',
                        'checkpoint_library_items',
                        'checklist_templates',
                        'checklist_template_versions',
                        'checklist_template_groups',
                        'checklist_template_checkpoints'
                      );
                    """
                )
            )
        ).scalar_one()
        assert remaining_tables == 0

        remaining_perms = (
            await session.execute(
                text("SELECT count(*) FROM core.permissions WHERE module_code = 'checklists';")
            )
        ).scalar_one()
        assert remaining_perms == 0

        # Confirm unrelated existing tables remain intact
        org_table = (
            await session.execute(
                text(
                    "SELECT count(*) FROM information_schema.tables "
                    "WHERE table_schema = 'core' AND table_name = 'organizations';"
                )
            )
        ).scalar_one()
        assert org_table == 1

    command.upgrade(alembic_cfg, "head")
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()
    async with session_factory() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == expected_head

        grp_count = (
            await session.execute(text("SELECT count(*) FROM core.checklist_group_catalog;"))
        ).scalar_one()
        assert grp_count == 9

        item_count = (
            await session.execute(text("SELECT count(*) FROM core.checkpoint_library_items;"))
        ).scalar_one()
        assert item_count == 119

        perm_count = (
            await session.execute(
                text("SELECT count(*) FROM core.permissions WHERE module_code = 'checklists';")
            )
        ).scalar_one()
        assert perm_count == len(ALL_PHASE1_CHECKLIST_PERMISSIONS) == 8

    await engine.dispose()
