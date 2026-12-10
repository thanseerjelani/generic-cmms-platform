"""Phase 2 Core tests: Migrations 0031/0032 permissions & internal /internal/pm/* endpoints.

Verifies on isolated ``cmms_test``:
1. Core migrations 0032 -> 0031 -> 0030 -> head (0032) round-trip preserving legacy
   ``pm.schedules.read`` and ``pm.schedules.manage`` and exact built-in role grants
   including explicit ``pm.assignments.view_scoped`` and ``pm.schedules.view_scoped``.
2. ``POST /internal/pm/authorize``: service key enforcement, JWT & inactive user
   rejection, live permission enforcement, explicit scoped-view visibility_scope derivation
   across ADMIN, MANAGER, SUPERVISOR, TECHNICIAN, and custom roles (zero hardcoded roles,
   zero ``users.read`` proxy), active team membership resolution, and location scope assets.
3. ``POST /internal/pm/validate-assignment``: published vs draft/retired/cross-org
   template validation, technician & team (including active member) validation,
   asset active/archived/cross-org/location-scope validation, and 3-tier IANA
   timezone cascade (ASSET_LOCATION -> ANCESTOR_LOCATION -> ORGANIZATION_FALLBACK).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import UUID, uuid4

import jwt
import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings
from app.core.security import encode_access_token

INTERNAL_KEY = "dev-internal-service-key-change-in-production"


async def _create_org(name: str, tz: str = "Asia/Kolkata") -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    org_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.organizations (id, name, industry, country_code, timezone) "
                "VALUES (:id, :name, 'Manufacturing', 'IN', :tz);"
            ),
            {"id": org_id, "name": name, "tz": tz},
        )
        await session.commit()
    await engine.dispose()
    return org_id


async def _create_user(
    email: str,
    org_id: UUID,
    role_code: str,
    *,
    status: str = "ACTIVE",
) -> tuple[UUID, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    user_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, :status, now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": org_id,
                "code": f"USR-{uuid4().hex[:6].upper()}",
                "email": email.lower(),
                "name": f"PM {role_code} User",
                "status": status,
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
    await engine.dispose()
    token = encode_access_token(user_id, settings)
    return user_id, token


async def _create_custom_role_user(
    email: str,
    org_id: UUID,
    role_code: str,
    permission_codes: list[str],
) -> tuple[UUID, str]:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    user_id = uuid4()
    role_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.roles (
                    id, organization_id, code, name, is_system, is_active, created_at, updated_at
                ) VALUES (
                    :rid, :org_id, :code, :name, FALSE, TRUE, now(), now()
                );
                """
            ),
            {
                "rid": role_id,
                "org_id": org_id,
                "code": role_code,
                "name": f"Custom {role_code}",
            },
        )
        for pcode in permission_codes:
            perm_id = (
                await session.execute(
                    text("SELECT id FROM core.permissions WHERE code = :code;"),
                    {"code": pcode},
                )
            ).scalar_one()
            await session.execute(
                text(
                    "INSERT INTO core.role_permissions (role_id, permission_id) "
                    "VALUES (:rid, :pid);"
                ),
                {"rid": role_id, "pid": perm_id},
            )

        await session.execute(
            text(
                """
                INSERT INTO core.users (
                    id, organization_id, user_code, email, normalized_email, full_name, status,
                    created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :email, :email, :name, 'ACTIVE', now(), now()
                );
                """
            ),
            {
                "id": user_id,
                "org_id": org_id,
                "code": f"USR-{uuid4().hex[:6].upper()}",
                "email": email.lower(),
                "name": f"Custom {role_code} User",
            },
        )
        await session.execute(
            text("INSERT INTO core.user_roles (user_id, role_id) VALUES (:uid, :rid);"),
            {"uid": user_id, "rid": role_id},
        )
        await session.commit()
    await engine.dispose()
    token = encode_access_token(user_id, settings)
    return user_id, token


