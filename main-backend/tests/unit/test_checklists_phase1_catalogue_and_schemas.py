"""Unit tests for Phase 1 Checklist Catalogue, Schema Integrity, Hashing & Diffing.

Covers:
1. Canonical source verification against ``01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md``:
   exact 9 groups, exact 119 checkpoint rows, exact wording, order & source pages.
2. Strict Phase 1 exclusion check: zero frequency/interval/recurrence/schedule/WO
   fields across seed data, SQLAlchemy models, Pydantic schemas, and OpenAPI.
3. Strict ``extra="forbid"`` rejection of frequency, interval, scheduling, and
   Work Order fields on all write schemas.
4. Response types restricted strictly to BOOLEAN, NUMERIC, TEXT.
5. Code formatter, deterministic SHA-256 content hash, and version diff engine.
"""

from __future__ import annotations

import re
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.main import create_app
from app.modules.checklists.catalogue_seed_data import (
    CANONICAL_SOURCE_DOCUMENT,
    STANDARD_CHECKLIST_GROUPS,
    STANDARD_CHECKPOINT_LIBRARY_ITEMS,
)
from app.modules.checklists.code_generator import format_template_code
from app.modules.checklists.enums import CheckpointResponseType, TemplateVersionState
from app.modules.checklists.models import (
    ChecklistGroupCatalog,
    ChecklistTemplate,
    ChecklistTemplateCheckpoint,
    ChecklistTemplateGroup,
    ChecklistTemplateVersion,
    CheckpointLibraryItem,
)
from app.modules.checklists.permissions import (
    ALL_PHASE1_CHECKLIST_PERMISSIONS,
    BUILTIN_ROLE_CHECKLIST_GRANTS,
)
from app.modules.checklists.schemas import (
    ChecklistTemplateCreateRequest,
    ChecklistTemplateVersionDraftUpdateRequest,
    CreateDraftFromPublishedRequest,
    PublishVersionRequest,
    RetireRequest,
    TemplateCheckpointAddRequest,
    TemplateCheckpointReorderRequest,
    TemplateCheckpointUpdateRequest,
    TemplateGroupAddRequest,
    TemplateGroupReorderRequest,
)
from app.modules.checklists.services.template_service import (
    build_version_comparison,
    compute_version_content_hash,
)

REPO_ROOT = Path(__file__).resolve().parents[3]
CATALOGUE_DOC_PATH = (
    REPO_ROOT
    / "docs"
    / "architecture"
    / "preventive-maintenance"
    / "01_PM_GROUP_AND_CHECKPOINT_CATALOGUE.md"
)

FORBIDDEN_FIELD_TOKENS = (
    "frequency",
    "interval",
    "recurrence",
    "schedule",
    "work_order",
    "cron",
    "meter",
    "next_due",
    "score",
    "signature",
    "evidence",
)


def _parse_canonical_catalogue_markdown() -> tuple[list[str], list[tuple[str, str, str]]]:
    """Parse group headings and checkpoint table rows from the canonical Markdown doc."""
    text = CATALOGUE_DOC_PATH.read_text(encoding="utf-8")
    groups: list[str] = []
    rows: list[tuple[str, str, str]] = []
    current_group: str | None = None

    for line in text.splitlines():
        heading_match = re.match(r"^###\s+\d+\.\s+(.+?)\s*$", line)
        if heading_match:
            current_group = heading_match.group(1)
            groups.append(current_group)
            continue
        if current_group and line.startswith("|"):
            parts = [part.strip() for part in line.strip("|").split("|")]
            if len(parts) == 2 and parts[0] not in ("Checkpoint", "---"):
                rows.append((current_group, parts[0], parts[1]))
    return groups, rows


