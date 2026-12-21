"""Insert local inventory mock tools and technician request rows.

Safe to re-run: existing mock material codes and MOCK-INV request purposes are left in place.
Prints counts only.
"""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.core.config import get_settings  # noqa: E402

MARKER = "MOCK-INV"
TOOLS = [
    ("IC-001", "Inside Caliper", Decimal("12")),
    ("AP-001", "Angle Plate", Decimal("8")),
    ("VC-001", "Vernier Caliper", Decimal("10")),
    ("HG-001", "Height Gauge", Decimal("6")),
    ("MM-001", "Micrometer", Decimal("9")),
    ("DI-001", "Dial Indicator", Decimal("7")),
]


def main() -> None:
    settings = get_settings()
    if settings.postgres_db != "generic_cmms_v1":
        raise SystemExit(f"Refusing to seed database {settings.postgres_db}.")

    engine = create_engine(settings.sync_database_url)
    now = datetime.now(timezone.utc)

    with engine.begin() as conn:
        org_id = conn.execute(text("select id from core.organizations order by created_at limit 1")).scalar_one()
        admin_id = conn.execute(
            text(
                """
                select u.id
                from core.users u
                join core.user_roles ur on ur.user_id = u.id
                join core.roles r on r.id = ur.role_id
                where r.code = 'ADMIN' and u.organization_id = :org_id
                order by u.created_at
                limit 1
                """
            ),
            {"org_id": org_id},
        ).scalar_one_or_none()
        technician_ids = list(
            conn.execute(
                text(
                    """
                    select u.id
                    from core.users u
                    join core.user_roles ur on ur.user_id = u.id
                    join core.roles r on r.id = ur.role_id
                    where r.code = 'TECHNICIAN' and u.organization_id = :org_id
                    order by u.created_at
                    """
                ),
                {"org_id": org_id},
            ).scalars()
        )
        if not technician_ids:
            raise SystemExit("No technician user found for mock inventory requests.")
        technician_id = technician_ids[0]

        pcs_id = conn.execute(
            text("select id from inventory.units_of_measure where code = 'PCS' limit 1")
        ).scalar_one()
        kg_id = conn.execute(
            text("select id from inventory.units_of_measure where code = 'KG' limit 1")
        ).scalar_one()

        category_id = conn.execute(
            text(
                """
                select id from inventory.material_categories
                where organization_id = :org_id and lower(name) = 'tools'
                limit 1
                """
            ),
            {"org_id": org_id},
        ).scalar_one_or_none()
        if category_id is None:
            category_id = uuid4()
            conn.execute(
                text(
                    """
                    insert into inventory.material_categories
                        (id, organization_id, name, description, is_active, created_by_user_id, updated_by_user_id)
                    values
                        (:id, :org_id, 'Tools', 'Mock inventory tools', true, :admin_id, :admin_id)
                    """
                ),
                {"id": category_id, "org_id": org_id, "admin_id": admin_id},
            )

        material_ids: dict[str, object] = {}
        created_materials = 0
        for code, name, qty in TOOLS:
            existing = conn.execute(
                text(
                    """
                    select id from inventory.materials
                    where organization_id = :org_id and material_code = :code
                    """
                ),
                {"org_id": org_id, "code": code},
            ).scalar_one_or_none()
            if existing is None:
                material_id = uuid4()
                conn.execute(
                    text(
                        """
                        insert into inventory.materials (
                            id, material_code, organization_id, material_name, description,
                            inventory_type, category_id, material_type, unit_of_measure_id,
                            weight_unit_id, is_critical, is_repairable, is_hazardous, is_active,
                            created_by_user_id, updated_by_user_id
                        ) values (
                            :id, :code, :org_id, :name, :description,
                            'INTERNAL', :category_id, 'TOOL', :pcs_id,
                            :kg_id, false, false, false, true,
                            :admin_id, :admin_id
                        )
                        """
                    ),
                    {
                        "id": material_id,
                        "code": code,
                        "org_id": org_id,
                        "name": name,
                        "description": f"{MARKER} tool",
                        "category_id": category_id,
                        "pcs_id": pcs_id,
                        "kg_id": kg_id,
                        "admin_id": admin_id,
                    },
                )
                conn.execute(
                    text(
                        """
                        insert into inventory.stock_balances (id, material_id, on_hand_quantity, version)
                        values (:id, :material_id, :qty, 1)
                        """
                    ),
                    {"id": uuid4(), "material_id": material_id, "qty": qty},
                )
                created_materials += 1
            else:
                material_id = existing
            material_ids[code] = material_id

        existing_mock = int(
            conn.execute(
                text(
                    """
                    select count(*) from inventory.stock_requests
                    where organization_id = :org_id and purpose_of_use like :marker
                    """
                ),
                {"org_id": org_id, "marker": f"{MARKER}%"},
            ).scalar_one()
            or 0
        )
        created_requests = 0
        if existing_mock == 0:
            scenarios = [
                ("IC-001", Decimal("3"), Decimal("1"), Decimal("0"), "APPROVED", "Cutting", False),
                ("AP-001", Decimal("1"), Decimal("1"), Decimal("0"), "APPROVED", "Drawing Verification", False),
                ("VC-001", Decimal("2"), Decimal("0"), Decimal("0"), "APPROVED", "Inspection", False),
                ("HG-001", Decimal("1"), Decimal("0"), Decimal("0"), "PENDING", "Setup", False),
                ("MM-001", Decimal("1"), Decimal("1"), Decimal("1"), "RETURNED", "Calibration", True),
                ("DI-001", Decimal("1"), Decimal("0"), Decimal("0"), "REJECTED", "Trial", False),
            ]
            for index, (code, qty, returned, collected, status, purpose, collected_done) in enumerate(scenarios):
                material_id = material_ids[code]
                reviewed = status != "PENDING"
                conn.execute(
                    text(
                        """
                        insert into inventory.stock_requests (
                            id, organization_id, material_id, requested_by_user_id, quantity,
                            purpose_of_use, returned_quantity, collected_quantity, return_note,
                            returned_by_user_id, returned_at, collected_by_user_id, collected_at,
                            status, reviewed_by_user_id, review_note, created_at, reviewed_at
                        ) values (
                            :id, :org_id, :material_id, :technician_id, :qty,
                            :purpose, :returned, :collected, :return_note,
                            :returned_by, :returned_at, :collected_by, :collected_at,
                            :status, :reviewed_by, :review_note, :created_at, :reviewed_at
                        )
                        """
                    ),
                    {
                        "id": uuid4(),
                        "org_id": org_id,
                        "material_id": material_id,
                        "technician_id": technician_id,
                        "qty": qty,
                        "purpose": f"{MARKER}: {purpose}",
                        "returned": returned,
                        "collected": collected,
                        "return_note": "Returned for mock status" if returned > 0 else None,
                        "returned_by": technician_id if returned > 0 else None,
                        "returned_at": now - timedelta(hours=2) if returned > 0 else None,
                        "collected_by": admin_id if collected_done else None,
                        "collected_at": now - timedelta(hours=1) if collected_done else None,
                        "status": status,
                        "reviewed_by": admin_id if reviewed else None,
                        "review_note": "Not required for this mock job" if status == "REJECTED" else None,
                        "created_at": now - timedelta(hours=6 - index),
                        "reviewed_at": now - timedelta(hours=5 - index) if reviewed else None,
                    },
                )
                outstanding = qty - collected if status in {"APPROVED", "RETURNED"} else Decimal("0")
                if outstanding > 0:
                    conn.execute(
                        text(
                            """
                            update inventory.stock_balances
                            set on_hand_quantity = greatest(on_hand_quantity - :qty, 0),
                                version = version + 1,
                                updated_at = now()
                            where material_id = :material_id
                            """
                        ),
                        {"qty": outstanding, "material_id": material_id},
                    )
                created_requests += 1

        material_count = conn.execute(
            text("select count(*) from inventory.materials where organization_id = :org_id"),
            {"org_id": org_id},
        ).scalar_one()
        request_count = conn.execute(
            text("select count(*) from inventory.stock_requests where organization_id = :org_id"),
            {"org_id": org_id},
        ).scalar_one()

    print(
        f"inventory mock seed complete: materials_created={created_materials} "
        f"requests_created={created_requests} materials={material_count} requests={request_count}"
    )


if __name__ == "__main__":
    main()
