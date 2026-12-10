"""Canonical MaintOps Preventive Maintenance Group & Checkpoint Catalogue seed data.

Source of truth:
    ``docs/architecture/preventive-maintenance/01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md``
    (Reference version 1.2, derived from ``Preventive_Maintenance_Checklists_Categorized.docx``).

Contains exactly:
- 9 standard maintenance groups in canonical order.
- 119 standard checkpoint library entries preserving exact wording, sequence,
  and source document/page provenance.

STRICT PHASE 1 RULE:
- Zero frequency, interval, recurrence, or ``source_frequency_note`` data is
  present in this module. Frequency is configured exclusively at PM assignment
  time in later phases.
"""

from __future__ import annotations

from dataclasses import dataclass

CANONICAL_SOURCE_DOCUMENT = "Preventive_Maintenance_Checklists_Categorized.docx"


@dataclass(frozen=True, slots=True)
class GroupSeedSpec:
    """Immutable seed specification for a canonical checklist group."""

    code: str
    name: str
    display_order: int
    description: str | None = None


@dataclass(frozen=True, slots=True)
class CheckpointLibrarySeedSpec:
    """Immutable seed specification for a canonical checkpoint library entry."""

    code: str
    group_code: str
    display_order: int
    description: str
    source_document: str
    source_pages: str


STANDARD_CHECKLIST_GROUPS: tuple[GroupSeedSpec, ...] = (
    GroupSeedSpec(
        code="CLEANING_HOUSEKEEPING",
        name="Cleaning & Housekeeping",
        display_order=1,
    ),
    GroupSeedSpec(
        code="LUBRICATION_GREASING",
        name="Lubrication & Greasing",
        display_order=2,
    ),
    GroupSeedSpec(
        code="OIL_COOLANT_FLUID_MANAGEMENT",
        name="Oil, Coolant & Other Fluid Management",
        display_order=3,
    ),
    GroupSeedSpec(
        code="FILTRATION_STRAINERS",
        name="Filtration & Strainers",
        display_order=4,
    ),
    GroupSeedSpec(
        code="MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        name="Mechanical Inspection, Wear & Replacement",
        display_order=5,
    ),
    GroupSeedSpec(
        code="ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        name="Alignment, Leveling, Geometry & Calibration",
        display_order=6,
    ),
    GroupSeedSpec(
        code="HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        name="Hydraulic & Pneumatic System Checks",
        display_order=7,
    ),
    GroupSeedSpec(
        code="ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        name="Electrical, Controls & Safety Devices",
        display_order=8,
    ),
    GroupSeedSpec(
        code="FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        name="Functional / General Condition Checks",
        display_order=9,
    ),
)

