"""Insert local inventory catalogue mock data: categories and materials only.

Does not create stock requests or returns. Safe to re-run.
Prints counts only.
"""

from __future__ import annotations

import sys
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from app.core.config import get_settings  # noqa: E402

MARKER = "MOCK-CATALOGUE"

CATEGORIES = [
    ("Cutting Tools", "Drills, end mills, and cutting inserts"),
    ("Measuring Instruments", "Calipers, gauges, and indicators"),
    ("Hand Tools", "Wrenches, pliers, and shop hand tools"),
    ("Fasteners", "Bolts, nuts, washers, and pins"),
    ("Bearings", "Ball, roller, and bush bearings"),
    ("Lubricants", "Oils, greases, and coolants"),
    ("Electrical Spares", "Fuses, relays, and cable accessories"),
    ("Safety Equipment", "Gloves, glasses, and protective gear"),
]

# code, name, category, material_type, uom, qty
MATERIALS = [
    ("CT-001", "HSS Twist Drill 6 mm", "Cutting Tools", "TOOL", "PCS", Decimal("40")),
    ("CT-002", "HSS Twist Drill 8 mm", "Cutting Tools", "TOOL", "PCS", Decimal("36")),
    ("CT-003", "HSS Twist Drill 10 mm", "Cutting Tools", "TOOL", "PCS", Decimal("28")),
    ("CT-004", "Carbide End Mill 8 mm", "Cutting Tools", "TOOL", "PCS", Decimal("18")),
    ("CT-005", "Carbide End Mill 12 mm", "Cutting Tools", "TOOL", "PCS", Decimal("14")),
    ("CT-006", "Face Mill Insert CNMG", "Cutting Tools", "CONSUMABLE", "PCS", Decimal("60")),
    ("CT-007", "Parting Tool Blade", "Cutting Tools", "TOOL", "PCS", Decimal("12")),
    ("CT-008", "Centre Drill 3 mm", "Cutting Tools", "TOOL", "PCS", Decimal("22")),
    ("MI-001", "Outside Micrometer 0-25 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("8")),
    ("MI-002", "Outside Micrometer 25-50 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("6")),
    ("MI-003", "Digital Vernier Caliper 150 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("10")),
    ("MI-004", "Dial Indicator 0.01 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("7")),
    ("MI-005", "Height Gauge 300 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("4")),
    ("MI-006", "Bore Gauge 18-35 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("3")),
    ("MI-007", "Feeler Gauge Set", "Measuring Instruments", "TOOL", "PCS", Decimal("9")),
    ("MI-008", "Steel Rule 300 mm", "Measuring Instruments", "TOOL", "PCS", Decimal("15")),
    ("HT-001", "Combination Spanner 13 mm", "Hand Tools", "TOOL", "PCS", Decimal("20")),
    ("HT-002", "Combination Spanner 17 mm", "Hand Tools", "TOOL", "PCS", Decimal("18")),
    ("HT-003", "Allen Key Set", "Hand Tools", "TOOL", "PCS", Decimal("12")),
    ("HT-004", "Ball Peen Hammer 500 g", "Hand Tools", "TOOL", "PCS", Decimal("8")),
    ("HT-005", "Combination Plier", "Hand Tools", "TOOL", "PCS", Decimal("14")),
    ("HT-006", "Screwdriver Set", "Hand Tools", "TOOL", "PCS", Decimal("11")),
    ("HT-007", "Adjustable Wrench 200 mm", "Hand Tools", "TOOL", "PCS", Decimal("9")),
    ("HT-008", "Soft Face Mallet", "Hand Tools", "TOOL", "PCS", Decimal("6")),
    ("FS-001", "Hex Bolt M8 x 25", "Fasteners", "CONSUMABLE", "PCS", Decimal("200")),
    ("FS-002", "Hex Bolt M10 x 40", "Fasteners", "CONSUMABLE", "PCS", Decimal("180")),
    ("FS-003", "Hex Nut M8", "Fasteners", "CONSUMABLE", "PCS", Decimal("220")),
    ("FS-004", "Hex Nut M10", "Fasteners", "CONSUMABLE", "PCS", Decimal("190")),
    ("FS-005", "Plain Washer M8", "Fasteners", "CONSUMABLE", "PCS", Decimal("250")),
    ("FS-006", "Spring Washer M10", "Fasteners", "CONSUMABLE", "PCS", Decimal("210")),
    ("FS-007", "Dowel Pin 6 x 30", "Fasteners", "SPARE_PART", "PCS", Decimal("80")),
    ("FS-008", "Circlip External 20 mm", "Fasteners", "SPARE_PART", "PCS", Decimal("70")),
    ("BR-001", "Deep Groove Ball Bearing 6204", "Bearings", "SPARE_PART", "PCS", Decimal("24")),
    ("BR-002", "Deep Groove Ball Bearing 6205", "Bearings", "SPARE_PART", "PCS", Decimal("22")),
    ("BR-003", "Deep Groove Ball Bearing 6306", "Bearings", "SPARE_PART", "PCS", Decimal("16")),
    ("BR-004", "Taper Roller Bearing 30205", "Bearings", "SPARE_PART", "PCS", Decimal("12")),
    ("BR-005", "Needle Roller Bearing NK20", "Bearings", "SPARE_PART", "PCS", Decimal("10")),
    ("BR-006", "Bronze Bush 20 x 25", "Bearings", "SPARE_PART", "PCS", Decimal("18")),
    ("BR-007", "Pillow Block UCP205", "Bearings", "SPARE_PART", "PCS", Decimal("8")),
    ("BR-008", "Thrust Ball Bearing 51105", "Bearings", "SPARE_PART", "PCS", Decimal("9")),
    ("LB-001", "Hydraulic Oil ISO 68", "Lubricants", "LUBRICANT", "L", Decimal("80")),
    ("LB-002", "Gear Oil EP 220", "Lubricants", "LUBRICANT", "L", Decimal("60")),
    ("LB-003", "Spindle Oil ISO 10", "Lubricants", "LUBRICANT", "L", Decimal("40")),
    ("LB-004", "Lithium Grease EP2", "Lubricants", "LUBRICANT", "KG", Decimal("25")),
    ("LB-005", "Cutting Coolant Concentrate", "Lubricants", "CHEMICAL", "L", Decimal("50")),
    ("LB-006", "Slideway Oil ISO 68", "Lubricants", "LUBRICANT", "L", Decimal("30")),
    ("LB-007", "Way Oil Additive", "Lubricants", "CHEMICAL", "L", Decimal("12")),
    ("LB-008", "Anti Seize Compound", "Lubricants", "CHEMICAL", "KG", Decimal("8")),
    ("EL-001", "Control Fuse 2 A", "Electrical Spares", "SPARE_PART", "PCS", Decimal("40")),
    ("EL-002", "Control Fuse 6 A", "Electrical Spares", "SPARE_PART", "PCS", Decimal("35")),
    ("EL-003", "Relay 24 VDC", "Electrical Spares", "SPARE_PART", "PCS", Decimal("14")),
    ("EL-004", "Contactor 18 A", "Electrical Spares", "SPARE_PART", "PCS", Decimal("8")),
    ("EL-005", "Cable Lug 16 sq mm", "Electrical Spares", "CONSUMABLE", "PCS", Decimal("90")),
    ("EL-006", "Proximity Sensor M12", "Electrical Spares", "SPARE_PART", "PCS", Decimal("10")),
    ("EL-007", "Limit Switch Roller", "Electrical Spares", "SPARE_PART", "PCS", Decimal("7")),
    ("EL-008", "Terminal Block 2.5 sq mm", "Electrical Spares", "CONSUMABLE", "PCS", Decimal("120")),
    ("SF-001", "Safety Gloves Pair", "Safety Equipment", "CONSUMABLE", "PCS", Decimal("50")),
    ("SF-002", "Safety Goggles", "Safety Equipment", "NON_CONSUMABLE", "PCS", Decimal("20")),
    ("SF-003", "Ear Plug Pack", "Safety Equipment", "CONSUMABLE", "PCS", Decimal("30")),
    ("SF-004", "Face Shield", "Safety Equipment", "NON_CONSUMABLE", "PCS", Decimal("8")),
    ("SF-005", "Safety Helmet", "Safety Equipment", "NON_CONSUMABLE", "PCS", Decimal("12")),
    ("SF-006", "Cut Resistant Sleeve", "Safety Equipment", "CONSUMABLE", "PCS", Decimal("16")),
    ("SF-007", "First Aid Kit", "Safety Equipment", "NON_CONSUMABLE", "PCS", Decimal("5")),
    ("SF-008", "Reflective Vest", "Safety Equipment", "NON_CONSUMABLE", "PCS", Decimal("18")),
]


def _uom_id(conn, preferred: str, fallback: str):
    found = conn.execute(
        text("select id from inventory.units_of_measure where code = :code limit 1"),
        {"code": preferred},
    ).scalar_one_or_none()
    if found is not None:
        return found
    return conn.execute(
        text("select id from inventory.units_of_measure where code = :code limit 1"),
        {"code": fallback},
    ).scalar_one()


def main() -> None:
    settings = get_settings()
    if settings.postgres_db != "generic_cmms_v1":
        raise SystemExit(f"Refusing to seed database {settings.postgres_db}.")

    engine = create_engine(settings.sync_database_url)
    with engine.begin() as conn:
        org_id = conn.execute(
            text("select id from core.organizations order by created_at limit 1")
        ).scalar_one()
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

        kg_id = _uom_id(conn, "KG", "PCS")
        uom_ids = {
            "PCS": _uom_id(conn, "PCS", "PCS"),
            "KG": kg_id,
            "L": _uom_id(conn, "L", "KG"),
        }

        category_ids: dict[str, object] = {}
        created_categories = 0
        for name, description in CATEGORIES:
            existing = conn.execute(
                text(
                    """
                    select id from inventory.material_categories
                    where organization_id = :org_id and lower(name) = lower(:name)
                    limit 1
                    """
                ),
                {"org_id": org_id, "name": name},
            ).scalar_one_or_none()
            if existing is None:
                category_id = uuid4()
                conn.execute(
                    text(
                        """
                        insert into inventory.material_categories
                            (id, organization_id, name, description, is_active, created_by_user_id, updated_by_user_id)
                        values
                            (:id, :org_id, :name, :description, true, :admin_id, :admin_id)
                        """
                    ),
                    {
                        "id": category_id,
                        "org_id": org_id,
                        "name": name,
                        "description": description,
                        "admin_id": admin_id,
                    },
                )
                created_categories += 1
            else:
                category_id = existing
            category_ids[name] = category_id

        created_materials = 0
        for code, name, category, material_type, uom, qty in MATERIALS:
            existing = conn.execute(
                text("select id from inventory.materials where material_code = :code"),
                {"code": code},
            ).scalar_one_or_none()
            if existing is not None:
                continue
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
                        'INTERNAL', :category_id, :material_type, :uom_id,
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
                    "description": f"{MARKER} catalogue item",
                    "category_id": category_ids[category],
                    "material_type": material_type,
                    "uom_id": uom_ids[uom],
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

        category_count = conn.execute(
            text("select count(*) from inventory.material_categories where organization_id = :org_id"),
            {"org_id": org_id},
        ).scalar_one()
        material_count = conn.execute(
            text("select count(*) from inventory.materials where organization_id = :org_id"),
            {"org_id": org_id},
        ).scalar_one()
        request_count = conn.execute(
            text("select count(*) from inventory.stock_requests where organization_id = :org_id"),
            {"org_id": org_id},
        ).scalar_one()

    print(
        f"catalogue seed complete: categories_created={created_categories} "
        f"materials_created={created_materials} categories={category_count} "
        f"materials={material_count} requests_unchanged={request_count}"
    )


if __name__ == "__main__":
    main()