def test_seed_catalogue_matches_canonical_markdown_exactly() -> None:
    """Seeded 9 groups and 119 checkpoints must match the approved Markdown verbatim."""
    assert CATALOGUE_DOC_PATH.exists(), f"Missing canonical doc at {CATALOGUE_DOC_PATH}"
    doc_groups, doc_rows = _parse_canonical_catalogue_markdown()

    assert len(doc_groups) == 9
    assert len(doc_rows) == 119
    assert len(STANDARD_CHECKLIST_GROUPS) == 9
    assert len(STANDARD_CHECKPOINT_LIBRARY_ITEMS) == 119

    # Exact group names and order
    assert [g.name for g in STANDARD_CHECKLIST_GROUPS] == doc_groups
    assert [g.display_order for g in STANDARD_CHECKLIST_GROUPS] == list(range(1, 10))

    group_name_by_code = {g.code: g.name for g in STANDARD_CHECKLIST_GROUPS}

    # Exact 119 checkpoint texts, order, group assignment, and source_pages
    seed_rows = [
        (group_name_by_code[item.group_code], item.description, item.source_pages)
        for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS
    ]
    assert seed_rows == doc_rows

    # Unique stable codes and exact provenance document
    codes = [item.code for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS]
    assert len(codes) == len(set(codes)) == 119
    assert all(
        item.source_document == CANONICAL_SOURCE_DOCUMENT
        for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS
    )

    # Confirm exact unclear source wording was preserved untouched
    descriptions = {item.description for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS}
    assert "Check co-centre chuck condition." in descriptions
    assert "Check wheel heat." in descriptions
    assert "Check upper table travel / movement in both directions." in descriptions

    # Per-group expected counts
    expected_counts = {
        "CLEANING_HOUSEKEEPING": 16,
        "LUBRICATION_GREASING": 19,
        "OIL_COOLANT_FLUID_MANAGEMENT": 16,
        "FILTRATION_STRAINERS": 12,
        "MECHANICAL_INSPECTION_WEAR_REPLACEMENT": 22,
        "ALIGNMENT_LEVELING_GEOMETRY_CALIBRATION": 8,
        "HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS": 7,
        "ELECTRICAL_CONTROLS_SAFETY_DEVICES": 12,
        "FUNCTIONAL_GENERAL_CONDITION_CHECKS": 7,
    }
    actual_counts: dict[str, int] = {}
    for item in STANDARD_CHECKPOINT_LIBRARY_ITEMS:
        actual_counts[item.group_code] = actual_counts.get(item.group_code, 0) + 1
    assert actual_counts == expected_counts


def test_zero_frequency_or_excluded_columns_in_models_and_seed() -> None:
    """No model table or seed dataclass may expose frequency/recurrence/schedule/WO fields."""
    models = (
        ChecklistGroupCatalog,
        CheckpointLibraryItem,
        ChecklistTemplate,
        ChecklistTemplateVersion,
        ChecklistTemplateGroup,
        ChecklistTemplateCheckpoint,
    )
    for model in models:
        assert model.__table__.schema == "core"
        col_names = [col.name.lower() for col in model.__table__.columns]
        for col in col_names:
            for forbidden in FORBIDDEN_FIELD_TOKENS:
                assert forbidden not in col, (
                    f"Forbidden token '{forbidden}' in {model.__name__}.{col}"
                )
            assert col != "source_frequency_note"

    for group_spec in STANDARD_CHECKLIST_GROUPS:
        for attr in group_spec.__slots__:
            for forbidden in FORBIDDEN_FIELD_TOKENS:
                assert forbidden not in attr.lower()

    for item_spec in STANDARD_CHECKPOINT_LIBRARY_ITEMS:
        for attr in item_spec.__slots__:
            for forbidden in FORBIDDEN_FIELD_TOKENS:
                assert forbidden not in attr.lower()


def test_response_type_enum_restricted_to_three_approved_values() -> None:
    """Phase 1 response types must be strictly BOOLEAN, NUMERIC, TEXT."""
    assert {rt.value for rt in CheckpointResponseType} == {"BOOLEAN", "NUMERIC", "TEXT"}
    with pytest.raises(ValidationError):
        TemplateCheckpointAddRequest(
            prompt_snapshot="Check temperature",
            response_type="DROPDOWN",  # type: ignore[arg-type]
        )
    with pytest.raises(ValidationError):
        TemplateCheckpointAddRequest(
            prompt_snapshot="Sign off",
            response_type="SIGNATURE",  # type: ignore[arg-type]
        )