async def _create_location(
    name: str,
    type_code: str,
    *,
    parent_id: UUID | None = None,
    tz: str | None = None,
) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    loc_id = uuid4()
    async with sf() as session:
        type_id = (
            await session.execute(
                text("SELECT id FROM core.location_types WHERE code = :code;"),
                {"code": type_code},
            )
        ).scalar_one()
        await session.execute(
            text(
                """
                INSERT INTO core.locations (
                    id, location_code, name, location_type_id, parent_location_id,
                    status, timezone, sort_order, version, created_at, updated_at
                ) VALUES (
                    :id, :code, :name, :tid, :pid, 'ACTIVE', :tz, 0, 1, now(), now()
                );
                """
            ),
            {
                "id": loc_id,
                "code": f"LOC-{uuid4().hex[:6].upper()}",
                "name": name,
                "tid": type_id,
                "pid": parent_id,
                "tz": tz,
            },
        )
        await session.commit()
    await engine.dispose()
    return loc_id


async def _create_asset(
    org_id: UUID,
    name: str,
    *,
    location_id: UUID | None = None,
    status: str = "ACTIVE",
    archived: bool = False,
) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    asset_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.assets (
                    id, organization_id, asset_code, name, asset_level, status,
                    location_id, archived_at, created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :name, 'EQUIPMENT', :status,
                    :loc_id, :archived_at, now(), now()
                );
                """
            ),
            {
                "id": asset_id,
                "org_id": org_id,
                "code": f"AST-{uuid4().hex[:6].upper()}",
                "name": name,
                "status": status,
                "loc_id": location_id,
                "archived_at": datetime.now(timezone.utc) if archived else None,
            },
        )
        await session.commit()
    await engine.dispose()
    return asset_id


async def _create_team(
    org_id: UUID,
    name: str,
    *,
    member_user_ids: list[UUID] | None = None,
    status: str = "ACTIVE",
) -> UUID:
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    team_id = uuid4()
    async with sf() as session:
        await session.execute(
            text(
                """
                INSERT INTO core.teams (
                    id, organization_id, team_code, name, status, created_at, updated_at
                ) VALUES (
                    :id, :org_id, :code, :name, :status, now(), now()
                );
                """
            ),
            {
                "id": team_id,
                "org_id": org_id,
                "code": f"TM-{uuid4().hex[:6].upper()}",
                "name": name,
                "status": status,
            },
        )
        for uid in member_user_ids or []:
            await session.execute(
                text(
                    "INSERT INTO core.team_memberships (team_id, user_id, membership_role) "
                    "VALUES (:tid, :uid, 'MEMBER');"
                ),
                {"tid": team_id, "uid": uid},
            )
        await session.commit()
    await engine.dispose()
    return team_id


@pytest.mark.anyio
async def test_internal_pm_authorize_contract_security_and_scope(
    real_db_client: AsyncClient,
) -> None:
    """Verify internal key, JWT checks, permission enforcement, teams, and location scope."""
    org_id = await _create_org("PM Auth Org", tz="Asia/Kolkata")
    mgr_id, mgr_tok = await _create_user("pm-mgr@example.com", org_id, "MANAGER")
    tech_id, tech_tok = await _create_user("pm-tech@example.com", org_id, "TECHNICIAN")
    _, inactive_tok = await _create_user(
        "pm-inactive@example.com", org_id, "MANAGER", status="SUSPENDED"
    )
    team_id = await _create_team(org_id, "Night Shift Team", member_user_ids=[tech_id])

    plant_a = await _create_location("Plant Alpha", "PLANT", tz="Europe/Berlin")
    plant_b = await _create_location("Plant Beta", "PLANT", tz="America/Chicago")
    asset_in = await _create_asset(org_id, "CNC A1", location_id=plant_a)
    asset_out = await _create_asset(org_id, "CNC B1", location_id=plant_b)

    # Restrict technician's location scope to Plant Alpha only
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id) "
                "VALUES (:uid, :lid);"
            ),
            {"uid": tech_id, "lid": plant_a},
        )
        await session.commit()
    await engine.dispose()

    # 1. Missing or bad X-Internal-Service-Key -> HTTP 401
    assert (
        await real_db_client.post(
            "/internal/pm/authorize",
            json={"required_permission": "pm.assignments.view"},
        )
    ).status_code == 401
    assert (
        await real_db_client.post(
            "/internal/pm/authorize",
            headers={"X-Internal-Service-Key": "wrong-key"},
            json={"required_permission": "pm.assignments.view"},
        )
    ).status_code == 401

    # 2. Suspended user -> authorized=False, status_code=401
    inact_res = await real_db_client.post(
        "/internal/pm/authorize",
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {inactive_tok}",
        },
        json={"required_permission": "pm.assignments.view"},
    )
    assert inact_res.status_code == 200
    assert inact_res.json()["authorized"] is False
    assert inact_res.json()["status_code"] == 401

    # 3. Expired token -> authorized=False, status_code=401
    expired_tok = jwt.encode(
        {
            "sub": str(mgr_id),
            "exp": datetime.now(timezone.utc) - timedelta(seconds=60),
            "type": "access",
        },
        settings.jwt_secret,
        algorithm="HS256",
    )
    exp_res = await real_db_client.post(
        "/internal/pm/authorize",
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {expired_tok}",
        },
        json={"required_permission": "pm.assignments.view"},
    )
    assert exp_res.json()["authorized"] is False
    assert exp_res.json()["status_code"] == 401

    # 4. Technician lacks pm.assignments.create -> authorized=False, status_code=403
    deny_res = await real_db_client.post(
        "/internal/pm/authorize",
        headers={
            "X-Internal-Service-Key": INTERNAL_KEY,
            "X-User-Authorization": f"Bearer {tech_tok}",
        },
        json={"required_permission": "pm.assignments.create"},
    )
    assert deny_res.json()["authorized"] is False
    assert deny_res.json()["status_code"] == 403

    # 5. Technician allowed pm.schedules.view -> ASSIGNED_ONLY, team_ids & restricted asset scope
    tech_ok = (
        await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {tech_tok}",
            },
            json={"required_permission": "pm.schedules.view"},
        )
    ).json()
    assert tech_ok["authorized"] is True
    assert tech_ok["visibility_scope"] == "ASSIGNED_ONLY"
    assert tech_ok["team_ids"] == [str(team_id)]
    assert tech_ok["is_globally_location_scoped"] is False
    assert tech_ok["accessible_asset_ids"] == [str(asset_in)]
    assert str(asset_out) not in tech_ok["accessible_asset_ids"]

    # 6. Manager & Admin allowed pm.assignments.create -> ORG_SCOPED & globally location-scoped
    _, admin_tok = await _create_user("pm-admin@example.com", org_id, "ADMIN")
    for tok in (admin_tok, mgr_tok):
        res = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {tok}",
                },
                json={"required_permission": "pm.assignments.create"},
            )
        ).json()
        assert res["authorized"] is True
        assert res["visibility_scope"] == "ORG_SCOPED"
        assert res["is_globally_location_scoped"] is True
        assert res["accessible_asset_ids"] is None

    # 7. Built-in SUPERVISOR (with explicit pm.*.view_scoped) -> ORG_SCOPED within location scope,
    #    denied pm.assignments.create
    sup_id, sup_tok = await _create_user("pm-sup@example.com", org_id, "SUPERVISOR")
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id) "
                "VALUES (:uid, :lid);"
            ),
            {"uid": sup_id, "lid": plant_a},
        )
        await session.commit()
    await engine.dispose()

    for view_perm in ("pm.assignments.view", "pm.schedules.view", "pm.occurrences.view"):
        sup_res = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {sup_tok}",
                },
                json={"required_permission": view_perm},
            )
        ).json()
        assert sup_res["authorized"] is True
        assert sup_res["visibility_scope"] == "ORG_SCOPED"
        assert sup_res["is_globally_location_scoped"] is False
        assert sup_res["accessible_asset_ids"] == [str(asset_in)]
        assert str(asset_out) not in sup_res["accessible_asset_ids"]

    for denied_perm in ("pm.assignments.create", "pm.assignments.resume"):
        sup_deny = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {sup_tok}",
                },
                json={"required_permission": denied_perm},
            )
        ).json()
        assert sup_deny["authorized"] is False
        assert sup_deny["status_code"] == 403

    # Manager & Admin have explicit pm.assignments.resume + ORG_SCOPED pm.occurrences.view
    for tok in (admin_tok, mgr_tok):
        res_resume = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {tok}",
                },
                json={"required_permission": "pm.assignments.resume"},
            )
        ).json()
        assert res_resume["authorized"] is True
        assert res_resume["visibility_scope"] == "ORG_SCOPED"

    # Technician gets ASSIGNED_ONLY for pm.occurrences.view and 403 for pm.assignments.resume
    _, tech_occ_tok = await _create_user("pm-tech-occ@example.com", org_id, "TECHNICIAN")
    tech_occ = (
        await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {tech_occ_tok}",
            },
            json={"required_permission": "pm.occurrences.view"},
        )
    ).json()
    assert tech_occ["authorized"] is True
    assert tech_occ["visibility_scope"] == "ASSIGNED_ONLY"

    tech_resume = (
        await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {tech_occ_tok}",
            },
            json={"required_permission": "pm.assignments.resume"},
        )
    ).json()
    assert tech_resume["authorized"] is False
    assert tech_resume["status_code"] == 403

    # 7b. POST /internal/pm/resolve-asset-locations enforces org/location scope & returns subtrees
    loc_res = (
        await real_db_client.post(
            "/internal/pm/resolve-asset-locations",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {sup_tok}",
            },
            json={
                "required_permission": "pm.occurrences.view",
                "asset_ids": [str(asset_in), str(asset_out)],
                "filter_location_id": str(plant_a),
            },
        )
    ).json()
    assert loc_res["auth"]["authorized"] is True
    assert len(loc_res["asset_locations"]) == 1
    assert loc_res["asset_locations"][0]["asset_id"] == str(asset_in)
    assert loc_res["asset_locations"][0]["location_id"] == str(plant_a)
    assert str(plant_a) in loc_res["matching_location_ids"]
    assert str(plant_b) not in loc_res["matching_location_ids"]

    # 8. Custom Role A: pm.*.view_scoped WITHOUT users.read -> ORG_SCOPED (location-bounded)
    cust_scoped_id, cust_scoped_tok = await _create_custom_role_user(
        "pm-custom-scoped@example.com",
        org_id,
        "PM_SCOPED_VIEWER",
        [
            "pm.assignments.view",
            "pm.assignments.view_scoped",
            "pm.schedules.view",
            "pm.schedules.view_scoped",
        ],
    )
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id) "
                "VALUES (:uid, :lid);"
            ),
            {"uid": cust_scoped_id, "lid": plant_a},
        )
        await session.commit()
    await engine.dispose()

    for view_perm in ("pm.assignments.view", "pm.schedules.view"):
        cs_res = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {cust_scoped_tok}",
                },
                json={"required_permission": view_perm},
            )
        ).json()
        assert cs_res["authorized"] is True
        assert "users.read" not in cs_res["effective_permissions"]
        assert cs_res["visibility_scope"] == "ORG_SCOPED"
        assert cs_res["accessible_asset_ids"] == [str(asset_in)]

    # 9. Custom Role B: pm.*.view + users.read WITHOUT pm.*.view_scoped -> strictly ASSIGNED_ONLY
    #    (proves users.read proxy has been completely removed)
    _, cust_assigned_tok = await _create_custom_role_user(
        "pm-custom-assigned@example.com",
        org_id,
        "PM_ASSIGNED_ONLY_WITH_USERS_READ",
        ["pm.assignments.view", "pm.schedules.view", "users.read"],
    )
    for view_perm in ("pm.assignments.view", "pm.schedules.view"):
        ca_res = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {cust_assigned_tok}",
                },
                json={"required_permission": view_perm},
            )
        ).json()
        assert ca_res["authorized"] is True
        assert "users.read" in ca_res["effective_permissions"]
        assert ca_res["visibility_scope"] == "ASSIGNED_ONLY"

    # 10. Priority Audit A: Custom role with pm.assignments.resume ONLY (no view_scoped, no other
    #     PM_MANAGEMENT_PERMISSIONS) MUST NOT expand visibility_scope to ORG_SCOPED!
    _, cust_resume_only_tok = await _create_custom_role_user(
        "pm-custom-resume-only@example.com",
        org_id,
        "PM_RESUME_ACTION_ONLY",
        ["pm.assignments.view", "pm.occurrences.view", "pm.assignments.resume"],
    )
    for perm in ("pm.assignments.resume", "pm.assignments.view", "pm.occurrences.view"):
        cr_res = (
            await real_db_client.post(
                "/internal/pm/authorize",
                headers={
                    "X-Internal-Service-Key": INTERNAL_KEY,
                    "X-User-Authorization": f"Bearer {cust_resume_only_tok}",
                },
                json={"required_permission": perm},
            )
        ).json()
        assert cr_res["authorized"] is True
        assert cr_res["visibility_scope"] == "ASSIGNED_ONLY"

    # 11. Custom role with explicit pm.assignments.view_scoped + pm.assignments.resume + location
    #     restriction gets ORG_SCOPED visibility strictly bounded to accessible_asset_ids.
    cust_loc_res_id, cust_loc_res_tok = await _create_custom_role_user(
        "pm-custom-scoped-resume@example.com",
        org_id,
        "PM_SCOPED_RESUME_ROLE",
        ["pm.assignments.view", "pm.assignments.view_scoped", "pm.assignments.resume"],
    )
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id) "
                "VALUES (:uid, :lid);"
            ),
            {"uid": cust_loc_res_id, "lid": plant_a},
        )
        await session.commit()
    await engine.dispose()

    loc_resume_auth = (
        await real_db_client.post(
            "/internal/pm/authorize",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {cust_loc_res_tok}",
            },
            json={"required_permission": "pm.assignments.resume"},
        )
    ).json()
    assert loc_resume_auth["authorized"] is True
    assert loc_resume_auth["visibility_scope"] == "ORG_SCOPED"
    assert loc_resume_auth["is_globally_location_scoped"] is False
    assert loc_resume_auth["accessible_asset_ids"] == [str(asset_in)]
    assert str(asset_out) not in loc_resume_auth["accessible_asset_ids"]


@pytest.mark.anyio
async def test_internal_pm_validate_assignment_template_assignee_assets_and_timezone_cascade(
    real_db_client: AsyncClient,
) -> None:
    """Verify template eligibility, assignee rules, asset scope, and 3-tier timezone cascade."""
    org_a = await _create_org("PM Val Org A", tz="Asia/Kolkata")
    org_b = await _create_org("PM Val Org B", tz="UTC")
    mgr_a_id, mgr_a_tok = await _create_user("val-mgr-a@example.com", org_a, "MANAGER")
    tech_a_id, _ = await _create_user("val-tech-a@example.com", org_a, "TECHNICIAN")
    _, _ = await _create_user("val-mgr-b@example.com", org_b, "MANAGER")

    active_team = await _create_team(org_a, "Active Mech Team", member_user_ids=[tech_a_id])
    empty_team = await _create_team(org_a, "Empty Team", member_user_ids=[])

    # Create a published template version + a draft template version in Org A
    groups = (
        await real_db_client.get(
            "/api/v1/checklist-groups",
            headers={"Authorization": f"Bearer {mgr_a_tok}"},
        )
    ).json()["items"]
    tpl = (
        await real_db_client.post(
            "/api/v1/checklist-templates",
            headers={"Authorization": f"Bearer {mgr_a_tok}"},
            json={"name": "PM Validation Template"},
        )
    ).json()
    v1_id = tpl["active_draft_version_id"]
    await real_db_client.put(
        f"/api/v1/checklist-template-versions/{v1_id}",
        headers={"Authorization": f"Bearer {mgr_a_tok}"},
        json={
            "groups": [
                {
                    "group_catalog_id": groups[0]["id"],
                    "checkpoints": [
                        {
                            "prompt_snapshot": "Clean spindle.",
                            "response_type": "BOOLEAN",
                            "is_required": True,
                        },
                        {
                            "prompt_snapshot": "Record optional visual notes.",
                            "response_type": "TEXT",
                            "is_required": False,
                        },
                    ],
                }
            ]
        },
    )
    # Draft version must be rejected before publish
    plant_tz = await _create_location("Plant EU", "PLANT", tz="Europe/Berlin")
    room_no_tz = await _create_location("Room 1", "ROOM", parent_id=plant_tz, tz=None)
    room_direct_tz = await _create_location(
        "Room NY", "ROOM", parent_id=plant_tz, tz="America/New_York"
    )
    plant_no_tz = await _create_location("Plant Default TZ", "PLANT", tz=None)

    asset_direct = await _create_asset(org_a, "Direct TZ Machine", location_id=room_direct_tz)
    asset_ancestor = await _create_asset(org_a, "Ancestor TZ Machine", location_id=room_no_tz)
    asset_org_fallback = await _create_asset(org_a, "Org TZ Machine", location_id=plant_no_tz)
    asset_inactive = await _create_asset(org_a, "Inactive Machine", status="INACTIVE")
    asset_foreign = await _create_asset(org_b, "Foreign Machine")

    draft_check = (
        await real_db_client.post(
            "/internal/pm/validate-assignment",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {mgr_a_tok}",
            },
            json={
                "required_permission": "pm.assignments.create",
                "checklist_template_version_id": v1_id,
                "assignee_type": "TEAM",
                "assignee_team_id": str(empty_team),
                "asset_ids": [str(asset_direct)],
            },
        )
    ).json()
    assert draft_check["template_valid"] is False
    assert draft_check["template_error_code"] == "TEMPLATE_VERSION_NOT_PUBLISHED"
    assert draft_check["assignee_valid"] is False
    assert draft_check["assignee_error_code"] == "TEAM_HAS_NO_ACTIVE_MEMBERS"

    # Publish V1 -> now eligible
    await real_db_client.post(
        f"/api/v1/checklist-template-versions/{v1_id}/publish",
        headers={"Authorization": f"Bearer {mgr_a_tok}"},
    )

    full_check = (
        await real_db_client.post(
            "/internal/pm/validate-assignment",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {mgr_a_tok}",
            },
            json={
                "required_permission": "pm.assignments.create",
                "checklist_template_version_id": v1_id,
                "assignee_type": "TEAM",
                "assignee_team_id": str(active_team),
                "asset_ids": [
                    str(asset_direct),
                    str(asset_ancestor),
                    str(asset_org_fallback),
                    str(asset_inactive),
                    str(asset_foreign),
                ],
            },
        )
    ).json()
    assert full_check["template_valid"] is True
    assert len(full_check["template_snapshot"]["checkpoints"]) == 2
    snap_req = {
        cp["prompt_snapshot"]: cp["is_required"]
        for cp in full_check["template_snapshot"]["checkpoints"]
    }
    assert snap_req == {
        "Clean spindle.": True,
        "Record optional visual notes.": False,
    }
    assert full_check["assignee_valid"] is True
    assert full_check["assignee_display_name"] == "Active Mech Team"

    by_id = {a["asset_id"]: a for a in full_check["assets"]}
    assert by_id[str(asset_direct)]["eligible"] is True
    assert by_id[str(asset_direct)]["resolved_timezone"] == "America/New_York"
    assert by_id[str(asset_direct)]["timezone_source"] == "ASSET_LOCATION"

    assert by_id[str(asset_ancestor)]["eligible"] is True
    assert by_id[str(asset_ancestor)]["resolved_timezone"] == "Europe/Berlin"
    assert by_id[str(asset_ancestor)]["timezone_source"] == "ANCESTOR_LOCATION"

    assert by_id[str(asset_org_fallback)]["eligible"] is True
    assert by_id[str(asset_org_fallback)]["resolved_timezone"] == "Asia/Kolkata"
    assert by_id[str(asset_org_fallback)]["timezone_source"] == "ORGANIZATION_FALLBACK"

    assert by_id[str(asset_inactive)]["eligible"] is False
    assert by_id[str(asset_inactive)]["error_code"] == "ASSET_INACTIVE"

    assert by_id[str(asset_foreign)]["eligible"] is False
    assert by_id[str(asset_foreign)]["error_code"] == "ASSET_NOT_FOUND"

    # Restrict mgr_a to plant_tz -> asset_org_fallback becomes ASSET_OUT_OF_SCOPE
    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with sf() as session:
        await session.execute(
            text(
                "INSERT INTO core.user_location_scopes (user_id, location_id) "
                "VALUES (:uid, :lid);"
            ),
            {"uid": mgr_a_id, "lid": plant_tz},
        )
        await session.commit()
    await engine.dispose()

    scoped_check = (
        await real_db_client.post(
            "/internal/pm/validate-assignment",
            headers={
                "X-Internal-Service-Key": INTERNAL_KEY,
                "X-User-Authorization": f"Bearer {mgr_a_tok}",
            },
            json={
                "required_permission": "pm.assignments.create",
                "checklist_template_version_id": v1_id,
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": str(tech_a_id),
                "asset_ids": [str(asset_ancestor), str(asset_org_fallback)],
            },
        )
    ).json()
    scoped_by_id = {a["asset_id"]: a for a in scoped_check["assets"]}
    assert scoped_by_id[str(asset_ancestor)]["eligible"] is True
    assert scoped_by_id[str(asset_org_fallback)]["eligible"] is False
    assert scoped_by_id[str(asset_org_fallback)]["error_code"] == "ASSET_OUT_OF_SCOPE"


@pytest.mark.anyio
async def test_core_migrations_0031_0032_and_0033_roundtrip_preserve_legacy_pm_permissions(
    clean_db: None,
) -> None:
    """Verify migrations 0034->0033->0032->0031->0030->head (0034) round-trip & role grants."""
    backend_root = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_root / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_root / "migrations"))
    expected_head = ScriptDirectory.from_config(alembic_cfg).get_current_head()
    assert expected_head == "0036"

    settings = get_settings()
    engine = create_async_engine(settings.async_database_url)
    sf = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    # Downgrade 0034 -> 0033 removes Phase 4 Work Order tables & permissions cleanly
    command.downgrade(alembic_cfg, "0033")
    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0033"
        p4_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ('work_orders.update', 'work_orders.cancel', "
                    "'pm.occurrences.retry_generation', 'pm.occurrences.reissue', "
                    "'pm.occurrences.skip');"
                )
            )
        ).scalar_one()
        assert p4_cnt == 0

    # Downgrade 0033 -> 0032 removes Phase 3 occurrence/resume permissions cleanly
    command.downgrade(alembic_cfg, "0032")
    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0032"
        p3_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ('pm.occurrences.view', 'pm.occurrences.view_scoped', "
                    "'pm.assignments.resume');"
                )
            )
        ).scalar_one()
        assert p3_cnt == 0

    # Downgrade 0032 -> 0031 removes scoped-view permissions while keeping 0031 permissions
    command.downgrade(alembic_cfg, "0031")
    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0031"

        scoped_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ('pm.assignments.view_scoped', 'pm.schedules.view_scoped');"
                )
            )
        ).scalar_one()
        assert scoped_cnt == 0

    # Downgrade 0031 -> 0030 removes 0031 permissions while preserving legacy PM permissions
    command.downgrade(alembic_cfg, "0030")
    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == "0030"

        legacy_cnt = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ('pm.schedules.read', 'pm.schedules.manage');"
                )
            )
        ).scalar_one()
        assert legacy_cnt == 2

        new_cnt = (
            await session.execute(
                text("SELECT count(*) FROM core.permissions WHERE code = 'pm.assignments.create';")
            )
        ).scalar_one()
        assert new_cnt == 0

    # Re-upgrade to head restores all Phase 2, 3, 4 & Checklist permissions & exact built-in grants
    command.upgrade(alembic_cfg, "head")
    async with sf() as session:
        rev = (
            await session.execute(text("SELECT version_num FROM public.alembic_version;"))
        ).scalar_one()
        assert rev == expected_head

        assignable_scoped = (
            await session.execute(
                text(
                    "SELECT count(*) FROM core.permissions "
                    "WHERE code IN ("
                    "'pm.assignments.view_scoped', 'pm.schedules.view_scoped', "
                    "'pm.occurrences.view', 'pm.occurrences.view_scoped', 'pm.assignments.resume', "
                    "'pm.occurrences.retry_generation', 'pm.occurrences.reissue', "
                    "'pm.occurrences.skip'"
                    ") AND assignable_to_custom_roles = TRUE;"
                )
            )
        ).scalar_one()
        assert assignable_scoped == 8

        grants = (
            await session.execute(
                text(
                    """
                    SELECT r.code, count(*)
                    FROM core.role_permissions rp
                    JOIN core.roles r ON r.id = rp.role_id
                    JOIN core.permissions p ON p.id = rp.permission_id
                    WHERE p.module_code = 'pm'
                      AND p.code NOT IN ('pm.schedules.read', 'pm.schedules.manage')
                      AND r.is_system = TRUE
                      AND r.organization_id IS NULL
                    GROUP BY r.code ORDER BY r.code;
                    """
                )
            )
        ).all()
        assert grants == [("ADMIN", 14), ("MANAGER", 14), ("SUPERVISOR", 6), ("TECHNICIAN", 3)]

    await engine.dispose()
