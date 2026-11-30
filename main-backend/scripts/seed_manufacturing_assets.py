"""Local Manufacturing Asset Demo Data Seeder for MaintOps.

Populates realistic manufacturing Assets into `generic_cmms_v1` using the canonical
AssetService domain layer and approved Asset Code generator (`core.asset_code_seq`).

Usage:
    # Dry run (inspection and validation only, no writes)
    python scripts/seed_manufacturing_assets.py --dry-run

    # Apply seeding
    python scripts/seed_manufacturing_assets.py --apply
"""

from __future__ import annotations

import argparse
import asyncio
import os
import sys
from datetime import date, datetime
from typing import Any
from uuid import UUID

if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())

from dotenv import load_dotenv

# Ensure main-backend is on python path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.core.config import Settings
from app.database.session import _build_engine
from app.modules.assets.enums import AssetLevel, AssetStatus, CriticalityRating
from app.modules.assets.models.asset import Asset
from app.modules.assets.repositories.asset_repository import AssetRepository
from app.modules.assets.repositories.category_repository import CategoryRepository
from app.modules.assets.repositories.hierarchy_repository import HierarchyRepository
from app.modules.assets.schemas.asset import AssetCreateRequest
from app.modules.assets.services.asset_service import AssetService
from app.modules.assets.services.hierarchy_service import HierarchyService
from app.modules.locations.repositories.location_repository import LocationRepository
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker


# ── Canonical Seed Manifest Definition ────────────────────────────────────────

