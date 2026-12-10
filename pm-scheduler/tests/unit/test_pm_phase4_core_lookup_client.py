"""HTTP transport unit tests for CoreDomainClient.lookup_pm_work_order (Phase 4).

Verifies the canonical service-to-service HTTP contract against ``httpx.MockTransport``:
- Method: ``POST``
- Path: ``/internal/work-orders/pm-lookup`` (no ``/api/v1`` prefix)
- Auth header: ``X-Internal-Service-Key`` only (no ``X-User-Authorization``)
- JSON body: ``{"organization_id": ..., "pm_occurrence_id": ...}``
- Strict response parsing & fail-closed error handling (401, 5xx, network errors, malformed data)
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from uuid import uuid4

import httpx
import pytest
from pydantic import ValidationError

from app.core.exceptions import ServiceUnavailableError
from app.integrations.core_domain.client import CoreDomainClient, CorePmWorkOrderLookupResult
from tests.conftest import make_pm_test_settings


@pytest.mark.anyio
async def test_lookup_pm_work_order_http_contract_and_valid_response_parsing() -> None:
    """Assert exact method, path, headers, body, and parsed CorePmWorkOrderLookupResult."""
    org_id = uuid4()
    occ_id = uuid4()
    wo_id = uuid4()
    cancelled_at = datetime(2026, 12, 8, 14, 30, tzinfo=timezone.utc)
    created_at = datetime(2026, 12, 8, 8, 0, tzinfo=timezone.utc)
    captured: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(request)
        return httpx.Response(
            status_code=200,
            json={
                "found": True,
                "work_order_id": str(wo_id),
                "work_order_number": "WO-000042",
                "status": "CANCELLED",
                "requires_verification": False,
                "verified_at": None,
                "closed_at": None,
                "cancelled_at": cancelled_at.isoformat(),
                "cancellation_reason": "Asset decommissioned for turnaround",
                "idempotency_key": f"pm:occ:{occ_id}",
                "created_at": created_at.isoformat(),
                "qualifying_milestone_reached": "NONE",
            },
        )

    settings = make_pm_test_settings()
    client = CoreDomainClient(settings, transport=httpx.MockTransport(handler))

    result = await client.lookup_pm_work_order(
        organization_id=org_id,
        pm_occurrence_id=occ_id,
    )

    assert len(captured) == 1
    req = captured[0]
    assert req.method == "POST"
    assert req.url.path == "/internal/work-orders/pm-lookup"
    assert req.headers.get("X-Internal-Service-Key") == settings.internal_service_api_key
    assert "x-user-authorization" not in {k.lower() for k in req.headers}
    assert "authorization" not in {k.lower() for k in req.headers}
    assert json.loads(req.content.decode("utf-8")) == {
        "organization_id": str(org_id),
        "pm_occurrence_id": str(occ_id),
    }

    assert isinstance(result, CorePmWorkOrderLookupResult)
    assert result.found is True
    assert result.work_order_id == wo_id
    assert result.work_order_number == "WO-000042"
    assert result.status == "CANCELLED"
    assert result.cancelled_at == cancelled_at
    assert result.cancellation_reason == "Asset decommissioned for turnaround"
    assert result.qualifying_milestone_reached == "NONE"


@pytest.mark.anyio
async def test_lookup_pm_work_order_not_found_response_parses_cleanly() -> None:
    """Valid 200 found=False response parses into CorePmWorkOrderLookupResult(found=False)."""
    org_id = uuid4()
    occ_id = uuid4()

    def handler(request: httpx.Request) -> httpx.Response:
        assert request.method == "POST"
        assert request.url.path == "/internal/work-orders/pm-lookup"
        return httpx.Response(status_code=200, json={"found": False})

    client = CoreDomainClient(make_pm_test_settings(), transport=httpx.MockTransport(handler))
    result = await client.lookup_pm_work_order(organization_id=org_id, pm_occurrence_id=occ_id)
    assert result.found is False
    assert result.work_order_id is None
    assert result.status is None


@pytest.mark.anyio
@pytest.mark.parametrize(
    "status_code",
    [401, 403, 404, 500, 502, 503],
)
async def test_lookup_pm_work_order_fails_closed_on_non_200_statuses(status_code: int) -> None:
    """HTTP 401, 4xx, and 5xx responses fail closed via ServiceUnavailableError."""

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(status_code=status_code, json={"detail": "error"})

    client = CoreDomainClient(make_pm_test_settings(), transport=httpx.MockTransport(handler))
    with pytest.raises(ServiceUnavailableError):
        await client.lookup_pm_work_order(organization_id=uuid4(), pm_occurrence_id=uuid4())


@pytest.mark.anyio
async def test_lookup_pm_work_order_fails_closed_on_network_errors() -> None:
    """Transport/connect errors fail closed via ServiceUnavailableError."""

    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Core backend unreachable", request=request)

    client = CoreDomainClient(make_pm_test_settings(), transport=httpx.MockTransport(handler))
    with pytest.raises(ServiceUnavailableError):
        await client.lookup_pm_work_order(organization_id=uuid4(), pm_occurrence_id=uuid4())


@pytest.mark.anyio
async def test_lookup_pm_work_order_rejects_malformed_responses() -> None:
    """Non-dict JSON, unparseable JSON, and schema-invalid payloads never become valid results."""
    # 1. JSON array instead of object -> ServiceUnavailableError
    client_list = CoreDomainClient(
        make_pm_test_settings(),
        transport=httpx.MockTransport(lambda _req: httpx.Response(200, json=["not", "an", "obj"])),
    )
    with pytest.raises(ServiceUnavailableError):
        await client_list.lookup_pm_work_order(organization_id=uuid4(), pm_occurrence_id=uuid4())

    # 2. Invalid raw JSON body -> json.JSONDecodeError (ValueError)
    client_bad_json = CoreDomainClient(
        make_pm_test_settings(),
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(
                200, content=b"{broken-json", headers={"content-type": "application/json"}
            )
        ),
    )
    with pytest.raises(ValueError):
        await client_bad_json.lookup_pm_work_order(
            organization_id=uuid4(), pm_occurrence_id=uuid4()
        )

    # 3. Missing required 'found' key -> ValidationError
    client_missing_found = CoreDomainClient(
        make_pm_test_settings(),
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"status": "CANCELLED"})
        ),
    )
    with pytest.raises(ValidationError):
        await client_missing_found.lookup_pm_work_order(
            organization_id=uuid4(), pm_occurrence_id=uuid4()
        )

    # 4. Invalid UUID / invalid qualifying_milestone_reached -> ValidationError
    client_bad_schema = CoreDomainClient(
        make_pm_test_settings(),
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(
                200,
                json={
                    "found": True,
                    "work_order_id": "not-a-uuid",
                    "status": "CANCELLED",
                },
            )
        ),
    )
    with pytest.raises(ValidationError):
        await client_bad_schema.lookup_pm_work_order(
            organization_id=uuid4(), pm_occurrence_id=uuid4()
        )