_RAW_CHECKPOINT_ROWS: tuple[tuple[str, str, str], ...] = (
    # 1. Cleaning & Housekeeping (16)
    (
        "CLEANING_HOUSEKEEPING",
        "Clean the machine / machine bed / machine surfaces.",
        "Pages 4\u20136, 10, 12, 14, 16, 20\u201322, 24, 26\u201328, 35, 42",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean the work area and grinding area to prevent contamination; clean accessories.",
        "Pages 24, 27\u201328",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Remove chips and dust from the machine.",
        "Page 35",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean floodlight protective glass.",
        "Pages 1, 21\u201322",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean coolant tank.",
        "Pages 18, 35\u201337",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean coolant tank and filter.",
        "Pages 8\u201310, 17",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean coolant tank filter.",
        "Page 7",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean AC filter.",
        "Pages 24, 34",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean electrical cabinet filters.",
        "Page 35",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean electrical panel air filters.",
        "Page 18",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean lubrication unit.",
        "Page 35",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean spindle filter paper.",
        "Page 38",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean suction strainers in the power pack.",
        "Page 19",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean and lubricate rolling guides / axis guideways.",
        "Page 11",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean and lubricate slides and table after use.",
        "Pages 27\u201328",
    ),
    (
        "CLEANING_HOUSEKEEPING",
        "Clean and oil the machine thoroughly.",
        "Pages 5\u20136",
    ),
    # 2. Lubrication & Greasing (19)
    (
        "LUBRICATION_GREASING",
        "Check lubrication oil level in the pump / reservoir and top up when below minimum.",
        "Pages 2, 5\u201310, 16\u201319, 21\u201322, 24, 26\u201328, 36\u201339",
    ),
    (
        "LUBRICATION_GREASING",
        "Check lubrication pump operation (ON status).",
        "Page 7",
    ),
    (
        "LUBRICATION_GREASING",
        "Clean and refill lubrication oil in the pump.",
        "Page 16",
    ),
    (
        "LUBRICATION_GREASING",
        "Check lubrication oil flow at all lubrication points.",
        "Page 19",
    ),
    (
        "LUBRICATION_GREASING",
        "Check lubrication of guideways and ball screws.",
        "Page 1",
    ),
    (
        "LUBRICATION_GREASING",
        "Lubricate sliding, rotating, moving parts, slides, shafts, racks, and guideways.",
        "Pages 4, 12, 14, 25, 27\u201328, 31\u201332",
    ),
    (
        "LUBRICATION_GREASING",
        "Apply grease through grease nozzle / grease using a gun.",
        "Pages 21\u201322, 25",
    ),
    (
        "LUBRICATION_GREASING",
        "Check grease level and top up the lubrication reservoir when required.",
        "Pages 11, 38\u201339, 41",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease spindle bearings.",
        "Page 16",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease roller pillow block.",
        "Pages 13, 15",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease motors / main motor.",
        "Pages 19, 29",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease gear trains.",
        "Page 30",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease and lubricate arm traverse motor and drill head motor.",
        "Pages 31\u201332",
    ),
    (
        "LUBRICATION_GREASING",
        "Grease drilling spindle bearings.",
        "Pages 31\u201332",
    ),
    (
        "LUBRICATION_GREASING",
        "Lubricate all levers.",
        "Pages 20, 26",
    ),
    (
        "LUBRICATION_GREASING",
        "Lubricate spindle.",
        "Pages 29\u201330",
    ),
    (
        "LUBRICATION_GREASING",
        "Lubricate pneumatic components and air connections.",
        "Page 25",
    ),
    (
        "LUBRICATION_GREASING",
        "Check lubrication pump for oil leakage or pipe damage.",
        "Page 7",
    ),
    (
        "LUBRICATION_GREASING",
        "Replace lubrication system distributor pistons.",
        "Page 19",
    ),
    # 3. Oil, Coolant & Other Fluid Management (16)
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check hydraulic oil level.",
        (
            "Pages 2\u20133, 6, 8\u201310, 12\u201315, 18\u201320, 23\u201324, 26, "
            "29\u201330, 33\u201334, 36\u201337, 40\u201341, 43, 46"
        ),
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Top up hydraulic power-pack oil.",
        "Pages 38\u201339, 41",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Change hydraulic oil.",
        "Pages 19, 36\u201337",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check lubrication oil level.",
        "Pages 2, 5\u201310, 16\u201319, 21\u201322, 24, 26\u201328, 35\u201339",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check spindle oil / spindle cooling oil level.",
        "Pages 2, 20, 26, 33, 38, 44",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Top up spindle coolant / spindle cooling fluid.",
        "Pages 38\u201339",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check coolant level.",
        "Pages 5\u20137, 12, 14, 18, 20, 23\u201324, 33\u201334, 36\u201339, 44",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check coolant condition and change when odour is detected.",
        "Pages 2\u20133",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Change coolant oil.",
        "Pages 20, 36\u201337, 2\u20133",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Drain coolant and clean the conveyor after operating hours.",
        "Page 34",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check gear-box oil level.",
        "Pages 12, 14",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Change feed gear-box oil (X, Y and Z axes) and spindle gear-box oil.",
        "Page 16",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check cutting oil, gear-box oil and lubrication oil levels.",
        "Page 30",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check oil and coolant leakage.",
        "Page 35",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Check oil level and refill when below minimum.",
        "Pages 1, 5\u20136, 16, 21\u201322",
    ),
    (
        "OIL_COOLANT_FLUID_MANAGEMENT",
        "Top up hydraulic oil.",
        "Page 40",
    ),
    # 4. Filtration & Strainers (12)
    (
        "FILTRATION_STRAINERS",
        "Replace dirty filters in hydraulic power packs.",
        "Page 1",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check / replace hydraulic power-pack filter element.",
        "Page 19",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check and change hydraulic return-line filter element.",
        "Page 18",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check and clean oil filter element.",
        "Pages 8\u201310, 17",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check filter element.",
        "Pages 13, 15",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check and clean air filter element.",
        "Page 7",
    ),
    (
        "FILTRATION_STRAINERS",
        "Check generator air filters.",
        "Page 11",
    ),
    (
        "FILTRATION_STRAINERS",
        "Clean coolant tank filter.",
        "Pages 7\u201310",
    ),
    (
        "FILTRATION_STRAINERS",
        "Clean spindle filter paper.",
        "Page 38",
    ),
    (
        "FILTRATION_STRAINERS",
        "Clean electrical cabinet / panel air filters.",
        "Pages 18, 35",
    ),
    (
        "FILTRATION_STRAINERS",
        "Clean AC filter.",
        "Pages 24, 34",
    ),
    (
        "FILTRATION_STRAINERS",
        "Clean suction strainers in power pack.",
        "Page 19",
    ),
    # 5. Mechanical Inspection, Wear & Replacement (22)
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Inspect belts for wear and tear; replace if necessary.",
        "Pages 4, 8\u201310, 13, 15, 27\u201328",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check belt tension (including spindle-drive and motor belts).",
        "Pages 5\u20136, 18, 27\u201328",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check bearings for wear and tear.",
        "Pages 13, 15, 27\u201328",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check gears for wear and tear.",
        "Pages 27\u201328",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check wear and tear of chip brush.",
        "Pages 12, 14",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        (
            "Check wipers / wiping rings on spindle, flanges and guideways; "
            "replace if damaged or leaking."
        ),
        "Pages 1, 18",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check suspension rope.",
        "Page 1",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check nuts, bolts, grub screws and fittings for tightness.",
        "Pages 12, 14",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check hydraulic fittings and seals.",
        "Pages 13, 15",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        (
            "Check hydraulic connecting pipes and lubrication-system pipes "
            "for condition / loose connections."
        ),
        "Pages 7\u20138, 19",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Replace tool-clamp cylinder.",
        "Page 7",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check carbide block and pads.",
        "Pages 12, 14",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check cutting tools; sharpen or replace as needed.",
        "Page 4",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check grinding wheel condition; redress if required.",
        "Page 3",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check grinding wheels.",
        "Page 45",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check wheel head / face grinder / reversing head / truing device.",
        "Pages 20, 26, 29",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check wheel heat.",
        "Page 26",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check spindle condition.",
        "Page 35",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check work head and wheel head condition.",
        "Page 23",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check magnetic clamp operation.",
        "Page 33",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check co-centre chuck condition.",
        "Page 29",
    ),
    (
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT",
        "Check chiller unit operation.",
        "Page 33",
    ),
    # 6. Alignment, Leveling, Geometry & Calibration (8)
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Check and adjust machine / component alignment.",
        "Page 4",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Check blade alignment.",
        "Pages 12, 14",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Check pulley alignment.",
        "Pages 12, 14",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Check axis slide / guideway measurement.",
        "Pages 7\u201310, 17",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Level the machine using a level gauge and adjust if required.",
        "Pages 7, 19",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Perform machine accuracy calibration check.",
        "Page 35",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Perform in-depth inspection and adjustment of gibs, tailstock and cross-slide.",
        "Pages 4, 21\u201322",
    ),
    (
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION",
        "Check upper table travel / movement in both directions.",
        "Page 23",
    ),
    # 7. Hydraulic & Pneumatic System Checks (7)
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check hydraulic pressure / pressure gauge.",
        "Pages 20, 24, 34",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check air pressure; verify that pressure is available / correct.",
        "Pages 5\u20137",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check air pressure switch.",
        "Page 11",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check pneumatic hoses and air connections.",
        "Pages 23, 25",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check hydraulic oil pressure and hydraulic system status.",
        "Pages 20, 24, 34",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check hydraulic fittings, seals, connecting pipes and leaks.",
        "Pages 13, 15, 35",
    ),
    (
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS",
        "Check loose connections in hydraulic and lubrication systems.",
        "Page 19",
    ),
    # 8. Electrical, Controls & Safety Devices (12)
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Verify electrical connections and inspect for loose terminals / wires.",
        "Pages 4, 13, 15, 19, 21\u201322",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check electrical cabinet dust, connectors and terminals.",
        "Pages 7\u20138, 17",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check electrical fuses and relay panel.",
        "Page 18",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check electrical panel cooling fans.",
        "Page 18",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check limit switches and their looseness.",
        "Pages 3, 7\u20138, 17",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check emergency stop button operation.",
        "Pages 24, 34",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check fire detector operation.",
        "Page 11",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check tank-door detector.",
        "Page 11",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check work-tank level floats.",
        "Page 11",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Replace backup battery.",
        "Page 19",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Check operating switches.",
        "Page 23",
    ),
    (
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES",
        "Replace floodlight bulb.",
        "Page 1",
    ),
    # 9. Functional / General Condition Checks (7)
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Perform general physical observation of the equipment.",
        "Page 26",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Check lubrication pump operation.",
        "Page 7",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Check coolant pump operation.",
        "Page 7",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Check motors and motor condition.",
        "Pages 19, 26",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Check generator air-filter condition.",
        "Page 11",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Check operating condition of the reversing head and truing device.",
        "Page 29",
    ),
    (
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS",
        "Arrange professional inspection for CNC / precision equipment.",
        "Page 4",
    ),
)


def _build_checkpoint_specs() -> tuple[CheckpointLibrarySeedSpec, ...]:
    group_counters: dict[str, int] = {}
    specs: list[CheckpointLibrarySeedSpec] = []
    for idx, (group_code, description, source_pages) in enumerate(_RAW_CHECKPOINT_ROWS, start=1):
        group_counters[group_code] = group_counters.get(group_code, 0) + 1
        specs.append(
            CheckpointLibrarySeedSpec(
                code=f"CHKLIB-{idx:03d}",
                group_code=group_code,
                display_order=group_counters[group_code],
                description=description,
                source_document=CANONICAL_SOURCE_DOCUMENT,
                source_pages=source_pages,
            )
        )
    return tuple(specs)


STANDARD_CHECKPOINT_LIBRARY_ITEMS: tuple[CheckpointLibrarySeedSpec, ...] = _build_checkpoint_specs()