DEMO_ASSETS_MANIFEST: list[dict[str, Any]] = [
    # ── Group 1: CNC Machining Line Hierarchy ──────────────────────────────────
    {
        "manifest_id": "GRP1-PARENT",
        "name": "CNC Automated Machining Line - LINE-01",
        "description": "High-precision multi-axis machining line for powertrain and aerospace components.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.LINE,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-000002",  # Phase Line 1 (CMF Building)
        "department_code": "MECH-MAINT",
        "parent_manifest_id": None,
        "manufacturer": "DMG MORI",
        "model": "DMC Production Cell 85",
        "serial_number": "DMG-2023-MC-8501",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 3, 15),
        "commissioning_date": date(2023, 4, 1),
        "last_maintenance_date": date(2026, 10, 15),
        "next_maintenance_date": date(2026, 12, 15),
        "design_capacity": "120",
        "capacity_unit": "parts/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 0.5,
        "technical_specifications": "Cell configuration: 3 CNC stations, unified Siemens Sinumerik 840D control, central coolant loop 1500L, automated chip evacuation.",
    },
    {
        "manifest_id": "GRP1-CHILD-1",
        "name": "CNC Vertical Machining Center - VMC-01",
        "description": "5-axis vertical machining center equipped for titanium and aerospace alloy profiling.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000002",
        "department_code": "MECH-MAINT",
        "parent_manifest_id": "GRP1-PARENT",
        "manufacturer": "Haas Automation",
        "model": "VF-4SS",
        "serial_number": "HAAS-2023-VF4-9912",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 4, 5),
        "commissioning_date": date(2023, 4, 20),
        "last_maintenance_date": date(2026, 11, 1),
        "next_maintenance_date": date(2026, 12, 20),
        "design_capacity": "45",
        "capacity_unit": "parts/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 1.33,
        "technical_specifications": "X: 1270mm, Y: 660mm, Z: 635mm, 12,000 RPM inline direct-drive spindle, 30+1 side-mount tool changer, 30 HP vector drive.",
    },
    {
        "manifest_id": "GRP1-CHILD-1-COMP",
        "name": "High-Speed Spindle Unit - SPN-01",
        "description": "Ceramic bearing high-frequency electrospindle for VMC-01.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.COMPONENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000002",
        "department_code": "MECH-MAINT",
        "parent_manifest_id": "GRP1-CHILD-1",
        "manufacturer": "Fischer Spindle Group",
        "model": "MFD-180",
        "serial_number": "FSG-SPN-2023-088",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 4, 10),
        "commissioning_date": date(2023, 4, 20),
        "last_maintenance_date": date(2026, 10, 28),
        "next_maintenance_date": date(2027, 1, 15),
        "design_capacity": "18000",
        "capacity_unit": "RPM",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "HSK-A63 taper, maximum speed 18,000 RPM, rated power 25 kW, integrated closed-circuit oil-air lubrication with vibration sensors.",
    },
    {
        "manifest_id": "GRP1-CHILD-2",
        "name": "CNC Horizontal Machining Center - HMC-01",
        "description": "Twin pallet horizontal machining center for heavy cast iron blocks.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000002",
        "department_code": "MECH-MAINT",
        "parent_manifest_id": "GRP1-PARENT",
        "manufacturer": "Makino",
        "model": "a61nx",
        "serial_number": "MAK-2022-A61-0422",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 9, 10),
        "commissioning_date": date(2022, 10, 1),
        "last_maintenance_date": date(2026, 9, 20),
        "next_maintenance_date": date(2026, 12, 1),
        "design_capacity": "35",
        "capacity_unit": "parts/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 1.71,
        "technical_specifications": "Pallet size 500x500mm, dual pallet shuttle, 14,000 RPM 50-taper spindle, 60-tool matrix magazine, Renishaw OMP60 optical probe.",
    },
    {
        "manifest_id": "GRP1-CHILD-3",
        "name": "CNC Turning Center - CNC-LATHE-01",
        "description": "Slant-bed CNC lathe with live tooling and programmable tailstock.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000002",
        "department_code": "MECH-MAINT",
        "parent_manifest_id": "GRP1-PARENT",
        "manufacturer": "Doosan Machine Tools",
        "model": "PUMA 2600LY",
        "serial_number": "DOOSAN-2023-P26-107",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 5, 12),
        "commissioning_date": date(2023, 6, 1),
        "last_maintenance_date": date(2026, 10, 10),
        "next_maintenance_date": date(2026, 12, 30),
        "design_capacity": "50",
        "capacity_unit": "parts/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 1.2,
        "technical_specifications": "Max turning diameter 376mm, turning length 1280mm, 12-station BMT65 turret with Y-axis capability +/- 50mm, 4000 RPM main spindle.",
    },

    # ── Group 2: Compressed Air Utilities Station Hierarchy ───────────────────
    {
        "manifest_id": "GRP2-PARENT",
        "name": "Compressed Air Utility Station - CAUS-01",
        "description": "Central plant compressed air supply system servicing manufacturing bays.",
        "category_name": "Compressors & Pneumatics",
        "asset_level": AssetLevel.STATION,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000010",  # ASMP Plant
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "Atlas Copco Systems",
        "model": "SmartAir Central Hub 200",
        "serial_number": "AC-CAUS-2022-001",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 1, 15),
        "commissioning_date": date(2022, 2, 1),
        "last_maintenance_date": date(2026, 11, 10),
        "next_maintenance_date": date(2026, 12, 10),
        "design_capacity": "1200",
        "capacity_unit": "CFM",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Plant header pressure 7.5 bar, duplex rotary screw configuration with variable speed drive, integrated central sequencer ES16.",
    },
    {
        "manifest_id": "GRP2-CHILD-1",
        "name": "Industrial Air Compressor - AC-01",
        "description": "Oil-injected rotary screw air compressor with integrated inverter drive.",
        "category_name": "Compressors & Pneumatics",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000010",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": "GRP2-PARENT",
        "manufacturer": "Atlas Copco",
        "model": "GA 75 VSD+",
        "serial_number": "AC-GA75-2022-7741",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 1, 20),
        "commissioning_date": date(2022, 2, 1),
        "last_maintenance_date": date(2026, 11, 10),
        "next_maintenance_date": date(2026, 12, 10),
        "design_capacity": "550",
        "capacity_unit": "CFM",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Motor rating 75 kW (100 HP), operating pressure range 4 to 13 bar, permanent magnet iPM motor, acoustic enclosure 67 dB(A).",
    },
    {
        "manifest_id": "GRP2-CHILD-2",
        "name": "Refrigerated Air Dryer - AD-01",
        "description": "Cycling refrigerated compressed air dryer with zero-loss condensate drain.",
        "category_name": "Compressors & Pneumatics",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-0000010",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": "GRP2-PARENT",
        "manufacturer": "Ingersoll Rand",
        "model": "Sub-Freezer D720IN",
        "serial_number": "IR-AD-2022-0941",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 1, 22),
        "commissioning_date": date(2022, 2, 1),
        "last_maintenance_date": date(2026, 9, 15),
        "next_maintenance_date": date(2026, 12, 15),
        "design_capacity": "600",
        "capacity_unit": "CFM",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Pressure dew point +3 deg C, R410A refrigerant, microchannel heat exchanger, programmable electronic drain valve.",
    },
    {
        "manifest_id": "GRP2-CHILD-3",
        "name": "Compressed Air Receiver Tank - ART-01",
        "description": "Vertical pressure vessel buffer for plant pneumatic pulsation dampening.",
        "category_name": "Compressors & Pneumatics",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-0000010",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": "GRP2-PARENT",
        "manufacturer": "Manchester Tank",
        "model": "V-5000L-11BAR",
        "serial_number": "MT-PV-2022-5501",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 1, 25),
        "commissioning_date": date(2022, 2, 1),
        "last_maintenance_date": date(2026, 8, 20),
        "next_maintenance_date": date(2027, 2, 20),
        "design_capacity": "5000",
        "capacity_unit": "Liters",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Capacity 5000 Liters, design pressure 11.0 bar, ASME Section VIII Div 1 certified, epoxy interior lining, dual spring safety valves.",
    },

    # ── Group 3: Material Handling Transfer Line Hierarchy ────────────────────
    {
        "manifest_id": "GRP3-PARENT",
        "name": "Automated Material Handling Line - MHL-01",
        "description": "Continuous intra-plant pallet routing and transfer conveyor line.",
        "category_name": "Conveyor Systems",
        "asset_level": AssetLevel.LINE,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-0000020",  # Phase Line 2 (NMTC)
        "department_code": "SMPM",
        "parent_manifest_id": None,
        "manufacturer": "Interroll Group",
        "model": "MCP Modular Conveyor Platform",
        "serial_number": "INT-MHL-2023-01",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 6, 10),
        "commissioning_date": date(2023, 7, 1),
        "last_maintenance_date": date(2026, 10, 20),
        "next_maintenance_date": date(2026, 12, 20),
        "design_capacity": "450",
        "capacity_unit": "pallets/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 0.13,
        "technical_specifications": "Total length 65m, 24V DC RollerDrive modules, Profinet bus integration, barcode scanners for automatic diverter routing.",
    },
    {
        "manifest_id": "GRP3-CHILD-1",
        "name": "Heavy Duty Belt Conveyor - BC-01",
        "description": "Primary incline feeder belt conveyor with vulcanized cleats.",
        "category_name": "Conveyor Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-0000020",
        "department_code": "SMPM",
        "parent_manifest_id": "GRP3-PARENT",
        "manufacturer": "Dorner",
        "model": "2200 Series Heavy",
        "serial_number": "DOR-BC-2023-412",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 6, 12),
        "commissioning_date": date(2023, 7, 1),
        "last_maintenance_date": date(2026, 10, 20),
        "next_maintenance_date": date(2026, 12, 20),
        "design_capacity": "60",
        "capacity_unit": "m/min",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Width 800mm, length 18m, 3-ply PVC antistatic belt, Nord gearmotor 4.0 kW with SEW frequency inverter.",
    },
    {
        "manifest_id": "GRP3-CHILD-2",
        "name": "Motorized Roller Conveyor - RC-01",
        "description": "Zero-pressure accumulation motorized roller conveyor bed.",
        "category_name": "Conveyor Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-0000020",
        "department_code": "SMPM",
        "parent_manifest_id": "GRP3-PARENT",
        "manufacturer": "Hytrol",
        "model": "190-E24EZ",
        "serial_number": "HYT-RC-2023-908",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 6, 15),
        "commissioning_date": date(2023, 7, 1),
        "last_maintenance_date": date(2026, 10, 22),
        "next_maintenance_date": date(2026, 12, 22),
        "design_capacity": "300",
        "capacity_unit": "pallets/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Zone length 750mm, 1.9in dia galvanized rollers, 24V DC brushless motor rollers per zone, photo-eye sensor array.",
    },
    {
        "manifest_id": "GRP3-CHILD-3",
        "name": "Industrial Screw Conveyor - SC-01",
        "description": "Enclosed stainless steel screw auger for metal machining chip transfer.",
        "category_name": "Conveyor Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-0000020",
        "department_code": "SMPM",
        "parent_manifest_id": "GRP3-PARENT",
        "manufacturer": "Martin Sprocket & Gear",
        "model": "SC-12-SS304",
        "serial_number": "MSG-SC-2023-118",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 6, 18),
        "commissioning_date": date(2023, 7, 1),
        "last_maintenance_date": date(2026, 9, 30),
        "next_maintenance_date": date(2026, 12, 30),
        "design_capacity": "15",
        "capacity_unit": "m3/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Diameter 300mm, trough length 12m, flight pitch 250mm, 5.5 kW TEFC drive with torque limiter and zero-speed switch.",
    },

    # ── Group 4: Quality Inspection Metrology Station Hierarchy ───────────────
    {
        "manifest_id": "GRP4-PARENT",
        "name": "Precision Metrology Station - PMS-01",
        "description": "Climate-controlled metrology laboratory station for first-article and batch verification.",
        "category_name": "Quality Control Equipment",
        "asset_level": AssetLevel.STATION,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000004",  # Area (smddc)
        "department_code": "SMPM",
        "parent_manifest_id": None,
        "manufacturer": "CleanRoom Engineering",
        "model": "ISO Class 7 Lab Station",
        "serial_number": "CRE-MS-2024-004",
        "year_of_manufacture": 2024,
        "installation_date": date(2024, 2, 10),
        "commissioning_date": date(2024, 2, 28),
        "last_maintenance_date": date(2026, 11, 1),
        "next_maintenance_date": date(2026, 12, 1),
        "design_capacity": "20",
        "capacity_unit": "audits/day",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Temperature 20 deg C +/- 0.5C, RH 45% +/- 5%, seismic vibration isolation granite plinths, clean dry air supply.",
    },
    {
        "manifest_id": "GRP4-CHILD-1",
        "name": "CNC Coordinate Measuring Machine - CMM-01",
        "description": "High-accuracy portal bridge coordinate measuring machine with scanning probe.",
        "category_name": "Quality Control Equipment",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000004",
        "department_code": "SMPM",
        "parent_manifest_id": "GRP4-PARENT",
        "manufacturer": "ZEISS",
        "model": "PRISMO ultra 9/12/7",
        "serial_number": "ZEISS-CMM-2024-811",
        "year_of_manufacture": 2024,
        "installation_date": date(2024, 2, 15),
        "commissioning_date": date(2024, 2, 28),
        "last_maintenance_date": date(2026, 11, 1),
        "next_maintenance_date": date(2027, 2, 1),
        "design_capacity": "8",
        "capacity_unit": "parts/hr",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 7.5,
        "technical_specifications": "Measuring range 900x1200x700mm, length measurement error 0.5 + L/500 um, VAST gold active scanning probe head, CALYPSO 2024 software.",
    },
    {
        "manifest_id": "GRP4-CHILD-2",
        "name": "Surface Roughness Tester - SRT-01",
        "description": "High-precision stylus instrument for 2D/3D surface texture and roughness analysis.",
        "category_name": "Quality Control Equipment",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000004",
        "department_code": "SMPM",
        "parent_manifest_id": "GRP4-PARENT",
        "manufacturer": "Mitutoyo",
        "model": "Surftest SJ-410",
        "serial_number": "MIT-SRT-2024-302",
        "year_of_manufacture": 2024,
        "installation_date": date(2024, 3, 1),
        "commissioning_date": date(2024, 3, 5),
        "last_maintenance_date": date(2026, 10, 5),
        "next_maintenance_date": date(2027, 3, 5),
        "design_capacity": "30",
        "capacity_unit": "tests/hr",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 2.0,
        "technical_specifications": "Measuring range 25mm traverse, resolution 0.000125 um, skidless measurement capability, touchscreen display and thermal printer.",
    },

    # ── Group 5: Heavy Forming & Primary Production Assets (Standalone) ───────
    {
        "manifest_id": "STN-HP-250T",
        "name": "Hydraulic Press - HP-250T-01",
        "description": "Four-column hydraulic forming and stamping press.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000006",  # Phase Line 1 (NMTC)
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "Schuler Group",
        "model": "H-250-4C",
        "serial_number": "SCH-HP-2021-9982",
        "year_of_manufacture": 2021,
        "installation_date": date(2021, 5, 10),
        "commissioning_date": date(2021, 6, 1),
        "last_maintenance_date": date(2026, 10, 12),
        "next_maintenance_date": date(2026, 12, 12),
        "design_capacity": "250",
        "capacity_unit": "Tons",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 0.4,
        "technical_specifications": "Nominal press capacity 2500 kN, bed size 1400x1200mm, stroke 600mm, daylight 1000mm, proportional hydraulic control with Rexroth valves.",
    },
    {
        "manifest_id": "STN-RWC-01",
        "name": "Robotic Welding Cell - RWC-01",
        "description": "Turnkey robotic MIG welding cell with dual station headstock/tailstock positioners.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.STATION,
        "status": AssetStatus.UNDER_MAINTENANCE,  # Operational Status variation
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000006",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "FANUC",
        "model": "ARC Mate 120iD/12L",
        "serial_number": "FAN-ARC-2023-4011",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 7, 10),
        "commissioning_date": date(2023, 8, 1),
        "last_maintenance_date": date(2026, 11, 20),
        "next_maintenance_date": date(2026, 11, 30),
        "design_capacity": "15",
        "capacity_unit": "assemblies/hr",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": 4.0,
        "technical_specifications": "6-axis articulated robot, 12 kg payload, 2272mm reach, Fronius TPS 500i digital power source, integrated safety light curtains and fume extraction.",
    },
    {
        "manifest_id": "STN-MIG-01",
        "name": "MIG Welding Machine - MIG-01",
        "description": "Heavy-duty multiprocess synergic MIG/MAG welding inverter station.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000006",
        "department_code": None,  # Intentionally NULL department
        "parent_manifest_id": None,
        "manufacturer": "Miller Electric",
        "model": "Continuum 500",
        "serial_number": "MIL-MIG-2022-6712",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 4, 15),
        "commissioning_date": date(2022, 5, 1),
        "last_maintenance_date": date(2026, 9, 10),
        "next_maintenance_date": date(2027, 1, 10),
        "design_capacity": "500",
        "capacity_unit": "Amps",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "500A at 100% duty cycle, advanced Accu-Pulse process, integrated wire feeder, water-cooled torch assembly with remote pendant.",
    },
    {
        "manifest_id": "STN-SGM-01",
        "name": "Surface Grinding Machine - SGM-01",
        "description": "Precision horizontal-spindle rotary table surface grinder.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.INACTIVE,  # Operational Status variation
        "criticality": CriticalityRating.LOW,
        "location_code": "LOC-000006",
        "department_code": "hub",
        "parent_manifest_id": None,
        "manufacturer": "Chevalier",
        "model": "FSG-3A1224",
        "serial_number": "CHEV-SGM-2020-0091",
        "year_of_manufacture": 2020,
        "installation_date": date(2020, 8, 12),
        "commissioning_date": date(2020, 9, 1),
        "last_maintenance_date": date(2026, 7, 15),
        "next_maintenance_date": date(2027, 1, 15),
        "design_capacity": "25",
        "capacity_unit": "parts/shift",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 15.0,
        "technical_specifications": "Chuck size 300x600mm, automatic 3-axis feed, spindle power 5 HP, wheel diameter 355mm, digital readout resolution 1 um.",
    },
    {
        "manifest_id": "STN-UMM-01",
        "name": "Universal Milling Machine - UMM-01",
        "description": "Toolroom manual universal milling machine with swivelling vertical head.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000008",  # Area (Aerospace)
        "department_code": "hub",
        "parent_manifest_id": None,
        "manufacturer": "Bridgeport",
        "model": "Series I Standard",
        "serial_number": "BRG-UMM-2019-3312",
        "year_of_manufacture": 2019,
        "installation_date": date(2019, 10, 5),
        "commissioning_date": date(2019, 10, 20),
        "last_maintenance_date": date(2026, 8, 5),
        "next_maintenance_date": date(2027, 2, 5),
        "design_capacity": "15",
        "capacity_unit": "parts/shift",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 25.0,
        "technical_specifications": "Table size 1270x230mm, spindle taper R8, variable speed 60-4200 RPM, 3-axis Acu-Rite digital readout.",
    },
    {
        "manifest_id": "STN-IMM-01",
        "name": "Injection Moulding Machine - IMM-01",
        "description": "All-electric high-precision plastic injection moulding machine.",
        "category_name": "Production Machinery",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000008",
        "department_code": "SMPM",
        "parent_manifest_id": None,
        "manufacturer": "Engel",
        "model": "e-motion 160/55",
        "serial_number": "ENG-IMM-2023-5510",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 8, 1),
        "commissioning_date": date(2023, 8, 20),
        "last_maintenance_date": date(2026, 11, 5),
        "next_maintenance_date": date(2026, 12, 5),
        "design_capacity": "320",
        "capacity_unit": "cycles/hr",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": 0.187,
        "technical_specifications": "Clamping force 1600 kN, tie bar spacing 520x520mm, screw diameter 35mm, max shot weight 130g PS, CC300 control interface.",
    },

    # ── Group 6: Central Plant Utilities & Power Infrastructure ───────────────
    {
        "manifest_id": "STN-CT-01",
        "name": "Induced Draft Cooling Tower - CT-01",
        "description": "Counterflow fiberglass cooling tower servicing process cooling circuits.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-0000040",  # Area 2 (Aerospace)
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "SPX Marley",
        "model": "NC8402",
        "serial_number": "MRY-CT-2021-1201",
        "year_of_manufacture": 2021,
        "installation_date": date(2021, 3, 10),
        "commissioning_date": date(2021, 4, 1),
        "last_maintenance_date": date(2026, 10, 1),
        "next_maintenance_date": date(2027, 1, 1),
        "design_capacity": "350",
        "capacity_unit": "TR",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Nominal thermal capacity 350 tons, water flow 1050 GPM, 15 HP premium efficiency fan motor, film-fill PVC matrix with drift eliminators.",
    },
    {
        "manifest_id": "STN-CH-01",
        "name": "Industrial Water-Cooled Chiller - CH-01",
        "description": "Central plant centrifugal liquid chiller providing chilled water for plant HVAC and equipment.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000040",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "Carrier",
        "model": "AquaEdge 19DV",
        "serial_number": "CAR-CH-2022-8819",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 2, 10),
        "commissioning_date": date(2022, 3, 1),
        "last_maintenance_date": date(2026, 11, 1),
        "next_maintenance_date": date(2026, 12, 1),
        "design_capacity": "500",
        "capacity_unit": "TR",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Refrigerant R-1233zd(E) low GWP, dual-stage ceramic bearing compressor, variable speed drive, chilled water leaving temp 6.7 deg C.",
    },
    {
        "manifest_id": "STN-ET-01",
        "name": "Electrical Step-Down Transformer - ET-01",
        "description": "Substation primary distribution oil-immersed power transformer.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000040",
        "department_code": "11",  # Department 11
        "parent_manifest_id": None,
        "manufacturer": "ABB",
        "model": "Resibloc 2000",
        "serial_number": "ABB-TR-2020-0045",
        "year_of_manufacture": 2020,
        "installation_date": date(2020, 6, 1),
        "commissioning_date": date(2020, 6, 25),
        "last_maintenance_date": date(2026, 6, 15),
        "next_maintenance_date": date(2027, 6, 15),
        "design_capacity": "2000",
        "capacity_unit": "kVA",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Primary voltage 11 kV, secondary voltage 415V 50Hz, Dyn11 vector group, ONAN cooling, mineral oil insulated with Buchholz relay.",
    },
    {
        "manifest_id": "STN-DG-01",
        "name": "Diesel Generator Backup Set - DG-01",
        "description": "Emergency standby diesel generator system with automatic transfer switch.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000030",  # Smart manufacture Plant
        "department_code": "11",
        "parent_manifest_id": None,
        "manufacturer": "Cummins Power Generation",
        "model": "C1250 D5",
        "serial_number": "CUM-DG-2021-9102",
        "year_of_manufacture": 2021,
        "installation_date": date(2021, 7, 10),
        "commissioning_date": date(2021, 8, 1),
        "last_maintenance_date": date(2026, 11, 15),
        "next_maintenance_date": date(2026, 12, 15),
        "design_capacity": "1250",
        "capacity_unit": "kVA",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Standby rating 1250 kVA / 1000 kW, engine KTA50-G3 16-cylinder turbocharged, Stamford alternator, PowerCommand 3.3 microprocessor control.",
    },
    {
        "manifest_id": "STN-IB-01",
        "name": "Industrial Steam Boiler - IB-01",
        "description": "High-efficiency natural gas fired three-pass firetube steam boiler.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.UNDER_MAINTENANCE,  # Operational Status variation
        "criticality": CriticalityRating.CRITICAL,
        "location_code": "LOC-0000030",
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "Cleaver-Brooks",
        "model": "CBMW-700-150",
        "serial_number": "CB-BLR-2021-4190",
        "year_of_manufacture": 2021,
        "installation_date": date(2021, 9, 1),
        "commissioning_date": date(2021, 9, 25),
        "last_maintenance_date": date(2026, 11, 25),
        "next_maintenance_date": date(2026, 12, 5),
        "design_capacity": "5000",
        "capacity_unit": "kg/hr",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Steam generation capacity 5000 kg/hr at 10.5 bar, modulating burner with O2 trim, economizer heat recovery system, dual water level controls.",
    },
    {
        "manifest_id": "STN-WTP-01",
        "name": "Central Water Treatment Plant - WTP-01",
        "description": "Reverse osmosis and demineralization water treatment facility for industrial boiler and cooling tower feed.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.PLANT,  # Asset Level variation: PLANT
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-0000030",
        "department_code": None,  # Intentionally NULL department
        "parent_manifest_id": None,
        "manufacturer": "Ecolab Nalco Water",
        "model": "PureWater RO-200",
        "serial_number": "NAL-WTP-2022-0051",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 5, 10),
        "commissioning_date": date(2022, 6, 1),
        "last_maintenance_date": date(2026, 10, 18),
        "next_maintenance_date": date(2026, 12, 18),
        "design_capacity": "20",
        "capacity_unit": "m3/hr",
        "planned_production_time_hours": 24.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Dual media sand filtration, activated carbon absorption, twin-pass reverse osmosis, EDI polishing module delivering conductivity < 0.1 uS/cm.",
    },

    # ── Group 7: Quality Inspection Tools & Metrology Devices ─────────────────
    {
        "manifest_id": "STN-DHG-01",
        "name": "Digital Height Gauge - DHG-01",
        "description": "High-precision motorized digital micro-height gauge for tool setting and shop-floor inspection.",
        "category_name": "Quality Control Equipment",
        "asset_level": AssetLevel.UNASSIGNED,  # Asset Level variation: UNASSIGNED
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.LOW,
        "location_code": "LOC-000004",  # Area (smddc)
        "department_code": "SMPM",
        "parent_manifest_id": None,
        "manufacturer": "Trimos",
        "model": "V7 700",
        "serial_number": "TRM-HG-2024-7711",
        "year_of_manufacture": 2024,
        "installation_date": date(2024, 4, 1),
        "commissioning_date": date(2024, 4, 5),
        "last_maintenance_date": date(2026, 10, 10),
        "next_maintenance_date": date(2027, 4, 10),
        "design_capacity": "700",
        "capacity_unit": "mm",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 1.0,
        "technical_specifications": "Measuring range 711mm, maximum permissible error 2 + L/400 um, air cushion displacement system, cast-iron granite base.",
    },
    {
        "manifest_id": "STN-RHT-01",
        "name": "Rockwell Hardness Tester - RHT-01",
        "description": "Digital motorized twin-scale superficial and regular Rockwell hardness testing machine.",
        "category_name": "Quality Control Equipment",
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.DECOMMISSIONED,  # Operational Status variation: DECOMMISSIONED
        "criticality": None,  # Criticality variation: NULL
        "location_code": "LOC-000004",
        "department_code": "hub",
        "parent_manifest_id": None,
        "manufacturer": "Wilson Instruments",
        "model": "Rockwell 574",
        "serial_number": "WIL-RHT-2017-0922",
        "year_of_manufacture": 2017,
        "installation_date": date(2017, 3, 15),
        "commissioning_date": date(2017, 4, 1),
        "last_maintenance_date": date(2025, 12, 10),
        "next_maintenance_date": None,
        "design_capacity": "40",
        "capacity_unit": "tests/hr",
        "planned_production_time_hours": None,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Preliminary test force 10 kgf, total test forces 60/100/150 kgf, dial gauge indicator, replaced by automated optical microhardness tester.",
    },

    # ── Group 8: Facility, Coating & Material Logistics (Unassigned Category Examples)
    {
        "manifest_id": "STN-IPB-01",
        "name": "Industrial Down-Draft Paint Booth - IPB-01",
        "description": "Climate-controlled enclosed down-draft spray painting and baking booth.",
        "category_name": None,  # Intentionally NULL category: Unassigned Category
        "asset_level": AssetLevel.AREA,  # Asset Level variation: AREA
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000008",  # Area (Aerospace)
        "department_code": "SMPM",
        "parent_manifest_id": None,
        "manufacturer": "Global Finishing Solutions",
        "model": "Performer Downdraft 30",
        "serial_number": "GFS-PB-2022-3001",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 11, 10),
        "commissioning_date": date(2022, 12, 1),
        "last_maintenance_date": date(2026, 9, 25),
        "next_maintenance_date": date(2026, 12, 25),
        "design_capacity": "6",
        "capacity_unit": "jobs/shift",
        "planned_production_time_hours": 8.0,
        "ideal_cycle_time_minutes": 80.0,
        "technical_specifications": "Dimensions 9.1m x 4.3m x 3.2m, downdraft air velocity 0.4 m/s, direct gas-fired air make-up unit with 1,200,000 BTU/hr, dry multi-stage exhaust filters.",
    },
    {
        "manifest_id": "STN-OHC-01",
        "name": "Overhead EOT Bridge Crane - OHC-01",
        "description": "Double girder electric overhead travelling bridge crane servicing heavy machining bay.",
        "category_name": None,  # Intentionally NULL category: Unassigned Category
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": CriticalityRating.HIGH,
        "location_code": "LOC-000002",  # Phase Line 1 (CMF Building)
        "department_code": "Mechanical Maintenance",
        "parent_manifest_id": None,
        "manufacturer": "Konecranes",
        "model": "CXT Double Girder 15T",
        "serial_number": "KON-EOT-2022-1502",
        "year_of_manufacture": 2022,
        "installation_date": date(2022, 3, 20),
        "commissioning_date": date(2022, 4, 15),
        "last_maintenance_date": date(2026, 10, 1),
        "next_maintenance_date": date(2027, 4, 1),
        "design_capacity": "15",
        "capacity_unit": "Tons",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Safe working load 15 Metric Tons, bridge span 22.5m, lift height 9.0m, dual speed hoisting with inverter creep speed, radio remote control.",
    },
    {
        "manifest_id": "STN-FL-01",
        "name": "Electric Counterbalance Forklift - FL-01",
        "description": "Heavy industrial electric forklift for warehouse and raw materials staging.",
        "category_name": None,  # Intentionally NULL category: Unassigned Category
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.ACTIVE,
        "criticality": None,  # Criticality variation: NULL
        "location_code": "LOC-0000010",  # ASMP Plant
        "department_code": "22",  # Department 22
        "parent_manifest_id": None,
        "manufacturer": "Toyota Material Handling",
        "model": "8FBCU30",
        "serial_number": "TOY-FL-2023-8821",
        "year_of_manufacture": 2023,
        "installation_date": date(2023, 2, 1),
        "commissioning_date": date(2023, 2, 10),
        "last_maintenance_date": date(2026, 9, 15),
        "next_maintenance_date": date(2026, 12, 15),
        "design_capacity": "3000",
        "capacity_unit": "kg",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Rated lift capacity 3000 kg, 3-stage full free mast with 4700mm lift height, 80V lithium-ion battery 600Ah, cushion tires for smooth indoor surface.",
    },
    {
        "manifest_id": "STN-HPP-01",
        "name": "Hydraulic Power Pack Unit - HPP-01",
        "description": "Central high-pressure hydraulic pumping unit supplying auxiliary clamping circuits.",
        "category_name": "Utilities & Support Systems",
        "asset_level": AssetLevel.COMPONENT,  # Asset Level variation: COMPONENT
        "status": AssetStatus.INACTIVE,  # Operational Status variation: INACTIVE
        "criticality": CriticalityRating.MEDIUM,
        "location_code": "LOC-000002",
        "department_code": None,  # Intentionally NULL department
        "parent_manifest_id": None,
        "manufacturer": "Bosch Rexroth",
        "model": "ABPAC 160-250",
        "serial_number": "REX-HPP-2021-0994",
        "year_of_manufacture": 2021,
        "installation_date": date(2021, 6, 20),
        "commissioning_date": date(2021, 7, 5),
        "last_maintenance_date": date(2026, 7, 1),
        "next_maintenance_date": date(2027, 1, 1),
        "design_capacity": "60",
        "capacity_unit": "L/min",
        "planned_production_time_hours": 16.0,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Reservoir capacity 250 Liters, variable displacement axial piston pump A10VSO, max pressure 250 bar, 22 kW electric motor, oil cooler.",
    },
    {
        "manifest_id": "STN-IEF-01",
        "name": "Industrial Roof Exhaust Blower Fan - IEF-01",
        "description": "Heavy centrifugal roof-mounted exhaust ventilation blower fan.",
        "category_name": None,  # Intentionally NULL category: Unassigned Category
        "asset_level": AssetLevel.EQUIPMENT,
        "status": AssetStatus.DECOMMISSIONED,  # Operational Status variation: DECOMMISSIONED
        "criticality": CriticalityRating.LOW,
        "location_code": "LOC-0000010",
        "department_code": "33",  # Department 33
        "parent_manifest_id": None,
        "manufacturer": "Twin City Fan & Blower",
        "model": "BCV-365",
        "serial_number": "TCF-EX-2016-1102",
        "year_of_manufacture": 2016,
        "installation_date": date(2016, 5, 10),
        "commissioning_date": date(2016, 5, 20),
        "last_maintenance_date": date(2025, 8, 12),
        "next_maintenance_date": None,
        "design_capacity": "15000",
        "capacity_unit": "CFM",
        "planned_production_time_hours": None,
        "ideal_cycle_time_minutes": None,
        "technical_specifications": "Backward curved impeller dia 915mm, belt-driven 10 HP motor, spark-resistant construction, decommissioned during bay ventilation modernization.",
    },
]