@pytest.mark.parametrize(
    "forbidden_payload",
    [
        {"frequency": "MONTHLY"},
        {"frequency_unit": "DAYS", "frequency_value": 30},
        {"interval_days": 7},
        {"recurrence_rule": "RRULE:FREQ=WEEKLY"},
        {"source_frequency_note": "Weekly"},
        {"work_order_id": str(uuid4())},
        {"schedule_id": str(uuid4())},
        {"asset_id": str(uuid4())},
        {"photo_evidence_policy": "REQUIRED"},
        {"video_evidence_policy": "OPTIONAL"},
        {"document_evidence_policy": "DISABLED"},
    ],
)
def test_write_schemas_reject_frequency_schedule_and_wo_fields(
    forbidden_payload: dict[str, object],
) -> None:
    """All write schemas must reject forbidden/unknown fields with ValidationError."""
    with pytest.raises(ValidationError):
        ChecklistTemplateCreateRequest(name="CNC Preventive", **forbidden_payload)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        ChecklistTemplateVersionDraftUpdateRequest(
            title="Updated Title",
            **forbidden_payload,  # type: ignore[arg-type]
        )

    with pytest.raises(ValidationError):
        TemplateGroupAddRequest(
            group_catalog_id=uuid4(),
            **forbidden_payload,  # type: ignore[arg-type]
        )

    with pytest.raises(ValidationError):
        TemplateCheckpointAddRequest(
            prompt_snapshot="Check hydraulic pressure",
            response_type=CheckpointResponseType.NUMERIC,
            **forbidden_payload,  # type: ignore[arg-type]
        )

    with pytest.raises(ValidationError):
        TemplateCheckpointUpdateRequest(
            response_type=CheckpointResponseType.TEXT,
            **forbidden_payload,  # type: ignore[arg-type]
        )

    with pytest.raises(ValidationError):
        CreateDraftFromPublishedRequest(**forbidden_payload)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        PublishVersionRequest(**forbidden_payload)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        RetireRequest(**forbidden_payload)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        TemplateGroupReorderRequest(group_ids=[uuid4()], **forbidden_payload)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        TemplateCheckpointReorderRequest(
            checkpoint_ids=[uuid4()],
            **forbidden_payload,  # type: ignore[arg-type]
        )


def test_template_create_rejects_client_supplied_template_code() -> None:
    """template_code is server-generated and must be rejected if supplied by clients."""
    with pytest.raises(ValidationError):
        ChecklistTemplateCreateRequest(
            name="Lathe PM",
            template_code="CHK-999999",  # type: ignore[call-arg]
        )


def test_format_template_code_rules() -> None:
    """Template codes use CHK-000001 format without truncating values >= 1,000,000."""
    assert format_template_code(1) == "CHK-000001"
    assert format_template_code(42) == "CHK-000042"
    assert format_template_code(1_234_567) == "CHK-1234567"
    with pytest.raises(ValueError):
        format_template_code(0)
    with pytest.raises(ValueError):
        format_template_code(-5)


def test_phase1_permissions_exclude_deferred_execution_and_pm_codes() -> None:
    """Only the 8 approved Phase 1 checklist permission codes are declared."""
    assert len(ALL_PHASE1_CHECKLIST_PERMISSIONS) == 8
    for code in ALL_PHASE1_CHECKLIST_PERMISSIONS:
        assert code.startswith("checklists.")
        assert "executions" not in code
        assert "history" not in code
        assert "submit" not in code
        assert "review" not in code

    assert len(BUILTIN_ROLE_CHECKLIST_GRANTS["ADMIN"]) == 8
    assert len(BUILTIN_ROLE_CHECKLIST_GRANTS["MANAGER"]) == 7
    assert "checklists.catalogue.manage" not in BUILTIN_ROLE_CHECKLIST_GRANTS["MANAGER"]
    assert set(BUILTIN_ROLE_CHECKLIST_GRANTS["SUPERVISOR"]) == {
        "checklists.catalogue.view",
        "checklists.templates.view",
        "checklists.templates.compare_versions",
    }
    assert set(BUILTIN_ROLE_CHECKLIST_GRANTS["TECHNICIAN"]) == {
        "checklists.catalogue.view",
        "checklists.templates.view",
    }


def _make_fake_version(
    *,
    template_id,
    version_number: int,
    title: str,
    description: str | None,
    groups: list[SimpleNamespace],
) -> SimpleNamespace:
    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    return SimpleNamespace(
        id=uuid4(),
        template_id=template_id,
        version_number=version_number,
        state=TemplateVersionState.PUBLISHED.value,
        title_snapshot=title,
        description_snapshot=description,
        change_summary=None,
        content_hash=None,
        source_version_id=None,
        published_at=now,
        published_by_user_id=None,
        retired_at=None,
        retired_by_user_id=None,
        created_by_user_id=None,
        updated_by_user_id=None,
        created_at=now,
        updated_at=now,
        groups=groups,
    )


