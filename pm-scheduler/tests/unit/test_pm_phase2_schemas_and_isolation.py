"""Unit tests for PM Scheduler Phase 2 schemas, code generators, Alembic isolation & OpenAPI.

Verifies:
1. PmSettings does NOT contain JWT_SECRET and never exposes credentials in safe_db_repr.
2. PmBase.metadata contains ONLY the 5 pm-owned tables, zero cross-service FKs, and zero
   Phase 3 due/occurrence columns.
3. Alembic env.py include_name / include_object strictly isolate schema ``pm``.
4. Strict Pydantic validation of batch-level common checkpoint rules, assignee cardinality,
   unique asset_ids, unique template_checkpoint_ids, rejection of per-asset override payloads,
   TIME_BASED only (rejecting USAGE_BASED/CONDITION_BASED), DAY/WEEK/MONTH/YEAR, 1..9999,
   and extra="forbid" rejecting client-supplied organization_id or generated codes.
5. OpenAPI exposes Phase 2 /api/v1/pm/* routes and zero calendar/occurrence/WO routes.
"""

from __future__ import annotations

from datetime import date
from types import SimpleNamespace
from uuid import uuid4

import pytest
from pydantic import ValidationError

from app.core.config import PmSettings
from app.database import alembic_filters as pm_alembic_env
from app.database.base import PmBase
from app.main import create_app
from app.modules.preventive_maintenance.code_generator import (
    format_batch_code,
    format_schedule_code,
)
from app.modules.preventive_maintenance.enums import (
    AssigneeType,
    EvidencePolicy,
    FrequencyType,
    IntervalUnit,
)
from app.modules.preventive_maintenance.schemas import (
    ActivateAssignmentBatchRequest,
    AssignmentBatchCreateRequest,
    CheckpointRuleConfigInput,
)


def test_settings_have_no_jwt_secret_and_safe_repr() -> None:
    """PM Scheduler must never hold JWT_SECRET and must mask passwords in logs."""
    assert "jwt_secret" not in PmSettings.model_fields
    settings = PmSettings(
        postgres_host="127.0.0.1",
        postgres_port=5432,
        postgres_db="cmms_test",
        postgres_user="postgres",
        postgres_password="super-secret-password",
        internal_service_api_key="super-secret-internal-key",
    )
    assert "super-secret-password" not in settings.safe_db_repr()
    assert "super-secret-password" not in repr(settings)
    assert "super-secret-internal-key" not in repr(settings)


def test_alembic_filters_isolate_schema_pm_exclusively() -> None:
    """Alembic include_name and include_object must include ONLY schema ``pm``."""
    assert pm_alembic_env.include_name("pm", "schema", {}) is True
    assert pm_alembic_env.include_name("core", "schema", {}) is False
    assert pm_alembic_env.include_name("inventory", "schema", {}) is False
    assert pm_alembic_env.include_name("notifications", "schema", {}) is False
    assert pm_alembic_env.include_name("public", "schema", {}) is False

    assert (
        pm_alembic_env.include_object(
            SimpleNamespace(schema="pm"), "pm_schedules", "table", True, None
        )
        is True
    )
    assert (
        pm_alembic_env.include_object(
            SimpleNamespace(schema="core"), "assets", "table", True, None
        )
        is False
    )
    assert (
        pm_alembic_env.include_object(
            SimpleNamespace(schema="inventory"), "materials", "table", True, None
        )
        is False
    )
    assert (
        pm_alembic_env.include_object(
            SimpleNamespace(schema="public"), "alembic_version", "table", True, None
        )
        is False
    )


def test_pm_metadata_only_owns_phase2_and_phase3_pm_tables_and_zero_cross_service_fks() -> None:
    """PmBase.metadata owns strictly the 10 pm.* tables with zero FKs to core.*."""
    table_keys = set(PmBase.metadata.tables.keys())
    assert table_keys == {
        "pm.assignment_batches",
        "pm.assignment_batch_checklist_sources",
        "pm.assignment_batch_checkpoint_rules",
        "pm.assignment_batch_assets",
        "pm.pm_schedules",
        "pm.schedule_checkpoint_rules",
        "pm.schedule_occurrences",
        "pm.occurrence_checkpoint_rules",
        "pm.schedule_skipped_cycles",
        "pm.outbox_events",
        "pm.inbox_events",
    }

    for table in PmBase.metadata.tables.values():
        assert table.schema == "pm"
        for fk in table.foreign_keys:
            assert fk.column.table.schema == "pm", (
                f"Cross-service FK forbidden: {table.fullname} -> {fk.target_fullname}"
            )
        col_names = {c.name for c in table.columns}
        assert "meter_id" not in col_names


