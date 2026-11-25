"""Domain mapper translating validated event envelopes into persistent notification jobs."""

from __future__ import annotations

from typing import Any

from app.events.schemas import (
    EventEnvelope,
    OrganizationSetupCompletedV1Payload,
    OrganizationSetupCompletedV2Payload,
    UserInvitedV1Payload,
    UserInvitedV2Payload,
    UserWelcomeV1Payload,
    UserWelcomeV2Payload,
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
