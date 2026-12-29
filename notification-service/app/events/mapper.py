"""Domain mapper translating validated event envelopes into persistent notification jobs."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from app.events.schemas import (
    EventEnvelope,
    InventoryLifecycleNotificationV1Payload,
    InventoryStockRequestCreatedV1Payload,
    OrganizationSetupCompletedV1Payload,
    OrganizationSetupCompletedV2Payload,
    PmAssignmentActivatedNotificationV1Payload,
    UserInvitedV1Payload,
    UserInvitedV2Payload,
    UserWelcomeV1Payload,
    UserWelcomeV2Payload,
    WorkOrderLifecycleNotificationV1Payload,
    WorkOrderOverdueNotificationV1Payload,
)


def map_event_to_notification_jobs(envelope: EventEnvelope[Any]) -> list[dict[str, Any]]:
    """Map a validated event envelope to one or more notification job definitions.

    Invariants:
    1. Returns explicit, non-secret allowlisted payload keys only.
    2. Never includes invitation tokens, token hashes, passwords, or credentials.
    3. Returns an empty list for unhandled or non-notifiable event types.
    """
    event_type = envelope.event_type

    if event_type == "user.invited.v1":
        payload: UserInvitedV1Payload
        if isinstance(envelope.payload, UserInvitedV1Payload):
            payload = envelope.payload
        else:
            payload = UserInvitedV1Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": payload.invited_user_id,
                "recipient_destination": str(payload.recipient_email),
                "channel": "EMAIL",
                "template_code": "USER_INVITATION",
                "dispatch_eligible": False,
                "payload": {
                    "invitation_id": str(payload.invitation_id),
                    "organization_id": str(payload.organization_id),
                    "invited_by_user_id": str(payload.invited_by_user_id),
                    "expires_at": payload.expires_at.isoformat(),
                },
            }
        ]

    if event_type == "organization.setup_completed.v1":
        org_payload: OrganizationSetupCompletedV1Payload
        if isinstance(envelope.payload, OrganizationSetupCompletedV1Payload):
            org_payload = envelope.payload
        else:
            org_payload = OrganizationSetupCompletedV1Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": org_payload.initial_admin_user_id,
                "recipient_destination": str(org_payload.initial_admin_email),
                "channel": "EMAIL",
                "template_code": "ORGANIZATION_SETUP_COMPLETED",
                "dispatch_eligible": False,
                "payload": {
                    "organization_id": str(org_payload.organization_id),
                    "organization_name": org_payload.organization_name,
                    "setup_completed_at": org_payload.setup_completed_at.isoformat(),
                },
            }
        ]

    if event_type == "user.welcome.v1":
        welcome_payload: UserWelcomeV1Payload
        if isinstance(envelope.payload, UserWelcomeV1Payload):
            welcome_payload = envelope.payload
        else:
            welcome_payload = UserWelcomeV1Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": welcome_payload.user_id,
                "recipient_destination": str(welcome_payload.recipient_email),
                "channel": "EMAIL",
                "template_code": "USER_WELCOME",
                "dispatch_eligible": False,
                "payload": {
                    "organization_id": str(welcome_payload.organization_id),
                    "display_name": welcome_payload.display_name,
                    "activated_at": welcome_payload.activated_at.isoformat(),
                },
            }
        ]

    if event_type == "user.invited.v2":
        payload_v2: UserInvitedV2Payload
        if isinstance(envelope.payload, UserInvitedV2Payload):
            payload_v2 = envelope.payload
        else:
            payload_v2 = UserInvitedV2Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": payload_v2.invited_user_id,
                "recipient_destination": str(payload_v2.recipient_email),
                "channel": "EMAIL",
                "template_code": "USER_INVITATION",
                "dispatch_eligible": True,
                "payload": {
                    "event_version": 2,
                    "event_id": str(envelope.event_id),
                    "invitation_id": str(payload_v2.invitation_id),
                    "organization_id": str(payload_v2.organization_id),
                    "organization_name": payload_v2.organization_name,
                    "recipient_email": str(payload_v2.recipient_email),
                    "invited_by_user_id": str(payload_v2.invited_by_user_id),
                    "inviter_display_name": payload_v2.inviter_display_name,
                    "roles": payload_v2.roles,
                    "expires_at": payload_v2.expires_at.isoformat(),
                    "encrypted_token": payload_v2.encrypted_token.model_dump(),
                },
            }
        ]

    if event_type == "organization.setup_completed.v2":
        org_payload_v2: OrganizationSetupCompletedV2Payload
        if isinstance(envelope.payload, OrganizationSetupCompletedV2Payload):
            org_payload_v2 = envelope.payload
        else:
            org_payload_v2 = OrganizationSetupCompletedV2Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": org_payload_v2.initial_admin_user_id,
                "recipient_destination": str(org_payload_v2.initial_admin_email),
                "channel": "EMAIL",
                "template_code": "ORGANIZATION_SETUP_COMPLETED",
                "dispatch_eligible": True,
                "payload": {
                    "event_version": 2,
                    "organization_id": str(org_payload_v2.organization_id),
                    "organization_name": org_payload_v2.organization_name,
                    "initial_admin_email": str(org_payload_v2.initial_admin_email),
                    "initial_admin_display_name": org_payload_v2.initial_admin_display_name,
                    "setup_completed_at": org_payload_v2.setup_completed_at.isoformat(),
                },
            }
        ]

    if event_type == "user.welcome.v2":
        welcome_payload_v2: UserWelcomeV2Payload
        if isinstance(envelope.payload, UserWelcomeV2Payload):
            welcome_payload_v2 = envelope.payload
        else:
            welcome_payload_v2 = UserWelcomeV2Payload.model_validate(envelope.payload)

        return [
            {
                "recipient_user_id": welcome_payload_v2.user_id,
                "recipient_destination": str(welcome_payload_v2.recipient_email),
                "channel": "EMAIL",
                "template_code": "USER_WELCOME",
                "dispatch_eligible": True,
                "payload": {
                    "event_version": 2,
                    "user_id": str(welcome_payload_v2.user_id),
                    "organization_id": str(welcome_payload_v2.organization_id),
                    "organization_name": welcome_payload_v2.organization_name,
                    "recipient_email": str(welcome_payload_v2.recipient_email),
                    "display_name": welcome_payload_v2.display_name,
                    "activated_at": welcome_payload_v2.activated_at.isoformat(),
                },
            }
        ]

    return []


_INVENTORY_LIFECYCLE_EVENTS: frozenset[str] = frozenset(
    {
        "inventory.stock_request.approved.v1",
        "inventory.stock_request.rejected.v1",
        "inventory.stock_request.returned.v1",
        "inventory.stock_request.collected.v1",
        "inventory.tool_issue.reported.v1",
        "inventory.tool_issue.accepted.v1",
        "inventory.tool_issue.rejected.v1",
    }
)


def _inventory_lifecycle_copy(
    event_type: str, payload: InventoryLifecycleNotificationV1Payload
) -> tuple[str, str, str, str, UUID]:
    """Return title, message, action_url, entity_type, and entity_id for a lifecycle event."""
    actor = payload.actor_name or "A reviewer"
    technician = payload.technician_name or "A technician"
    item = f"{payload.material_name} ({payload.material_code})"
    note_suffix = f" Remarks: {payload.note}." if payload.note else ""
    category_suffix = f" Category: {payload.category_label}." if payload.category_label else ""

    if event_type == "inventory.stock_request.approved.v1":
        return (
            f"Inventory Request Accepted: {payload.material_code}",
            f"{actor} accepted your request for {payload.quantity} of {item}.{note_suffix}",
            "/inventory?tab=request",
            "STOCK_REQUEST",
            payload.stock_request_id,
        )
    if event_type == "inventory.stock_request.rejected.v1":
        return (
            f"Inventory Request Rejected: {payload.material_code}",
            f"{actor} rejected your request for {payload.quantity} of {item}.{note_suffix}",
            "/inventory?tab=request",
            "STOCK_REQUEST",
            payload.stock_request_id,
        )
    if event_type == "inventory.stock_request.returned.v1":
        return (
            f"Tool Return: {payload.material_code}",
            (
                f"{technician} returned {payload.quantity} of {item}."
                f"{note_suffix} Collect the tool to restore stock."
            ),
            "/inventory?tab=requested&section=returns",
            "STOCK_REQUEST",
            payload.stock_request_id,
        )
    if event_type == "inventory.stock_request.collected.v1":
        return (
            f"Tool Collected: {payload.material_code}",
            f"{actor} collected {payload.quantity} of {item} that you returned.",
            "/inventory?tab=return-status",
            "STOCK_REQUEST",
            payload.stock_request_id,
        )
    if event_type == "inventory.tool_issue.reported.v1":
        description_suffix = f" {payload.note}" if payload.note else ""
        return (
            f"Tool Issue Reported: {payload.material_code}",
            (
                f"{technician} reported an issue for {payload.quantity} of {item}."
                f"{category_suffix}{description_suffix}"
            ),
            "/inventory?tab=requested&section=issues",
            "TOOL_ISSUE",
            payload.tool_issue_id or payload.stock_request_id,
        )
    if event_type == "inventory.tool_issue.accepted.v1":
        return (
            f"Tool Issue Accepted: {payload.material_code}",
            f"{actor} accepted your tool issue for {payload.quantity} of {item}.{note_suffix}",
            "/inventory?tab=issues",
            "TOOL_ISSUE",
            payload.tool_issue_id or payload.stock_request_id,
        )
    return (
        f"Tool Issue Rejected: {payload.material_code}",
        f"{actor} rejected your tool issue for {payload.quantity} of {item}.{note_suffix}",
        "/inventory?tab=issues",
        "TOOL_ISSUE",
        payload.tool_issue_id or payload.stock_request_id,
    )


_WORK_ORDER_EVENT_LABELS: dict[str, tuple[str, str]] = {
    "work_order.assigned.v1": ("Work Order Assigned", "assigned"),
    "work_order.approved.v1": ("Work Order Approved", "approved"),
    "work_order.started.v1": ("Work Order Started", "started"),
    "work_order.held.v1": ("Work Order On Hold", "placed on hold"),
    "work_order.resumed.v1": ("Work Order Resumed", "resumed"),
    "work_order.completed.v1": ("Work Order Completed", "completed"),
    "work_order.verified.v1": ("Work Order Verified", "verified"),
    "work_order.closed.v1": ("Work Order Closed", "closed"),
    "work_order.cancelled.v1": ("Work Order Cancelled", "cancelled"),
}


def map_event_to_in_app_notifications(envelope: EventEnvelope[Any]) -> list[dict[str, Any]]:
    """Map a validated event envelope to per-user in-app notification records."""
    event_type = envelope.event_type

    if event_type in _WORK_ORDER_EVENT_LABELS:
        wo_payload = (
            envelope.payload
            if isinstance(envelope.payload, WorkOrderLifecycleNotificationV1Payload)
            else WorkOrderLifecycleNotificationV1Payload.model_validate(envelope.payload)
        )
        title_prefix, verb = _WORK_ORDER_EVENT_LABELS[event_type]
        actor = wo_payload.actor_name or "System"
        asset_label = (
            f"{wo_payload.asset_name} ({wo_payload.asset_code})"
            if wo_payload.asset_name and wo_payload.asset_code
            else (wo_payload.asset_name or wo_payload.asset_code or "Asset")
        )
        assignee = wo_payload.assignee_name or "assigned team/technician"

        if event_type == "work_order.assigned.v1":
            if wo_payload.actor_user_id is None:
                message = (
                    f"PM Work Order {wo_payload.work_order_number} for {asset_label} "
                    f"was created and assigned to {assignee}."
                )
            else:
                message = (
                    f"{actor} assigned {wo_payload.work_order_number} ({asset_label}) "
                    f"to {assignee}."
                )
        else:
            reason_suffix = f" Reason: {wo_payload.reason}" if wo_payload.reason else ""
            message = (
                f"{actor} {verb} {wo_payload.work_order_number} ({asset_label}).{reason_suffix}"
            )

        return [
            {
                "organization_id": wo_payload.organization_id,
                "recipient_user_id": recipient_id,
                "event_type": event_type,
                "category": "WORK_ORDER",
                "title": f"{title_prefix}: {wo_payload.work_order_number}",
                "message": message,
                "entity_type": "WORK_ORDER",
                "entity_id": wo_payload.work_order_id,
                "action_url": f"/work-orders/{wo_payload.work_order_id}",
                "actor_user_id": wo_payload.actor_user_id,
                "actor_name": actor,
                "metadata_json": {
                    "work_order_number": wo_payload.work_order_number,
                    "status": wo_payload.status,
                    "previous_status": wo_payload.previous_status,
                    "priority": wo_payload.priority,
                    "work_type": wo_payload.work_type,
                    "asset_name": wo_payload.asset_name,
                    "asset_code": wo_payload.asset_code,
                    "assignee_name": wo_payload.assignee_name,
                },
            }
            for recipient_id in dict.fromkeys(wo_payload.recipient_user_ids)
        ]

    if event_type == "pm.assignment.activated.v1":
        pm_payload = (
            envelope.payload
            if isinstance(envelope.payload, PmAssignmentActivatedNotificationV1Payload)
            else PmAssignmentActivatedNotificationV1Payload.model_validate(envelope.payload)
        )
        actor = pm_payload.actor_name or "Planner"
        assignee = pm_payload.assignee_name or "assigned technician/team"
        if pm_payload.asset_count == 1 and pm_payload.asset_names:
            asset_summary = pm_payload.asset_names[0]
        else:
            asset_summary = f"{pm_payload.asset_count} machines"
        batch_label = pm_payload.batch_name or pm_payload.batch_code
        message = (
            f"{actor} activated PM assignment {batch_label} for {asset_summary} "
            f"({pm_payload.checkpoint_count} checkpoints) assigned to {assignee}."
        )
        return [
            {
                "organization_id": pm_payload.organization_id,
                "recipient_user_id": recipient_id,
                "event_type": event_type,
                "category": "PM_ASSIGNMENT",
                "title": f"PM Assignment Activated: {pm_payload.batch_code}",
                "message": message,
                "entity_type": "PM_ASSIGNMENT_BATCH",
                "entity_id": pm_payload.batch_id,
                "action_url": "/pm/assignments",
                "actor_user_id": pm_payload.actor_user_id,
                "actor_name": actor,
                "metadata_json": {
                    "batch_code": pm_payload.batch_code,
                    "batch_name": pm_payload.batch_name,
                    "assignee_name": pm_payload.assignee_name,
                    "asset_count": pm_payload.asset_count,
                    "checkpoint_count": pm_payload.checkpoint_count,
                },
            }
            for recipient_id in dict.fromkeys(pm_payload.recipient_user_ids)
        ]

    if event_type == "inventory.stock_request.created.v1":
        request_payload = (
            envelope.payload
            if isinstance(envelope.payload, InventoryStockRequestCreatedV1Payload)
            else InventoryStockRequestCreatedV1Payload.model_validate(envelope.payload)
        )
        requester = request_payload.requested_by_name or "A technician"
        purpose_suffix = (
            f" Purpose: {request_payload.purpose_of_use}."
            if request_payload.purpose_of_use
            else ""
        )
        message = (
            f"{requester} requested {request_payload.quantity} of "
            f"{request_payload.material_name} ({request_payload.material_code})."
            f"{purpose_suffix}"
        )
        return [
            {
                "organization_id": request_payload.organization_id,
                "recipient_user_id": recipient_id,
                "event_type": event_type,
                "category": "INVENTORY",
                "title": f"Inventory Request: {request_payload.material_code}",
                "message": message,
                "entity_type": "STOCK_REQUEST",
                "entity_id": request_payload.stock_request_id,
                "action_url": "/inventory?tab=requested",
                "actor_user_id": request_payload.requested_by_user_id,
                "actor_name": requester,
                "metadata_json": {
                    "material_code": request_payload.material_code,
                    "material_name": request_payload.material_name,
                    "quantity": request_payload.quantity,
                    "purpose_of_use": request_payload.purpose_of_use,
                    "requested_by_name": requester,
                },
            }
            for recipient_id in dict.fromkeys(request_payload.recipient_user_ids)
        ]

    if event_type in _INVENTORY_LIFECYCLE_EVENTS:
        lifecycle_payload = (
            envelope.payload
            if isinstance(envelope.payload, InventoryLifecycleNotificationV1Payload)
            else InventoryLifecycleNotificationV1Payload.model_validate(envelope.payload)
        )
        title, message, action_url, entity_type, entity_id = _inventory_lifecycle_copy(
            event_type, lifecycle_payload
        )
        return [
            {
                "organization_id": lifecycle_payload.organization_id,
                "recipient_user_id": recipient_id,
                "event_type": event_type,
                "category": "INVENTORY",
                "title": title,
                "message": message,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "action_url": action_url,
                "actor_user_id": lifecycle_payload.actor_user_id,
                "actor_name": lifecycle_payload.actor_name,
                "metadata_json": {
                    "material_code": lifecycle_payload.material_code,
                    "material_name": lifecycle_payload.material_name,
                    "quantity": lifecycle_payload.quantity,
                    "actor_name": lifecycle_payload.actor_name,
                    "technician_name": lifecycle_payload.technician_name,
                    "note": lifecycle_payload.note,
                    "category_label": lifecycle_payload.category_label,
                    "stock_request_id": str(lifecycle_payload.stock_request_id),
                    "tool_issue_id": (
                        str(lifecycle_payload.tool_issue_id)
                        if lifecycle_payload.tool_issue_id is not None
                        else None
                    ),
                },
            }
            for recipient_id in dict.fromkeys(lifecycle_payload.recipient_user_ids)
        ]

    if event_type == "work_order.overdue.v1":
        overdue_payload = (
            envelope.payload
            if isinstance(envelope.payload, WorkOrderOverdueNotificationV1Payload)
            else WorkOrderOverdueNotificationV1Payload.model_validate(envelope.payload)
        )
        asset_label = (
            f"{overdue_payload.asset_name} ({overdue_payload.asset_code})"
            if overdue_payload.asset_name and overdue_payload.asset_code
            else (overdue_payload.asset_name or overdue_payload.asset_code or "Asset")
        )
        due_str = overdue_payload.due_at.strftime("%d %b %Y, %H:%M UTC")
        return [
            {
                "organization_id": overdue_payload.organization_id,
                "recipient_user_id": recipient_id,
                "event_type": event_type,
                "category": "WORK_ORDER",
                "title": f"Overdue Work Order: {overdue_payload.work_order_number}",
                "message": (
                    f"{overdue_payload.work_order_number} ({asset_label}) is overdue "
                    f"(was due {due_str})."
                ),
                "entity_type": "WORK_ORDER",
                "entity_id": overdue_payload.work_order_id,
                "action_url": f"/work-orders/{overdue_payload.work_order_id}",
                "actor_user_id": None,
                "actor_name": "System",
                "metadata_json": {
                    "work_order_number": overdue_payload.work_order_number,
                    "status": overdue_payload.status,
                    "priority": overdue_payload.priority,
                    "asset_name": overdue_payload.asset_name,
                    "asset_code": overdue_payload.asset_code,
                    "due_at": overdue_payload.due_at.isoformat(),
                },
            }
            for recipient_id in dict.fromkeys(overdue_payload.recipient_user_ids)
        ]

    return []