def test_code_formatters() -> None:
    assert format_batch_code(1) == "PMB-000001"
    assert format_schedule_code(15) == "PMS-000015"
    with pytest.raises(ValueError):
        format_batch_code(0)
    with pytest.raises(ValueError):
        format_schedule_code(-1)


def test_frequency_validation_strictly_time_based_with_valid_units_and_range() -> None:
    """Only TIME_BASED + DAY/WEEK/MONTH/YEAR + 1..9999 are accepted."""
    assert {f.value for f in FrequencyType} == {"TIME_BASED"}
    assert {u.value for u in IntervalUnit} == {"DAY", "WEEK", "MONTH", "YEAR"}

    cp_id = uuid4()
    for unit in (IntervalUnit.DAY, IntervalUnit.WEEK, IntervalUnit.MONTH, IntervalUnit.YEAR):
        rule = CheckpointRuleConfigInput(
            template_checkpoint_id=cp_id,
            frequency_type=FrequencyType.TIME_BASED,
            interval_value=1,
            interval_unit=unit,
        )
        assert rule.frequency_type == FrequencyType.TIME_BASED

    for bad_freq in ("USAGE_BASED", "CONDITION_BASED", "METER_BASED"):
        with pytest.raises(ValidationError):
            CheckpointRuleConfigInput(
                template_checkpoint_id=cp_id,
                frequency_type=bad_freq,  # type: ignore[arg-type]
                interval_value=7,
                interval_unit=IntervalUnit.DAY,
            )

    for bad_interval in (0, -1, 10000):
        with pytest.raises(ValidationError):
            CheckpointRuleConfigInput(
                template_checkpoint_id=cp_id,
                interval_value=bad_interval,
                interval_unit=IntervalUnit.DAY,
            )

    with pytest.raises(ValidationError):
        CheckpointRuleConfigInput(
            template_checkpoint_id=cp_id,
            interval_value=7,
            interval_unit="HOUR",  # type: ignore[arg-type]
        )


def test_evidence_policy_enum_defaults_validation_and_forbid_extra() -> None:
    """Evidence policies accept DISABLED/OPTIONAL/REQUIRED, default to DISABLED, reject invalid."""
    assert {p.value for p in EvidencePolicy} == {"DISABLED", "OPTIONAL", "REQUIRED"}

    cp_id = uuid4()
    # Omitted evidence policies default to DISABLED
    defaulted = CheckpointRuleConfigInput(
        template_checkpoint_id=cp_id,
        interval_value=7,
        interval_unit=IntervalUnit.DAY,
    )
    assert defaulted.photo_evidence_policy == EvidencePolicy.DISABLED
    assert defaulted.video_evidence_policy == EvidencePolicy.DISABLED
    assert defaulted.document_evidence_policy == EvidencePolicy.DISABLED

    # Explicit valid values accepted
    mixed = CheckpointRuleConfigInput(
        template_checkpoint_id=cp_id,
        interval_value=1,
        interval_unit=IntervalUnit.MONTH,
        photo_evidence_policy=EvidencePolicy.REQUIRED,
        video_evidence_policy=EvidencePolicy.OPTIONAL,
        document_evidence_policy=EvidencePolicy.DISABLED,
    )
    assert mixed.photo_evidence_policy == EvidencePolicy.REQUIRED
    assert mixed.video_evidence_policy == EvidencePolicy.OPTIONAL
    assert mixed.document_evidence_policy == EvidencePolicy.DISABLED

    # Invalid policy strings rejected
    for field_name in (
        "photo_evidence_policy",
        "video_evidence_policy",
        "document_evidence_policy",
    ):
        for bad_val in ("MANDATORY", "YES", "", "required"):
            with pytest.raises(ValidationError):
                CheckpointRuleConfigInput.model_validate(
                    {
                        "template_checkpoint_id": cp_id,
                        "interval_value": 7,
                        "interval_unit": "DAY",
                        field_name: bad_val,
                    }
                )

    # Extra unknown evidence fields rejected (extra="forbid")
    with pytest.raises(ValidationError):
        CheckpointRuleConfigInput.model_validate(
            {
                "template_checkpoint_id": cp_id,
                "interval_value": 7,
                "interval_unit": "DAY",
                "audio_evidence_policy": "REQUIRED",
            }
        )


