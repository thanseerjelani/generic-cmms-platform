"""Service orchestrating subtree lifecycle operations.

Supports dry-run preview, deterministic snapshot hashing, and atomic leaf-first execution.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.modules.identity.models import User
from app.modules.locations.dependencies import assert_location_in_scope
from app.modules.locations.protocols.dependency_checker import (
    LocationDependencyRegistry,
)
from app.modules.locations.repositories.location_repository import LocationRepository
from app.modules.locations.schemas.subtree import (
    SubtreeBlockerOut,
    SubtreeDryRunOut,
    SubtreeExecuteOut,
    SubtreeExecuteRequest,
    SubtreeNodePreviewOut,
)


class LocationSubtreeService:
    """Orchestrates subtree dry-run discovery, snapshot hashing, and leaf-first execution."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repo = LocationRepository(session)

    @staticmethod
    def compute_snapshot_hash(
        root_id: UUID,
        operation_type: str,
        nodes: list[dict[str, Any]],
        node_blockers: dict[UUID, list[SubtreeBlockerOut]],
    ) -> str:
        """Compute canonical SHA-256 hash over subtree state and dependency blockers."""
        serialized_nodes = []
        for n in sorted(nodes, key=lambda x: str(x["id"])):
            nid = n["id"]
            blockers = node_blockers.get(nid, [])
            blocker_details = sorted(
                [
                    {
                        "category": b.category,
                        "code": b.blocker_code,
                        "entity_id": str(b.metadata.get("entity_id", "")) if b.metadata else "",
                    }
                    for b in blockers
                ],
                key=lambda x: (x["code"], x["entity_id"]),
            )
            serialized_nodes.append(
                {
                    "blockers": blocker_details,
                    "id": str(nid),
                    "parent_id": str(n["parent_location_id"]) if n["parent_location_id"] else None,
                    "status": str(n["status"]),
                    "type_code": str(n["type_code"]),
                    "version": int(n["version"]),
                }
            )

        payload = {
            "nodes": serialized_nodes,
            "operation_type": operation_type,
            "root_id": str(root_id),
        }
        canonical_str = json.dumps(payload, sort_keys=True, separators=(",", ":"))
        return hashlib.sha256(canonical_str.encode("utf-8")).hexdigest()

    async def dry_run_deactivate_subtree(
        self, root_location_id: UUID, actor: User
    ) -> SubtreeDryRunOut:
        """Preview deactivation of a complete location subtree without mutating database state."""
        await assert_location_in_scope(root_location_id, actor.id, self.session)

        nodes = await self.repo.get_subtree_records(root_location_id)
        if not nodes:
            raise NotFoundError("Location not found.")

        root_node = nodes[0]
        node_blockers: dict[UUID, list[SubtreeBlockerOut]] = {n["id"]: [] for n in nodes}
        node_previews: list[SubtreeNodePreviewOut] = []

        # Validate root location eligibility
        if root_node["status"] == "ARCHIVED":
            node_blockers[root_node["id"]].append(
                SubtreeBlockerOut(
                    location_id=root_node["id"],
                    location_code=root_node["location_code"],
                    blocker_code="CANNOT_DEACTIVATE_ARCHIVED_ROOT",
                    message="Cannot deactivate subtree: root location is already ARCHIVED.",
                    category="STATUS_INVARIANT",
                )
            )
        elif root_node["status"] == "INACTIVE":
            node_blockers[root_node["id"]].append(
                SubtreeBlockerOut(
                    location_id=root_node["id"],
                    location_code=root_node["location_code"],
                    blocker_code="ROOT_ALREADY_INACTIVE",
                    message="Cannot deactivate subtree: root location is already INACTIVE.",
                    category="STATUS_INVARIANT",
                )
            )

        # Evaluate each node in the discovered subtree
        for node in nodes:
            nid = node["id"]
            code = node["location_code"]
            status = node["status"]

            if status == "ACTIVE":
                proposed = "INACTIVE"
                will_change = True

                # Check external dependencies (active work orders, assets, PM schedules)
                try:
                    ext_blockers = await LocationDependencyRegistry.check_deactivation_blockers(
                        nid, self.session
                    )
                    for b in ext_blockers:
                        node_blockers[nid].append(
                            SubtreeBlockerOut(
                                location_id=nid,
                                location_code=code,
                                blocker_code=b.code,
                                message=b.message,
                                category="DEPENDENCY",
                                metadata={"entity_id": b.entity_id, "module": b.module},
                            )
                        )
                except Exception as e:
                    # Fail-closed semantics
                    node_blockers[nid].append(
                        SubtreeBlockerOut(
                            location_id=nid,
                            location_code=code,
                            blocker_code="DEPENDENCY_CHECK_FAILED",
                            message=f"Dependency check failed closed: {e}",
                            category="DEPENDENCY",
                        )
                    )
            elif status == "INACTIVE":
                proposed = "INACTIVE"
                will_change = False
            else:  # ARCHIVED
                proposed = "ARCHIVED"
                will_change = False

            node_previews.append(
                SubtreeNodePreviewOut(
                    id=nid,
                    location_code=code,
                    name=node["name"],
                    location_type_code=node["type_code"],
                    parent_location_id=node["parent_location_id"],
                    depth=node["depth"],
                    current_status=status,
                    proposed_status=proposed,
                    will_change=will_change,
                    current_version=node["version"],
                    blockers=node_blockers[nid],
                )
            )

        all_blockers = [b for blockers in node_blockers.values() for b in blockers]
        total_to_change = sum(1 for p in node_previews if p.will_change)
        can_execute = len(all_blockers) == 0 and total_to_change > 0
        snapshot_hash = self.compute_snapshot_hash(
            root_location_id, "DEACTIVATE_SUBTREE", nodes, node_blockers
        )

        return SubtreeDryRunOut(
            root_location_id=root_node["id"],
            root_location_code=root_node["location_code"],
            root_location_name=root_node["name"],
            operation_type="DEACTIVATE_SUBTREE",
            current_root_status=root_node["status"],
            current_root_version=root_node["version"],
            snapshot_hash=snapshot_hash,
            generated_at=datetime.now(timezone.utc),
            total_nodes_discovered=len(nodes),
            total_nodes_to_change=total_to_change,
            total_nodes_unchanged=len(nodes) - total_to_change,
            total_blockers=len(all_blockers),
            can_execute=can_execute,
            nodes=node_previews,
            blockers=all_blockers,
        )

    async def execute_deactivate_subtree(
        self,
        root_location_id: UUID,
        payload: SubtreeExecuteRequest,
        actor: User,
    ) -> SubtreeExecuteOut:
        """Atomically deactivate an entire subtree leaf-first after verifying snapshot hash."""
        if not payload.confirm:
            raise ValidationError(
                "Confirmation ('confirm': true) is mandatory to execute subtree deactivation."
            )

        await assert_location_in_scope(root_location_id, actor.id, self.session)

        # 1. Discover initial candidate subtree
        initial_nodes = await self.repo.get_subtree_records(root_location_id)
        if not initial_nodes:
            raise NotFoundError("Location not found.")

        # 2. Acquire exclusive locks on all subtree nodes in ascending UUID order
        ids_to_lock = [n["id"] for n in initial_nodes]
        sorted_ids = sorted(set(ids_to_lock))

        locked_map = {}
        for lid in sorted_ids:
            row = await self.repo.get_by_id_for_update(lid)
            if row is None:
                raise ConflictError(
                    f"Subtree changed during lock acquisition: location '{lid}' not found."
                )
            locked_map[lid] = row

        root_row = locked_map[root_location_id]

        # 3. Revalidate user location access scope under lock before mutating
        await assert_location_in_scope(root_location_id, actor.id, self.session)

        # 4. Re-fetch subtree after locks are acquired to detect hierarchy races
        fresh_nodes = await self.repo.get_subtree_records(root_location_id)
        fresh_ids = {n["id"] for n in fresh_nodes}
        if fresh_ids != set(ids_to_lock):
            raise ConflictError(
                "Subtree hierarchy membership changed during execution. "
                "Please perform a fresh dry-run."
            )

        # 4. Validate expected root version
        if payload.expected_root_version != root_row.version:
            raise ConflictError(
                "Optimistic concurrency conflict: supplied root version "
                f"{payload.expected_root_version} does not match version {root_row.version}."
            )

        # 5. Recompute fresh blockers and evaluate eligibility under lock
        node_blockers: dict[UUID, list[SubtreeBlockerOut]] = {n["id"]: [] for n in fresh_nodes}
        if root_row.status == "ARCHIVED":
            node_blockers[root_row.id].append(
                SubtreeBlockerOut(
                    location_id=root_row.id,
                    location_code=root_row.location_code,
                    blocker_code="CANNOT_DEACTIVATE_ARCHIVED_ROOT",
                    message="Cannot deactivate subtree: root location is already ARCHIVED.",
                    category="STATUS_INVARIANT",
                )
            )
        elif root_row.status == "INACTIVE":
            node_blockers[root_row.id].append(
                SubtreeBlockerOut(
                    location_id=root_row.id,
                    location_code=root_row.location_code,
                    blocker_code="ROOT_ALREADY_INACTIVE",
                    message="Cannot deactivate subtree: root location is already INACTIVE.",
                    category="STATUS_INVARIANT",
                )
            )

        for node in fresh_nodes:
            nid = node["id"]
            code = node["location_code"]
            loc_row = locked_map[nid]
            if loc_row.status == "ACTIVE":
                try:
                    ext_blockers = await LocationDependencyRegistry.check_deactivation_blockers(
                        nid, self.session
                    )
                    for b in ext_blockers:
                        node_blockers[nid].append(
                            SubtreeBlockerOut(
                                location_id=nid,
                                location_code=code,
                                blocker_code=b.code,
                                message=b.message,
                                category="DEPENDENCY",
                                metadata={"entity_id": b.entity_id, "module": b.module},
                            )
                        )
                except Exception as e:
                    node_blockers[nid].append(
                        SubtreeBlockerOut(
                            location_id=nid,
                            location_code=code,
                            blocker_code="DEPENDENCY_CHECK_FAILED",
                            message=f"Dependency check failed closed: {e}",
                            category="DEPENDENCY",
                        )
                    )

        all_blockers = [b for blockers in node_blockers.values() for b in blockers]
        if all_blockers:
            raise ConflictError(
                f"Subtree execution blocked: {len(all_blockers)} blocking conditions exist."
            )

        # 6. Validate snapshot hash against recomputed fresh snapshot
        recomputed_hash = self.compute_snapshot_hash(
            root_location_id, "DEACTIVATE_SUBTREE", fresh_nodes, node_blockers
        )
        if recomputed_hash != payload.snapshot_hash:
            raise ConflictError(
                "Snapshot hash mismatch: subtree state or dependencies changed since dry-run. "
                "Please perform a fresh dry-run."
            )

        # 7. Execute transitions in strictly leaf-first order (highest depth to lowest depth / root)
        nodes_to_change = [n for n in fresh_nodes if locked_map[n["id"]].status == "ACTIVE"]
        if not nodes_to_change:
            raise ConflictError("No active locations to deactivate in the selected subtree.")

        nodes_to_change.sort(key=lambda n: (-n["depth"], str(n["id"])))

        batch_id = uuid4()
        now = datetime.now(timezone.utc)
        affected_ids: list[UUID] = []

        for n in nodes_to_change:
            loc = locked_map[n["id"]]
            old_version = loc.version
            loc.status = "INACTIVE"
            loc.version += 1
            loc.updated_at = now
            loc.updated_by_user_id = actor.id
            affected_ids.append(loc.id)

            audit_meta: dict[str, Any] = {
                "batch_operation_id": str(batch_id),
                "depth": n["depth"],
                "new_status": "INACTIVE",
                "new_version": loc.version,
                "old_status": "ACTIVE",
                "previous_status": "ACTIVE",
                "previous_version": old_version,
                "source": "subtree_deactivate",
                "subtree_root_id": str(root_location_id),
            }
            if payload.reason:
                audit_meta["reason"] = payload.reason

            await self.repo.record_audit_log(
                event_code="LOCATION_DEACTIVATED",
                actor_user_id=actor.id,
                target_id=loc.id,
                metadata=audit_meta,
            )

        await self.session.flush()

        return SubtreeExecuteOut(
            operation_id=batch_id,
            root_location_id=root_location_id,
            operation_type="DEACTIVATE_SUBTREE",
            total_nodes_discovered=len(fresh_nodes),
            locations_changed=len(affected_ids),
            locations_unchanged=len(fresh_nodes) - len(affected_ids),
            final_root_status=root_row.status,
            executed_at=now,
            affected_location_ids=affected_ids,
            audit_event_count=len(affected_ids),
        )

    async def dry_run_archive_subtree(
        self, root_location_id: UUID, actor: User
    ) -> SubtreeDryRunOut:
        """Preview archival of an inactive location subtree without mutating database state."""
        await assert_location_in_scope(root_location_id, actor.id, self.session)

        nodes = await self.repo.get_subtree_records(root_location_id)
        if not nodes:
            raise NotFoundError("Location not found.")

        root_node = nodes[0]
        node_blockers: dict[UUID, list[SubtreeBlockerOut]] = {n["id"]: [] for n in nodes}
        node_previews: list[SubtreeNodePreviewOut] = []

        # Validate root location eligibility
        if root_node["status"] == "ACTIVE":
            node_blockers[root_node["id"]].append(
                SubtreeBlockerOut(
                    location_id=root_node["id"],
                    location_code=root_node["location_code"],
                    blocker_code="ROOT_IS_ACTIVE",
                    message=(
                        "Cannot archive subtree: root location must be INACTIVE before archiving."
                    ),
                    category="STATUS_INVARIANT",
                )
            )
        elif root_node["status"] == "ARCHIVED":
            node_blockers[root_node["id"]].append(
                SubtreeBlockerOut(
                    location_id=root_node["id"],
                    location_code=root_node["location_code"],
                    blocker_code="ROOT_ALREADY_ARCHIVED",
                    message="Cannot archive subtree: root location is already ARCHIVED.",
                    category="STATUS_INVARIANT",
                )
            )

        # Evaluate each node in the discovered subtree
        for node in nodes:
            nid = node["id"]
            code = node["location_code"]
            status = node["status"]

            if status == "ACTIVE":
                proposed = "ACTIVE"
                will_change = False
                # Active descendant is an immediate blocker for subtree archival
                node_blockers[nid].append(
                    SubtreeBlockerOut(
                        location_id=nid,
                        location_code=code,
                        blocker_code="ACTIVE_DESCENDANT_BLOCKS_ARCHIVE",
                        message=f"Location '{code}' is ACTIVE and blocks subtree archival.",
                        category="STATUS_INVARIANT",
                    )
                )
            elif status == "INACTIVE":
                proposed = "ARCHIVED"
                will_change = True

                # Check external dependencies for archival
                try:
                    ext_blockers = await LocationDependencyRegistry.check_archive_blockers(
                        nid, self.session
                    )
                    for b in ext_blockers:
                        node_blockers[nid].append(
                            SubtreeBlockerOut(
                                location_id=nid,
                                location_code=code,
                                blocker_code=b.code,
                                message=b.message,
                                category="DEPENDENCY",
                                metadata={"entity_id": b.entity_id, "module": b.module},
                            )
                        )
                except Exception as e:
                    node_blockers[nid].append(
                        SubtreeBlockerOut(
                            location_id=nid,
                            location_code=code,
                            blocker_code="DEPENDENCY_CHECK_FAILED",
                            message=f"Dependency check failed closed: {e}",
                            category="DEPENDENCY",
                        )
                    )
            else:  # ARCHIVED
                proposed = "ARCHIVED"
                will_change = False

            node_previews.append(
                SubtreeNodePreviewOut(
                    id=nid,
                    location_code=code,
                    name=node["name"],
                    location_type_code=node["type_code"],
                    parent_location_id=node["parent_location_id"],
                    depth=node["depth"],
                    current_status=status,
                    proposed_status=proposed,
                    will_change=will_change,
                    current_version=node["version"],
                    blockers=node_blockers[nid],
                )
            )

        all_blockers = [b for blockers in node_blockers.values() for b in blockers]
        total_to_change = sum(1 for p in node_previews if p.will_change)
        can_execute = len(all_blockers) == 0 and total_to_change > 0
        snapshot_hash = self.compute_snapshot_hash(
            root_location_id, "ARCHIVE_SUBTREE", nodes, node_blockers
        )

        return SubtreeDryRunOut(
            root_location_id=root_node["id"],
            root_location_code=root_node["location_code"],
            root_location_name=root_node["name"],
            operation_type="ARCHIVE_SUBTREE",
            current_root_status=root_node["status"],
            current_root_version=root_node["version"],
            snapshot_hash=snapshot_hash,
            generated_at=datetime.now(timezone.utc),
            total_nodes_discovered=len(nodes),
            total_nodes_to_change=total_to_change,
            total_nodes_unchanged=len(nodes) - total_to_change,
            total_blockers=len(all_blockers),
            can_execute=can_execute,
            nodes=node_previews,
            blockers=all_blockers,
        )

    async def execute_archive_subtree(
        self,
        root_location_id: UUID,
        payload: SubtreeExecuteRequest,
        actor: User,
    ) -> SubtreeExecuteOut:
        """Atomically archive an entire inactive subtree leaf-first after verifying hash."""
        if not payload.confirm:
            raise ValidationError(
                "Confirmation ('confirm': true) is mandatory to execute subtree archival."
            )

        await assert_location_in_scope(root_location_id, actor.id, self.session)

        # 1. Discover initial candidate subtree
        initial_nodes = await self.repo.get_subtree_records(root_location_id)
        if not initial_nodes:
            raise NotFoundError("Location not found.")

        # 2. Acquire exclusive locks on all subtree nodes in ascending UUID order
        ids_to_lock = [n["id"] for n in initial_nodes]
        sorted_ids = sorted(set(ids_to_lock))

        locked_map = {}
        for lid in sorted_ids:
            row = await self.repo.get_by_id_for_update(lid)
            if row is None:
                raise ConflictError(
                    f"Subtree changed during lock acquisition: location '{lid}' not found."
                )
            locked_map[lid] = row

        root_row = locked_map[root_location_id]

        # 3. Revalidate user location access scope under lock before mutating
        await assert_location_in_scope(root_location_id, actor.id, self.session)

        # 4. Re-fetch subtree after locks are acquired to detect hierarchy races
        fresh_nodes = await self.repo.get_subtree_records(root_location_id)
        fresh_ids = {n["id"] for n in fresh_nodes}
        if fresh_ids != set(ids_to_lock):
            raise ConflictError(
                "Subtree hierarchy membership changed during execution. "
                "Please perform a fresh dry-run."
            )

        # 4. Validate expected root version
        if payload.expected_root_version != root_row.version:
            raise ConflictError(
                "Optimistic concurrency conflict: supplied root version "
                f"{payload.expected_root_version} does not match version {root_row.version}."
            )

        # 5. Recompute fresh blockers and evaluate eligibility under lock
        node_blockers: dict[UUID, list[SubtreeBlockerOut]] = {n["id"]: [] for n in fresh_nodes}
        if root_row.status == "ACTIVE":
            node_blockers[root_row.id].append(
                SubtreeBlockerOut(
                    location_id=root_row.id,
                    location_code=root_row.location_code,
                    blocker_code="ROOT_IS_ACTIVE",
                    message=(
                        "Cannot archive subtree: root location must be INACTIVE before archiving."
                    ),
                    category="STATUS_INVARIANT",
                )
            )
        elif root_row.status == "ARCHIVED":
            node_blockers[root_row.id].append(
                SubtreeBlockerOut(
                    location_id=root_row.id,
                    location_code=root_row.location_code,
                    blocker_code="ROOT_ALREADY_ARCHIVED",
                    message="Cannot archive subtree: root location is already ARCHIVED.",
                    category="STATUS_INVARIANT",
                )
            )

        for node in fresh_nodes:
            nid = node["id"]
            code = node["location_code"]
            loc_row = locked_map[nid]
            if loc_row.status == "ACTIVE":
                node_blockers[nid].append(
                    SubtreeBlockerOut(
                        location_id=nid,
                        location_code=code,
                        blocker_code="ACTIVE_DESCENDANT_BLOCKS_ARCHIVE",
                        message=f"Location '{code}' is ACTIVE and blocks subtree archival.",
                        category="STATUS_INVARIANT",
                    )
                )
            elif loc_row.status == "INACTIVE":
                try:
                    ext_blockers = await LocationDependencyRegistry.check_archive_blockers(
                        nid, self.session
                    )
                    for b in ext_blockers:
                        node_blockers[nid].append(
                            SubtreeBlockerOut(
                                location_id=nid,
                                location_code=code,
                                blocker_code=b.code,
                                message=b.message,
                                category="DEPENDENCY",
                                metadata={"entity_id": b.entity_id, "module": b.module},
                            )
                        )
                except Exception as e:
                    node_blockers[nid].append(
                        SubtreeBlockerOut(
                            location_id=nid,
                            location_code=code,
                            blocker_code="DEPENDENCY_CHECK_FAILED",
                            message=f"Dependency check failed closed: {e}",
                            category="DEPENDENCY",
                        )
                    )

        all_blockers = [b for blockers in node_blockers.values() for b in blockers]
        if all_blockers:
            raise ConflictError(
                f"Subtree execution blocked: {len(all_blockers)} blocking conditions exist."
            )

        # 6. Validate snapshot hash against recomputed fresh snapshot
        recomputed_hash = self.compute_snapshot_hash(
            root_location_id, "ARCHIVE_SUBTREE", fresh_nodes, node_blockers
        )
        if recomputed_hash != payload.snapshot_hash:
            raise ConflictError(
                "Snapshot hash mismatch: subtree state or dependencies changed since dry-run. "
                "Please perform a fresh dry-run."
            )

        # 7. Execute transitions in strictly leaf-first order (highest depth to lowest depth / root)
        nodes_to_change = [n for n in fresh_nodes if locked_map[n["id"]].status == "INACTIVE"]
        if not nodes_to_change:
            raise ConflictError("No inactive locations to archive in the selected subtree.")

        nodes_to_change.sort(key=lambda n: (-n["depth"], str(n["id"])))

        batch_id = uuid4()
        now = datetime.now(timezone.utc)
        affected_ids: list[UUID] = []

        for n in nodes_to_change:
            loc = locked_map[n["id"]]
            old_version = loc.version
            loc.status = "ARCHIVED"
            loc.archived_at = now
            loc.version += 1
            loc.updated_at = now
            loc.updated_by_user_id = actor.id
            affected_ids.append(loc.id)

            audit_meta: dict[str, Any] = {
                "archived_at": now.isoformat(),
                "batch_operation_id": str(batch_id),
                "depth": n["depth"],
                "new_status": "ARCHIVED",
                "new_version": loc.version,
                "old_status": "INACTIVE",
                "previous_status": "INACTIVE",
                "previous_version": old_version,
                "source": "subtree_archive",
                "subtree_root_id": str(root_location_id),
            }
            if payload.reason:
                audit_meta["reason"] = payload.reason

            await self.repo.record_audit_log(
                event_code="LOCATION_ARCHIVED",
                actor_user_id=actor.id,
                target_id=loc.id,
                metadata=audit_meta,
            )

        await self.session.flush()

        return SubtreeExecuteOut(
            operation_id=batch_id,
            root_location_id=root_location_id,
            operation_type="ARCHIVE_SUBTREE",
            total_nodes_discovered=len(fresh_nodes),
            locations_changed=len(affected_ids),
            locations_unchanged=len(fresh_nodes) - len(affected_ids),
            final_root_status=root_row.status,
            executed_at=now,
            affected_location_ids=affected_ids,
            audit_event_count=len(affected_ids),
        )