# ── Execution Logic ───────────────────────────────────────────────────────────

async def run_seeder(is_dry_run: bool = True) -> None:
    settings = Settings()

    # 1. Critical Database Safety Verification
    print("=" * 80)
    print("MaintOps — Local Manufacturing Asset Demo Data Seeding")
    print("=" * 80)
    print(f"Target Database: {settings.postgres_db}")
    print(f"Target Host:     {settings.postgres_host}:{settings.postgres_port}")
    print(f"Execution Mode:  {'DRY-RUN (Simulated, No Changes Written)' if is_dry_run else 'APPLY (Writing to generic_cmms_v1)'}")
    print("=" * 80)

    if settings.postgres_db != "generic_cmms_v1":
        print(f"CRITICAL SAFETY ABORT: Expected database 'generic_cmms_v1', got '{settings.postgres_db}'!")
        sys.exit(1)

    engine = _build_engine(settings)
    session_factory = async_sessionmaker(
        bind=engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )

    async with session_factory() as session:
        # Verify active organization
        org_res = await session.execute(
            select(Asset.organization_id).limit(1)
        )
        existing_org_id = org_res.scalar_one_or_none()

        # Target organization is Acme Global Manufacturing Ltd.
        target_org_id = UUID("04b8c97f-b257-4119-bb3d-fe4e77f62d81")
        if existing_org_id and existing_org_id != target_org_id:
            target_org_id = existing_org_id

        # Target seed user: Harshith (Admin) or Marcus Vance (Manager)
        user_id = UUID("d5cce942-fb07-46bd-8063-f0f487453f29")

        # Repositories & Services
        repo = AssetRepository(session)
        cat_repo = CategoryRepository(session)
        hier_repo = HierarchyRepository(session)
        loc_repo = LocationRepository(session)
        hier_service = HierarchyService(hier_repo)
        service = AssetService(repo, cat_repo, hier_service, loc_repo)

        # Inspect Pre-seeding State
        pre_count_res = await session.execute(
            select(Asset).where(Asset.organization_id == target_org_id)
        )
        pre_assets = pre_count_res.scalars().all()
        print(f"\n[Master Data Pre-Inspection]")
        print(f"Target Organization ID: {target_org_id}")
        print(f"Audit Seeder User ID:   {user_id}")
        print(f"Existing Assets Count:  {len(pre_assets)}")
        for a in pre_assets:
            print(f"  - Existing Asset: {a.asset_code} | '{a.name}' | Status: {a.status}")

        # Lookup Active Categories
        active_cats = await cat_repo.list_categories(target_org_id)
        cat_by_name = {c.name: c for c in active_cats if c.is_active and c.archived_at is None}
        print(f"\nAvailable Active Categories ({len(cat_by_name)}):")
        for cname, cat in cat_by_name.items():
            print(f"  - '{cname}' (id: {cat.id}, system_defined: {cat.is_system_defined})")

        # Lookup Locations & Leaf Status
        loc_stmt = select(LocationRepository.LocationModel if hasattr(LocationRepository, 'LocationModel') else Asset)
        # Fetch locations directly via session query
        from app.modules.locations.models.location import Location
        loc_res = await session.execute(select(Location).where(Location.status == "ACTIVE"))
        active_locs = loc_res.scalars().all()
        loc_by_code = {l.location_code: l for l in active_locs}
        print(f"\nAvailable Active Locations ({len(loc_by_code)}):")
        for lcode, loc in loc_by_code.items():
            print(f"  - [{lcode}] '{loc.name}' (id: {loc.id})")

        # Lookup Departments
        from app.modules.identity.models import Department
        dept_res = await session.execute(select(Department).where(Department.organization_id == target_org_id))
        active_depts = dept_res.scalars().all()
        dept_by_code_or_name: dict[str, Department] = {}
        for d in active_depts:
            dept_by_code_or_name[d.department_code] = d
            dept_by_code_or_name[d.name] = d
        print(f"\nAvailable Departments ({len(active_depts)}):")
        for d in active_depts:
            print(f"  - [{d.department_code}] '{d.name}' (id: {d.id})")

        # Map created/existing assets by manifest_id to support parent resolution
        manifest_id_to_asset_id: dict[str, UUID] = {}

        created_count = 0
        skipped_count = 0
        created_records: list[dict[str, Any]] = []

        print(f"\n[Seeding Execution - Processing {len(DEMO_ASSETS_MANIFEST)} Manifest Assets]")

        for item in DEMO_ASSETS_MANIFEST:
            manifest_id = item["manifest_id"]
            name = item["name"]
            serial = item["serial_number"]

            # Idempotency Check: check if asset with same name or serial exists in organization
            existing_stmt = select(Asset).where(
                Asset.organization_id == target_org_id,
                (Asset.name == name) | (Asset.serial_number == serial),
            )
            existing_res = await session.execute(existing_stmt)
            existing = existing_res.scalar_one_or_none()

            if existing is not None:
                manifest_id_to_asset_id[manifest_id] = existing.id
                print(f"  [SKIP] '{name}' (Serial: {serial}) already exists as {existing.asset_code} (id: {existing.id})")
                skipped_count += 1
                continue

            # Resolve Category ID
            cat_id: UUID | None = None
            if item["category_name"]:
                cat = cat_by_name.get(item["category_name"])
                if cat is None:
                    raise RuntimeError(f"Category '{item['category_name']}' not found in organization!")
                cat_id = cat.id

            # Resolve Location ID
            loc = loc_by_code.get(item["location_code"])
            if loc is None:
                raise RuntimeError(f"Location '{item['location_code']}' not found in database!")
            loc_id = loc.id

            # Resolve Department ID
            dept_id: UUID | None = None
            if item["department_code"]:
                dept = dept_by_code_or_name.get(item["department_code"])
                if dept is None:
                    raise RuntimeError(f"Department '{item['department_code']}' not found in database!")
                dept_id = dept.id

            # Resolve Parent Asset ID
            parent_asset_id: UUID | None = None
            if item["parent_manifest_id"]:
                parent_asset_id = manifest_id_to_asset_id.get(item["parent_manifest_id"])
                if parent_asset_id is None:
                    raise RuntimeError(f"Parent asset for '{manifest_id}' (manifest key: {item['parent_manifest_id']}) was not found in resolution map!")

            payload = AssetCreateRequest(
                name=name,
                description=item["description"],
                category_id=cat_id,
                asset_level=item["asset_level"],
                status=item["status"],
                parent_asset_id=parent_asset_id,
                location_id=loc_id,
                department_id=dept_id,
                manufacturer=item["manufacturer"],
                model=item["model"],
                serial_number=item["serial_number"],
                year_of_manufacture=item["year_of_manufacture"],
                criticality_rating=item["criticality"],
                installation_date=item["installation_date"],
                commissioning_date=item["commissioning_date"],
                last_maintenance_date=item["last_maintenance_date"],
                next_maintenance_date=item["next_maintenance_date"],
                planned_production_time_hours=item["planned_production_time_hours"],
                ideal_cycle_time_minutes=item["ideal_cycle_time_minutes"],
                design_capacity=item["design_capacity"],
                capacity_unit=item["capacity_unit"],
                technical_specifications=item["technical_specifications"],
            )

            if is_dry_run:
                print(f"  [DRY-RUN CREATE] Would create: '{name}' | Level: {item['asset_level'].value} | Status: {item['status'].value} | Cat: {item['category_name'] or 'UNASSIGNED'} | Loc: {item['location_code']} | Parent: {item['parent_manifest_id'] or 'None'}")
                # In dry run, synthesize a placeholder UUID so subsequent children don't fail resolution
                manifest_id_to_asset_id[manifest_id] = UUID("00000000-0000-0000-0000-000000000001")
                created_count += 1
            else:
                created_asset = await service.create_asset(
                    organization_id=target_org_id,
                    user_id=user_id,
                    payload=payload,
                )
                manifest_id_to_asset_id[manifest_id] = created_asset.id
                created_count += 1
                created_records.append({
                    "id": str(created_asset.id),
                    "code": created_asset.asset_code,
                    "name": created_asset.name,
                    "level": created_asset.asset_level.value if hasattr(created_asset.asset_level, 'value') else created_asset.asset_level,
                    "status": created_asset.status.value if hasattr(created_asset.status, 'value') else created_asset.status,
                    "category": created_asset.category.name if created_asset.category else "Unassigned",
                    "location": created_asset.location.name if created_asset.location else "None",
                    "parent": created_asset.parent.asset_code if created_asset.parent else "None",
                })
                print(f"  [CREATED] {created_asset.asset_code} | '{created_asset.name}' (id: {created_asset.id}) | Parent: {created_asset.parent.asset_code if created_asset.parent else 'None'}")

        print("\n" + "=" * 80)
        print(f"Seeding Summary: Planned: {len(DEMO_ASSETS_MANIFEST)} | Created: {created_count} | Skipped: {skipped_count}")
        print("=" * 80)

        if not is_dry_run:
            post_count_res = await session.execute(
                select(Asset).where(Asset.organization_id == target_org_id)
            )
            post_assets = post_count_res.scalars().all()
            print(f"Final Total Assets in Database for Organization: {len(post_assets)}")

    await engine.dispose()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="MaintOps Local Manufacturing Asset Demo Data Seeder")
    parser.add_argument("--apply", action="store_true", help="Execute writes to the database")
    parser.add_argument("--dry-run", action="store_true", help="Perform inspection and dry run without writing")
    args = parser.parse_args()

    if not args.apply and not args.dry_run:
        print("Please specify either --apply or --dry-run. Defaulting to --dry-run for safety.")
        asyncio.run(run_seeder(is_dry_run=True))
    elif args.apply:
        asyncio.run(run_seeder(is_dry_run=False))
    else:
        asyncio.run(run_seeder(is_dry_run=True))