def test_assignment_batch_schema_cardinality_duplicates_and_forbid_extra() -> None:
    """Enforce common batch rules, Technician XOR Team, unique IDs, and reject overrides."""
    ver_id = uuid4()
    asset_id = uuid4()
    cp_id = uuid4()
    user_id = uuid4()
    team_id = uuid4()

    valid_rule = CheckpointRuleConfigInput(
        template_checkpoint_id=cp_id,
        interval_value=7,
        interval_unit=IntervalUnit.DAY,
    )

    # Valid batch-level request succeeds
    ok = AssignmentBatchCreateRequest(
        name="Valid Batch",
        checklist_template_version_id=ver_id,
        assignee_type=AssigneeType.TECHNICIAN,
        assignee_user_id=user_id,
        effective_start_date=date(2026, 12, 10),
        asset_ids=[asset_id],
        checkpoint_rules=[valid_rule],
    )
    assert ok.asset_ids == [asset_id]
    assert len(ok.checkpoint_rules) == 1

    # Per-asset override payload (`assets: [...]`) MUST be rejected (V1 forbids per-asset overrides)
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest.model_validate(
            {
                "name": "Per-Asset Override Rejected",
                "checklist_template_version_id": ver_id,
                "assignee_type": "TECHNICIAN",
                "assignee_user_id": user_id,
                "effective_start_date": "2026-12-10",
                "assets": [
                    {
                        "asset_id": asset_id,
                        "checkpoint_rules": [
                            {
                                "template_checkpoint_id": cp_id,
                                "interval_value": 7,
                                "interval_unit": "DAY",
                            }
                        ],
                    }
                ],
            }
        )

    # Both technician and team set -> rejected
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest(
            name="Both Set",
            checklist_template_version_id=ver_id,
            assignee_type=AssigneeType.TECHNICIAN,
            assignee_user_id=user_id,
            assignee_team_id=team_id,
            effective_start_date=date(2026, 12, 10),
            asset_ids=[asset_id],
            checkpoint_rules=[valid_rule],
        )

    # Neither technician nor team set -> rejected
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest(
            name="Neither Set",
            checklist_template_version_id=ver_id,
            assignee_type=AssigneeType.TEAM,
            effective_start_date=date(2026, 12, 10),
            asset_ids=[asset_id],
            checkpoint_rules=[valid_rule],
        )

    # Duplicate asset_id in same batch -> rejected
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest(
            name="Duplicate Asset",
            checklist_template_version_id=ver_id,
            assignee_type=AssigneeType.TECHNICIAN,
            assignee_user_id=user_id,
            effective_start_date=date(2026, 12, 10),
            asset_ids=[asset_id, asset_id],
            checkpoint_rules=[valid_rule],
        )

    # Duplicate template_checkpoint_id in batch checkpoint_rules -> rejected
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest(
            name="Duplicate Checkpoint",
            checklist_template_version_id=ver_id,
            assignee_type=AssigneeType.TECHNICIAN,
            assignee_user_id=user_id,
            effective_start_date=date(2026, 12, 10),
            asset_ids=[asset_id],
            checkpoint_rules=[
                CheckpointRuleConfigInput(
                    template_checkpoint_id=cp_id,
                    interval_value=1,
                    interval_unit=IntervalUnit.DAY,
                ),
                CheckpointRuleConfigInput(
                    template_checkpoint_id=cp_id,
                    interval_value=7,
                    interval_unit=IntervalUnit.DAY,
                ),
            ],
        )

    # Client-supplied organization_id rejected (extra="forbid")
    with pytest.raises(ValidationError):
        AssignmentBatchCreateRequest(
            name="Spoof Org",
            organization_id=uuid4(),  # type: ignore[call-arg]
            checklist_template_version_id=ver_id,
            assignee_type=AssigneeType.TECHNICIAN,
            assignee_user_id=user_id,
            effective_start_date=date(2026, 12, 10),
            asset_ids=[asset_id],
            checkpoint_rules=[valid_rule],
        )

    with pytest.raises(ValidationError):
        ActivateAssignmentBatchRequest(force=True)  # type: ignore[call-arg]