def test_deterministic_content_hash_and_version_comparison() -> None:
    """Content hash is deterministic and comparison detects added/removed/reordered/modified."""
    template_id = uuid4()
    template = SimpleNamespace(id=template_id, template_code="CHK-000001")
    g1_cat_id = uuid4()
    g2_cat_id = uuid4()
    g3_cat_id = uuid4()

    v1 = _make_fake_version(
        template_id=template_id,
        version_number=1,
        title="CNC Baseline",
        description="Initial",
        groups=[
            SimpleNamespace(
                group_catalog_id=g1_cat_id,
                group_catalog=SimpleNamespace(code="CLEANING_HOUSEKEEPING"),
                group_name_snapshot="Cleaning & Housekeeping",
                display_order=1,
                checkpoints=[
                    SimpleNamespace(
                        code="CHKLIB-001",
                        source_library_item=SimpleNamespace(code="CHKLIB-001"),
                        prompt_snapshot="Clean machine bed.",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        instructions=None,
                        unit=None,
                        expected_value=None,
                    ),
                    SimpleNamespace(
                        code="CHKLIB-002",
                        source_library_item=SimpleNamespace(code="CHKLIB-002"),
                        prompt_snapshot="Clean work area.",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=2,
                        instructions=None,
                        unit=None,
                        expected_value=None,
                    ),
                ],
            ),
            SimpleNamespace(
                group_catalog_id=g2_cat_id,
                group_catalog=SimpleNamespace(code="LUBRICATION_GREASING"),
                group_name_snapshot="Lubrication & Greasing",
                display_order=2,
                checkpoints=[
                    SimpleNamespace(
                        code="CHKLIB-017",
                        source_library_item=SimpleNamespace(code="CHKLIB-017"),
                        prompt_snapshot="Check lubrication oil level.",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        instructions=None,
                        unit=None,
                        expected_value=None,
                    )
                ],
            ),
        ],
    )
    v1_copy = _make_fake_version(
        template_id=template_id,
        version_number=1,
        title="CNC Baseline",
        description="Initial",
        groups=v1.groups,
    )
    assert compute_version_content_hash(v1) == compute_version_content_hash(v1_copy)  # type: ignore[arg-type]
    assert len(compute_version_content_hash(v1)) == 64  # type: ignore[arg-type]

    # v2 reorders g1/g2, adds g3, modifies CHKLIB-017 response_type BOOLEAN -> NUMERIC,
    # removes CHKLIB-002, and adds CHKLIB-084 in g3
    v2 = _make_fake_version(
        template_id=template_id,
        version_number=2,
        title="CNC Baseline Rev 2",
        description="Updated",
        groups=[
            SimpleNamespace(
                group_catalog_id=g2_cat_id,
                group_catalog=SimpleNamespace(code="LUBRICATION_GREASING"),
                group_name_snapshot="Lubrication & Greasing",
                display_order=1,
                checkpoints=[
                    SimpleNamespace(
                        code="CHKLIB-017",
                        source_library_item=SimpleNamespace(code="CHKLIB-017"),
                        prompt_snapshot="Check lubrication oil level.",
                        response_type="NUMERIC",
                        is_required=True,
                        display_order=1,
                        instructions="Record sight-glass reading",
                        unit="L",
                        expected_value=">= 2.0",
                    )
                ],
            ),
            SimpleNamespace(
                group_catalog_id=g1_cat_id,
                group_catalog=SimpleNamespace(code="CLEANING_HOUSEKEEPING"),
                group_name_snapshot="Cleaning & Housekeeping",
                display_order=2,
                checkpoints=[
                    SimpleNamespace(
                        code="CHKLIB-001",
                        source_library_item=SimpleNamespace(code="CHKLIB-001"),
                        prompt_snapshot="Clean machine bed.",
                        response_type="BOOLEAN",
                        is_required=True,
                        display_order=1,
                        instructions=None,
                        unit=None,
                        expected_value=None,
                    ),
                ],
            ),
            SimpleNamespace(
                group_catalog_id=g3_cat_id,
                group_catalog=SimpleNamespace(code="HYDRAULIC_PNEUMATIC_SYSTEM_CHECKS"),
                group_name_snapshot="Hydraulic & Pneumatic System Checks",
                display_order=3,
                checkpoints=[
                    SimpleNamespace(
                        code="CHKLIB-094",
                        source_library_item=SimpleNamespace(code="CHKLIB-094"),
                        prompt_snapshot="Check hydraulic pressure / pressure gauge.",
                        response_type="NUMERIC",
                        is_required=True,
                        display_order=1,
                        instructions=None,
                        unit="bar",
                        expected_value="40-60",
                    )
                ],
            ),
        ],
    )
    assert compute_version_content_hash(v1) != compute_version_content_hash(v2)  # type: ignore[arg-type]

    diff = build_version_comparison(template, v1, v2)  # type: ignore[arg-type]
    assert diff.summary.has_changes is True
    assert len(diff.metadata_changes) == 2
    assert diff.summary.groups_added == 1
    assert diff.summary.groups_reordered == 2
    assert diff.summary.checkpoints_added == 1
    assert diff.summary.checkpoints_removed == 1
    assert diff.summary.checkpoints_modified == 1

    modified_cp = next(c for c in diff.checkpoint_changes if c.code == "CHKLIB-017")
    assert modified_cp.response_type_before == CheckpointResponseType.BOOLEAN
    assert modified_cp.response_type_after == CheckpointResponseType.NUMERIC
    assert any(fc.field == "response_type" for fc in modified_cp.field_changes)


