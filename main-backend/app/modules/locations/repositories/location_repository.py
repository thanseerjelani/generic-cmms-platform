"""Database repository for Location CRUD, recursive CTE hierarchy, teams, and attachments."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.identity.models import AuditLog, Department, Team
from app.modules.locations.models.location import (
    Location,
    LocationAttachment,
    LocationTeamAssignment,
)
from app.modules.locations.models.location_scope import UserLocationScope
from app.modules.locations.models.location_type import (
    LocationType,
    LocationTypeTransition,
)


class LocationRepository:
    """Repository handling Location entities, recursive hierarchy CTEs, and attachments."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── Single Entity Lookups ──────────────────────────────────────────────────

    async def get_by_id(self, location_id: UUID) -> Location | None:
        """Fetch location by ID with eager relationships."""
        stmt = select(Location).where(Location.id == location_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_id_for_update(self, location_id: UUID) -> Location | None:
        """Fetch location by ID with exclusive row-level lock (FOR UPDATE)."""
        stmt = (
            select(Location)
            .where(Location.id == location_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_parent_location_id(self, location_id: UUID) -> UUID | None:
        """Fetch parent_location_id without taking row locks."""
        stmt = select(Location.parent_location_id).where(Location.id == location_id)
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_code(self, code: str) -> Location | None:
        """Fetch location by code (case-insensitive)."""
        clean = code.strip()
        stmt = select(Location).where(func.lower(Location.location_code) == func.lower(clean))
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_barcode(self, barcode: str) -> Location | None:
        """Fetch location by barcode value."""
        stmt = select(Location).where(Location.barcode_value == barcode.strip())
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_next_sequence_code(self, prefix: str = "LOC-") -> str:
        """Fetch the next monotonic value from core.location_code_seq."""
        seq_res = await self.session.execute(text("SELECT nextval('core.location_code_seq');"))
        val = seq_res.scalar_one()
        return f"{prefix}{val:06d}"

    # ── CRUD Operations ────────────────────────────────────────────────────────

    async def create_location(self, location: Location) -> Location:
        """Persist a new location record."""
        self.session.add(location)
        await self.session.flush()
        return location

    async def delete_location(self, location: Location) -> None:
        """Hard delete a location record (if dependencies permit)."""
        await self.session.delete(location)
        await self.session.flush()

    # ── Hierarchy & Transition Verification ───────────────────────────────────

    async def is_transition_allowed(self, parent_type_id: UUID, child_type_id: UUID) -> bool:
        """Check if parent_type -> child_type is permitted in core.location_type_transitions."""
        stmt = select(
            func.count(LocationTypeTransition.parent_type_id)
        ).where(
            LocationTypeTransition.parent_type_id == parent_type_id,
            LocationTypeTransition.child_type_id == child_type_id,
        )
        res = await self.session.execute(stmt)
        count = res.scalar_one()
        return count > 0

    async def is_descendant(self, potential_descendant_id: UUID, ancestor_id: UUID) -> bool:
        """Return True if potential_descendant_id is in the descendant subtree of ancestor_id."""
        cte_query = text(
            """
            WITH RECURSIVE descendants AS (
                SELECT id FROM core.locations WHERE parent_location_id = :ancestor_id
                UNION ALL
                SELECT c.id FROM core.locations c
                JOIN descendants d ON c.parent_location_id = d.id
            )
            SELECT EXISTS (SELECT 1 FROM descendants WHERE id = :candidate_id);
            """
        )
        res = await self.session.execute(
            cte_query,
            {"ancestor_id": ancestor_id, "candidate_id": potential_descendant_id},
        )
        return bool(res.scalar())

    async def has_children(self, location_id: UUID) -> bool:
        """Return True if any locations have parent_location_id == location_id."""
        stmt = select(func.count(Location.id)).where(Location.parent_location_id == location_id)
        res = await self.session.execute(stmt)
        return (res.scalar_one() or 0) > 0

    async def get_ancestors_chain(self, location_id: UUID) -> list[dict[str, Any]]:
        """Return ordered list of ancestor records from root down to (and including) location_id."""
        query = text(
            """
            WITH RECURSIVE ancestors AS (
                SELECT l.id, l.location_code, l.name, l.location_type_id,
                       l.parent_location_id, l.status, l.timezone,
                       t.code AS type_code, t.name AS type_name, t.is_site_level,
                       1 AS depth
                FROM core.locations l
                JOIN core.location_types t ON l.location_type_id = t.id
                WHERE l.id = :location_id
                UNION ALL
                SELECT p.id, p.location_code, p.name, p.location_type_id,
                       p.parent_location_id, p.status, p.timezone,
                       pt.code AS type_code, pt.name AS type_name, pt.is_site_level,
                       a.depth + 1
                FROM core.locations p
                JOIN core.location_types pt ON p.location_type_id = pt.id
                JOIN ancestors a ON p.id = a.parent_location_id
            )
            SELECT id, location_code, name, location_type_id, parent_location_id,
                   status, timezone, type_code, type_name, is_site_level, depth
            FROM ancestors
            ORDER BY depth DESC;
            """
        )
        res = await self.session.execute(query, {"location_id": location_id})
        rows = res.mappings().all()
        return [dict(r) for r in rows]

    async def get_direct_children(
        self,
        location_id: UUID | None,
        status_filter: str | None = None,
        user_id: UUID | None = None,
    ) -> list[Location]:
        """Fetch immediate children of a location (or root locations when location_id is None).

        If user_id is provided and the user is RESTRICTED:
        - When location_id is None: returns the user's visible scope roots.
        - When location_id is provided: returns children only if location_id is in scope.
        """
        if user_id is not None and not (await self.is_user_globally_scoped(user_id)):
            if location_id is None:
                effective_roots = await self.get_user_effective_scope_root_ids(user_id)
                if not effective_roots:
                    return []
                stmt = select(Location).where(Location.id.in_(effective_roots))
                if status_filter:
                    stmt = stmt.where(Location.status == status_filter)
                stmt = stmt.order_by(Location.sort_order, Location.name)
                res = await self.session.execute(stmt)
                return list(res.scalars().all())

            in_scope = await self.is_location_in_user_scope(user_id, location_id)
            if not in_scope:
                return []

        stmt = select(Location)
        if location_id is None:
            stmt = stmt.where(Location.parent_location_id.is_(None))
        else:
            stmt = stmt.where(Location.parent_location_id == location_id)

        if status_filter:
            stmt = stmt.where(Location.status == status_filter)

        stmt = stmt.order_by(Location.sort_order, Location.name)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_descendant_records(
        self, location_id: UUID, max_depth: int = 10
    ) -> list[dict[str, Any]]:
        """Fetch all descendants of a location ordered by depth, sort_order, and name."""
        query = text(
            """
            WITH RECURSIVE descendants AS (
                SELECT l.id, l.location_code, l.name, l.location_type_id,
                       l.parent_location_id, l.status, l.timezone, l.sort_order, l.version,
                       l.created_at, l.updated_at,
                       t.code AS type_code, t.name AS type_name,
                       1 AS depth
                FROM core.locations l
                JOIN core.location_types t ON l.location_type_id = t.id
                WHERE l.parent_location_id = :location_id
                UNION ALL
                SELECT c.id, c.location_code, c.name, c.location_type_id,
                       c.parent_location_id, c.status, c.timezone, c.sort_order, c.version,
                       c.created_at, c.updated_at,
                       ct.code AS type_code, ct.name AS type_name,
                       d.depth + 1
                FROM core.locations c
                JOIN core.location_types ct ON c.location_type_id = ct.id
                JOIN descendants d ON c.parent_location_id = d.id
                WHERE d.depth < :max_depth
            )
            SELECT * FROM descendants
            ORDER BY depth, sort_order, name;
            """
        )
        params = {"location_id": location_id, "max_depth": max_depth}
        res = await self.session.execute(query, params)
        rows = res.mappings().all()
        return [dict(r) for r in rows]

    async def get_subtree_records(
        self, root_location_id: UUID
    ) -> list[dict[str, Any]]:
        """Fetch root location (depth 0) and all recursive descendants in deterministic order."""
        query = text(
            """
            WITH RECURSIVE subtree AS (
                SELECT l.id, l.location_code, l.name, l.location_type_id,
                       l.parent_location_id, l.status, l.timezone, l.sort_order, l.version,
                       l.created_at, l.updated_at,
                       t.code AS type_code, t.name AS type_name,
                       0 AS depth
                FROM core.locations l
                JOIN core.location_types t ON l.location_type_id = t.id
                WHERE l.id = :root_location_id
                UNION ALL
                SELECT c.id, c.location_code, c.name, c.location_type_id,
                       c.parent_location_id, c.status, c.timezone, c.sort_order, c.version,
                       c.created_at, c.updated_at,
                       ct.code AS type_code, ct.name AS type_name,
                       s.depth + 1
                FROM core.locations c
                JOIN core.location_types ct ON c.location_type_id = ct.id
                JOIN subtree s ON c.parent_location_id = s.id
            )
            SELECT * FROM subtree
            ORDER BY depth ASC, sort_order ASC, name ASC, id ASC;
            """
        )
        res = await self.session.execute(query, {"root_location_id": root_location_id})
        rows = res.mappings().all()
        return [dict(r) for r in rows]

    async def get_direct_children_by_parent(
        self, parent_id: UUID, for_share: bool = False
    ) -> list[Location]:
        """Fetch immediate children of a parent, optionally acquiring FOR SHARE locks."""
        stmt = (
            select(Location)
            .where(Location.parent_location_id == parent_id)
            .order_by(Location.sort_order, Location.name)
        )
        if for_share:
            stmt = stmt.with_for_update(read=True)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_children_status_counts(self, location_id: UUID) -> dict[str, int]:
        """Fetch counts of direct children grouped by status."""
        stmt = (
            select(Location.status, func.count(Location.id))
            .where(Location.parent_location_id == location_id)
            .group_by(Location.status)
        )
        res = await self.session.execute(stmt)
        counts = {"ACTIVE": 0, "INACTIVE": 0, "ARCHIVED": 0}
        for status_val, cnt in res.fetchall():
            counts[status_val] = cnt
        return counts

    async def get_recursive_descendants_count(self, location_id: UUID) -> int:
        """Return total count of recursive descendants of a location."""
        query = text(
            """
            WITH RECURSIVE descendants AS (
                SELECT id FROM core.locations WHERE parent_location_id = :location_id
                UNION ALL
                SELECT c.id FROM core.locations c
                JOIN descendants d ON c.parent_location_id = d.id
            )
            SELECT count(*) FROM descendants;
            """
        )
        res = await self.session.execute(query, {"location_id": location_id})
        return res.scalar_one() or 0

    async def get_team_assignment_counts(self, location_id: UUID) -> tuple[int, int]:
        """Return (primary_count, supporting_count) for teams assigned to location."""
        stmt = text(
            """
            SELECT
                count(*) FILTER (WHERE responsibility_type = 'PRIMARY'),
                count(*) FILTER (WHERE responsibility_type = 'SUPPORTING')
            FROM core.location_team_assignments
            WHERE location_id = :location_id;
            """
        )
        res = await self.session.execute(stmt, {"location_id": location_id})
        row = res.fetchone()
        if not row:
            return 0, 0
        return (row[0] or 0), (row[1] or 0)

    async def get_attachment_count(self, location_id: UUID) -> int:
        """Return count of document attachments for a location without loading binary content."""
        stmt = select(func.count(LocationAttachment.id)).where(
            LocationAttachment.location_id == location_id
        )
        res = await self.session.execute(stmt)
        return res.scalar_one() or 0

    async def list_locations(
        self,
        parent_id: UUID | None = None,
        is_root: bool = False,
        status: str | None = None,
        type_code: str | None = None,
        search: str | None = None,
        page: int = 1,
        page_size: int = 50,
        user_id: UUID | None = None,
    ) -> tuple[list[Location], int]:
        """Paginated location search and filter query with optional user data-scope filtering."""
        stmt = select(Location).join(Location.location_type)
        count_stmt = select(func.count(Location.id)).join(Location.location_type)

        is_global = True
        if user_id is not None:
            is_global = await self.is_user_globally_scoped(user_id)

        if not is_global:
            # RESTRICTED user: apply SQL-level scope CTE filter
            assert user_id is not None
            if is_root:
                effective_roots = await self.get_user_effective_scope_root_ids(user_id)
                if not effective_roots:
                    return [], 0
                stmt = stmt.where(Location.id.in_(effective_roots))
                count_stmt = count_stmt.where(Location.id.in_(effective_roots))
            else:
                scope_cte = (
                    select(UserLocationScope.location_id.label("id"))
                    .where(UserLocationScope.user_id == user_id)
                    .cte(name="scoped_locs", recursive=True)
                )
                scope_cte = scope_cte.union(
                    select(Location.id.label("id")).join(
                        scope_cte, Location.parent_location_id == scope_cte.c.id
                    )
                )
                stmt = stmt.where(Location.id.in_(select(scope_cte.c.id)))
                count_stmt = count_stmt.where(Location.id.in_(select(scope_cte.c.id)))

                if parent_id is not None:
                    stmt = stmt.where(Location.parent_location_id == parent_id)
                    count_stmt = count_stmt.where(Location.parent_location_id == parent_id)
        else:
            # GLOBAL user or no user_id: standard hierarchy filters
            if is_root:
                stmt = stmt.where(Location.parent_location_id.is_(None))
                count_stmt = count_stmt.where(Location.parent_location_id.is_(None))
            elif parent_id is not None:
                stmt = stmt.where(Location.parent_location_id == parent_id)
                count_stmt = count_stmt.where(Location.parent_location_id == parent_id)

        if status:
            stmt = stmt.where(Location.status == status)
            count_stmt = count_stmt.where(Location.status == status)

        if type_code:
            norm_type = type_code.strip()
            stmt = stmt.where(func.lower(LocationType.code) == func.lower(norm_type))
            count_stmt = count_stmt.where(func.lower(LocationType.code) == func.lower(norm_type))

        if search and search.strip():
            term = f"%{search.strip().lower()}%"
            filter_cond = (
                func.lower(Location.name).like(term)
                | func.lower(Location.location_code).like(term)
            )
            stmt = stmt.where(filter_cond)
            count_stmt = count_stmt.where(filter_cond)

        total_res = await self.session.execute(count_stmt)
        total = total_res.scalar_one() or 0

        offset = (page - 1) * page_size
        stmt = stmt.order_by(Location.sort_order, Location.name).offset(offset).limit(page_size)
        res = await self.session.execute(stmt)
        items = list(res.scalars().all())

        return items, total

    # ── User Location Scope Queries ────────────────────────────────────────────

    async def is_user_globally_scoped(self, user_id: UUID) -> bool:
        """Check if user has universal (GLOBAL) location access (0 rows in user_location_scopes)."""
        stmt = text(
            "SELECT NOT EXISTS (SELECT 1 FROM core.user_location_scopes WHERE user_id = :user_id);"
        )
        res = await self.session.execute(stmt, {"user_id": user_id})
        return bool(res.scalar())

    async def get_user_assigned_scope_ids(self, user_id: UUID) -> list[UUID]:
        """Fetch all explicitly assigned location IDs for a user from core.user_location_scopes."""
        stmt = text(
            "SELECT location_id FROM core.user_location_scopes "
            "WHERE user_id = :user_id ORDER BY created_at;"
        )
        res = await self.session.execute(stmt, {"user_id": user_id})
        return [row[0] for row in res.fetchall()]

    async def get_user_effective_scope_root_ids(self, user_id: UUID) -> list[UUID]:
        """Fetch assigned scope IDs without assigned ancestors (pruned of redundant scopes)."""
        query = text(
            """
            SELECT s.location_id
            FROM core.user_location_scopes s
            WHERE s.user_id = :user_id
              AND NOT EXISTS (
                  WITH RECURSIVE ancestors AS (
                      SELECT parent_location_id FROM core.locations WHERE id = s.location_id
                      UNION ALL
                      SELECT p.parent_location_id FROM core.locations p
                      JOIN ancestors a ON p.id = a.parent_location_id
                      WHERE a.parent_location_id IS NOT NULL
                  )
                  SELECT 1 FROM ancestors a
                  JOIN core.user_location_scopes s2 ON a.parent_location_id = s2.location_id
                  WHERE s2.user_id = :user_id
              )
            ORDER BY s.created_at;
            """
        )
        res = await self.session.execute(query, {"user_id": user_id})
        return [row[0] for row in res.fetchall()]

    async def get_scoped_location_ids(self, user_id: UUID) -> set[UUID] | None:
        """Fetch all accessible location IDs for a user.

        Returns None if user is GLOBAL (all locations accessible).
        Returns a deduplicated set of UUIDs if user is RESTRICTED.
        """
        is_global = await self.is_user_globally_scoped(user_id)
        if is_global:
            return None

        query = text(
            """
            WITH RECURSIVE accessible_locations AS (
                SELECT s.location_id AS id
                FROM core.user_location_scopes s
                WHERE s.user_id = :user_id
                UNION
                SELECT c.id
                FROM core.locations c
                JOIN accessible_locations a ON c.parent_location_id = a.id
            )
            SELECT id FROM accessible_locations;
            """
        )
        res = await self.session.execute(query, {"user_id": user_id})
        return {row[0] for row in res.fetchall()}

    async def is_location_in_user_scope(self, user_id: UUID, location_id: UUID) -> bool:
        """Check if a specific location is within the user's data access scope.

        Returns True immediately if user is GLOBAL.
        Otherwise checks via recursive upward CTE whether location_id or any of its ancestors
        is in core.user_location_scopes for user_id.
        """
        is_global = await self.is_user_globally_scoped(user_id)
        if is_global:
            return True

        query = text(
            """
            WITH RECURSIVE ancestors AS (
                SELECT id, parent_location_id FROM core.locations WHERE id = :location_id
                UNION ALL
                SELECT p.id, p.parent_location_id FROM core.locations p
                JOIN ancestors a ON p.id = a.parent_location_id
            )
            SELECT EXISTS (
                SELECT 1 FROM ancestors a
                JOIN core.user_location_scopes s ON a.id = s.location_id
                WHERE s.user_id = :user_id
            );
            """
        )
        res = await self.session.execute(query, {"user_id": user_id, "location_id": location_id})
        return bool(res.scalar())

    async def get_visible_tree_roots(self, user_id: UUID) -> list[Location]:
        """Fetch the top-level tree roots visible to a user.

        For a GLOBAL user: returns installation root locations (parent_location_id IS NULL).
        For a RESTRICTED user: returns their effective scope root locations (pruned of redundant
        nested assignments).
        """
        is_global = await self.is_user_globally_scoped(user_id)
        if is_global:
            stmt = (
                select(Location)
                .where(Location.parent_location_id.is_(None))
                .order_by(Location.sort_order, Location.name)
            )
            res = await self.session.execute(stmt)
            return list(res.scalars().all())

        effective_root_ids = await self.get_user_effective_scope_root_ids(user_id)
        if not effective_root_ids:
            return []

        stmt = (
            select(Location)
            .where(Location.id.in_(effective_root_ids))
            .order_by(Location.sort_order, Location.name)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_bounded_ancestors_chain(
        self, location_id: UUID, user_id: UUID
    ) -> list[dict[str, Any]]:
        """Return ancestor chain bounded by the user's highest assigned scope boundary.

        For a GLOBAL user: returns full ancestor chain from installation root to location_id.
        For a RESTRICTED user:
          - If location_id is outside scope -> returns [].
          - Traverses upward stopping at the effective scope root boundary (excluding inaccessible
            ancestors).
        """
        is_global = await self.is_user_globally_scoped(user_id)
        if is_global:
            return await self.get_ancestors_chain(location_id)

        in_scope = await self.is_location_in_user_scope(user_id, location_id)
        if not in_scope:
            return []

        query = text(
            """
            WITH RECURSIVE
            effective_roots AS (
                SELECT s.location_id
                FROM core.user_location_scopes s
                WHERE s.user_id = :user_id
                  AND NOT EXISTS (
                      WITH RECURSIVE anc AS (
                          SELECT parent_location_id FROM core.locations WHERE id = s.location_id
                          UNION ALL
                          SELECT p.parent_location_id FROM core.locations p
                          JOIN anc ON p.id = anc.parent_location_id
                          WHERE anc.parent_location_id IS NOT NULL
                      )
                      SELECT 1 FROM anc
                      JOIN core.user_location_scopes s2 ON anc.parent_location_id = s2.location_id
                      WHERE s2.user_id = :user_id
                  )
            ),
            ancestors AS (
                SELECT l.id, l.location_code, l.name, l.location_type_id,
                       l.parent_location_id, l.status, l.timezone,
                       t.code AS type_code, t.name AS type_name, t.is_site_level,
                       1 AS depth
                FROM core.locations l
                JOIN core.location_types t ON l.location_type_id = t.id
                WHERE l.id = :location_id
                UNION ALL
                SELECT p.id, p.location_code, p.name, p.location_type_id,
                       p.parent_location_id, p.status, p.timezone,
                       pt.code AS type_code, pt.name AS type_name, pt.is_site_level,
                       a.depth + 1
                FROM core.locations p
                JOIN core.location_types pt ON p.location_type_id = pt.id
                JOIN ancestors a ON p.id = a.parent_location_id
                WHERE a.id NOT IN (SELECT location_id FROM effective_roots)
            )
            SELECT id, location_code, name, location_type_id, parent_location_id,
                   status, timezone, type_code, type_name, is_site_level, depth
            FROM ancestors
            ORDER BY depth DESC;
            """
        )
        res = await self.session.execute(
            query, {"user_id": user_id, "location_id": location_id}
        )
        rows = res.mappings().all()
        return [dict(r) for r in rows]

    # ── Team Assignments ───────────────────────────────────────────────────────

    async def get_team_assignments_for_location(
        self, location_id: UUID
    ) -> list[LocationTeamAssignment]:
        """Fetch all team assignments for a location."""
        stmt = (
            select(LocationTeamAssignment)
            .where(LocationTeamAssignment.location_id == location_id)
            .order_by(LocationTeamAssignment.responsibility_type, LocationTeamAssignment.team_id)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_team_assignment(
        self, location_id: UUID, team_id: UUID
    ) -> LocationTeamAssignment | None:
        """Fetch a specific team assignment for a location."""
        stmt = select(LocationTeamAssignment).where(
            LocationTeamAssignment.location_id == location_id,
            LocationTeamAssignment.team_id == team_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_primary_team_assignment(
        self, location_id: UUID
    ) -> LocationTeamAssignment | None:
        """Fetch the current PRIMARY team assignment for a location, if any."""
        stmt = select(LocationTeamAssignment).where(
            LocationTeamAssignment.location_id == location_id,
            LocationTeamAssignment.responsibility_type == "PRIMARY",
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_team_assignment(
        self, location_id: UUID, team_id: UUID, responsibility_type: str
    ) -> LocationTeamAssignment:
        """Create or update a team assignment."""
        assignment = await self.get_team_assignment(location_id, team_id)
        if assignment is not None:
            assignment.responsibility_type = responsibility_type
        else:
            assignment = LocationTeamAssignment(
                location_id=location_id,
                team_id=team_id,
                responsibility_type=responsibility_type,
            )
            self.session.add(assignment)
        await self.session.flush()
        return assignment

    async def remove_team_assignment(self, location_id: UUID, team_id: UUID) -> bool:
        """Remove a team assignment."""
        assignment = await self.get_team_assignment(location_id, team_id)
        if assignment is not None:
            await self.session.delete(assignment)
            await self.session.flush()
            return True
        return False

    # ── Attachments ────────────────────────────────────────────────────────────

    async def get_attachments_for_location(
        self, location_id: UUID
    ) -> list[LocationAttachment]:
        """Fetch all attachments for a location."""
        stmt = (
            select(LocationAttachment)
            .where(LocationAttachment.location_id == location_id)
            .order_by(LocationAttachment.sort_order, LocationAttachment.created_at)
        )
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def get_attachment(
        self, location_id: UUID, attachment_id: UUID
    ) -> LocationAttachment | None:
        """Fetch a specific location attachment."""
        stmt = select(LocationAttachment).where(
            LocationAttachment.id == attachment_id,
            LocationAttachment.location_id == location_id,
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def add_attachment(
        self,
        location_id: UUID,
        file_object_id: UUID,
        category: str = "DOCUMENT",
        caption: str | None = None,
        sort_order: int = 0,
    ) -> LocationAttachment:
        """Associate a FileObject with a Location."""
        attachment = LocationAttachment(
            location_id=location_id,
            file_object_id=file_object_id,
            category=category,
            caption=caption,
            sort_order=sort_order,
        )
        self.session.add(attachment)
        await self.session.flush()
        return attachment

    async def remove_attachment(
        self, location_id: UUID, attachment_id: UUID
    ) -> LocationAttachment | None:
        """Remove a location attachment link."""
        att = await self.get_attachment(location_id, attachment_id)
        if att is not None:
            await self.session.delete(att)
            await self.session.flush()
            return att
        return None

    async def is_file_referenced_elsewhere(
        self, file_object_id: UUID, excluding_attachment_id: UUID | None = None
    ) -> bool:
        """Check if file_object_id is attached to any other location record."""
        stmt = select(func.count(LocationAttachment.id)).where(
            LocationAttachment.file_object_id == file_object_id
        )
        if excluding_attachment_id:
            stmt = stmt.where(LocationAttachment.id != excluding_attachment_id)
        res = await self.session.execute(stmt)
        count = res.scalar_one() or 0
        return count > 0

    # ── Foreign Key Validation ─────────────────────────────────────────────────

    async def is_active_department(self, department_id: UUID) -> bool:
        """Verify that a department exists and is ACTIVE."""
        stmt = select(Department.status).where(Department.id == department_id)
        res = await self.session.execute(stmt)
        status = res.scalar_one_or_none()
        return status == "ACTIVE"

    async def is_active_team(self, team_id: UUID) -> bool:
        """Verify that a team exists and is ACTIVE."""
        stmt = select(Team.status).where(Team.id == team_id)
        res = await self.session.execute(stmt)
        status = res.scalar_one_or_none()
        return status == "ACTIVE"

    # ── Audit Logging ──────────────────────────────────────────────────────────

    async def record_audit_log(
        self,
        event_code: str,
        actor_user_id: UUID | None,
        target_type: str = "location",
        target_id: UUID | None = None,
        metadata: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Record an audit trail event."""
        log = AuditLog(
            event_code=event_code,
            actor_user_id=actor_user_id,
            target_type=target_type,
            target_id=target_id,
            metadata_=metadata or {},
        )
        self.session.add(log)
        return log