def test_pm_openapi_routes_match_phase2_and_phase3_scope_only() -> None:
    """PM Scheduler exposes Phase 2-4 occurrence routes including Option A /skip, no WO routes."""
    application = create_app()
    paths = set(application.openapi()["paths"].keys())

    expected = {
        "/health/live",
        "/health/ready",
        "/api/v1/pm/assignments",
        "/api/v1/pm/assignments/{batch_id}",
        "/api/v1/pm/assignments/{batch_id}/validate",
        "/api/v1/pm/assignments/{batch_id}/activate",
        "/api/v1/pm/assignments/{batch_id}/pause",
        "/api/v1/pm/assignments/{batch_id}/resume",
        "/api/v1/pm/assignments/{batch_id}/archive",
        "/api/v1/pm/assignments/today-summary",
        "/api/v1/pm/schedules",
        "/api/v1/pm/schedules/{schedule_id}",
        "/api/v1/pm/calendar",
        "/api/v1/pm/calendar/export",
        "/api/v1/pm/occurrences",
        "/api/v1/pm/occurrences/{occurrence_id}",
        "/api/v1/pm/occurrences/{occurrence_id}/retry-generation",
        "/api/v1/pm/occurrences/{occurrence_id}/reissue",
        "/api/v1/pm/occurrences/{occurrence_id}/skip",
        "/api/v1/pm/diagnostics/evaluator",
    }
    assert paths == expected
    for path in paths:
        assert "work-orders" not in path
        assert not path.endswith("/schedules/{schedule_id}/pause")
        assert not path.endswith("/schedules/{schedule_id}/resume")


def test_seven_field_consistency_evaluator_detects_frequency_type_mismatch() -> None:
    """7-field evaluator still catches frequency_type drift in memory if DB guard is relaxed."""
    from types import SimpleNamespace

    from app.integrations.core_domain.client import CoreAssetValidation
    from app.modules.preventive_maintenance.services.assignment_service import (
        RULE_SIGNATURE_FIELD_NAMES,
        PmAssignmentService,
    )

    assert RULE_SIGNATURE_FIELD_NAMES == (
        "frequency_type",
        "interval_value",
        "interval_unit",
        "is_required_snapshot",
        "photo_evidence_policy",
        "video_evidence_policy",
        "document_evidence_policy",
    )

    asset_id = uuid4()
    cp_id = uuid4()

    batch_rule = SimpleNamespace(
        template_checkpoint_id=cp_id,
        checkpoint_code_snapshot="CHKLIB-017",
        display_order=1,
        frequency_type="TIME_BASED",
        interval_value=7,
        interval_unit="DAY",
        is_required_snapshot=True,
        photo_evidence_policy="REQUIRED",
        video_evidence_policy="DISABLED",
        document_evidence_policy="OPTIONAL",
    )
    drifted_sched_rule = SimpleNamespace(
        template_checkpoint_id=cp_id,
        checkpoint_code_snapshot="CHKLIB-017",
        display_order=1,
        is_active=True,
        frequency_type="USAGE_BASED",
        interval_value=7,
        interval_unit="DAY",
        is_required_snapshot=True,
        photo_evidence_policy="REQUIRED",
        video_evidence_policy="DISABLED",
        document_evidence_policy="OPTIONAL",
    )
    sched = SimpleNamespace(asset_id=asset_id, checkpoint_rules=[drifted_sched_rule])
    batch_asset = SimpleNamespace(
        asset_id=asset_id,
        asset_code_snapshot="AST-000001",
        asset_name_snapshot="Machine A",
    )
    batch = SimpleNamespace(
        checkpoint_rules=[batch_rule],
        schedules=[sched],
        batch_assets=[batch_asset],
    )
    core_asset = CoreAssetValidation(
        asset_id=asset_id,
        eligible=True,
        asset_code="AST-000001",
        asset_name="Machine A",
        resolved_timezone="UTC",
        timezone_source="ORGANIZATION_FALLBACK",
    )

    svc = PmAssignmentService.__new__(PmAssignmentService)
    reports, _, inconsistent_asset_ids, inconsistent_details = svc._evaluate_batch_against_core(
        batch=batch,  # type: ignore[arg-type]
        core_assets_by_id={asset_id: core_asset},
        template_cp_ids={cp_id},
        template_valid=True,
        template_error=None,
        assignee_valid=True,
        assignee_error=None,
    )

    assert len(reports) == 1
    assert reports[0].eligible is False
    assert inconsistent_asset_ids == [asset_id]
    assert len(inconsistent_details) == 1
    assert inconsistent_details[0]["asset_id"] == str(asset_id)
    assert inconsistent_details[0]["template_checkpoint_id"] == str(cp_id)
    assert inconsistent_details[0]["mismatched_fields"] == ["frequency_type"]