def test_openapi_exposes_phase1_routes_only_and_zero_frequency_properties() -> None:
    """OpenAPI must register Phase 1 checklist routes and contain zero frequency properties."""
    application = create_app()
    schema = application.openapi()
    paths = set(schema["paths"].keys())

    expected_paths = {
        "/api/v1/checklist-groups",
        "/api/v1/checkpoint-library",
        "/api/v1/checklist-templates",
        "/api/v1/checklist-templates/{template_id}",
        "/api/v1/checklist-templates/{template_id}/retire",
        "/api/v1/checklist-templates/{template_id}/versions",
        "/api/v1/checklist-templates/{template_id}/draft-versions",
        "/api/v1/checklist-templates/{template_id}/versions/compare",
        "/api/v1/checklist-template-versions/{version_id}",
        "/api/v1/checklist-template-versions/{version_id}/preview",
        "/api/v1/checklist-template-versions/{version_id}/publish",
        "/api/v1/checklist-template-versions/{version_id}/retire",
        "/api/v1/checklist-template-versions/{version_id}/groups",
        "/api/v1/checklist-template-versions/{version_id}/groups/reorder",
        "/api/v1/checklist-template-versions/{version_id}/groups/{template_group_id}",
        "/api/v1/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints",
        "/api/v1/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints/reorder",
        "/api/v1/checklist-template-versions/{version_id}/groups/{template_group_id}/checkpoints/{checkpoint_id}",
    }
    assert expected_paths.issubset(paths)

    # Shared canonical catalogue endpoints must be strictly read-only (GET only) in V1
    assert set(schema["paths"]["/api/v1/checklist-groups"].keys()) == {"get"}
    assert set(schema["paths"]["/api/v1/checkpoint-library"].keys()) == {"get"}
    assert "/api/v1/checkpoint-library/{item_id}" not in paths

    # Confirm no deferred Phase 2+ routes were created
    for path in paths:
        assert "checklist-executions" not in path
        assert "checklist-history" not in path
        assert "/pm/" not in path

    # Confirm zero frequency/recurrence properties exist on any Checklist OpenAPI component schema
    components = schema.get("components", {}).get("schemas", {})
    checklist_tokens = (
        "Checklist",
        "Checkpoint",
        "TemplateGroup",
        "TemplateCheckpoint",
        "DraftGroup",
        "DraftCheckpoint",
    )
    checklist_schemas = {
        name: body
        for name, body in components.items()
        if any(k in name for k in checklist_tokens)
    }
    assert checklist_schemas
    for name, body in checklist_schemas.items():
        for prop_name in body.get("properties", {}):
            for forbidden in FORBIDDEN_FIELD_TOKENS:
                assert forbidden not in prop_name.lower(), (
                    f"Forbidden token '{forbidden}' found in OpenAPI schema {name}.{prop_name}"
                )
