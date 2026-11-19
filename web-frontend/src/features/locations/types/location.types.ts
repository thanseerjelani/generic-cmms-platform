/**
 * TypeScript domain contracts for Location Management (Milestone 9).
 * Derived strictly from backend Pydantic schemas and API contracts.
 */

export type LocationStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

export type TeamResponsibilityType = 'PRIMARY' | 'SUPPORTING';

// ── Location Types & Transitions ─────────────────────────────────────────────

export interface LocationType {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  is_root_type: boolean;
  is_site_level: boolean;
  is_active: boolean;
  sort_order: number;
  allowed_child_type_ids: string[];
}

export interface TransitionPair {
  parent_type_id: string;
  child_type_id: string;
}

export interface TransitionMatrixUpdateRequest {
  transitions: TransitionPair[];
}

export interface TransitionMatrixOut {
  transitions: TransitionPair[];
  types: LocationType[];
}

// ── Breadcrumbs & Hierarchy ──────────────────────────────────────────────────

export interface BreadcrumbItem {
  id: string;
  location_code: string;
  name: string;
  type_code: string;
}

// ── Team Responsibility ──────────────────────────────────────────────────────

export interface LocationTeamAssignment {
  team_id: string;
  team_code: string;
  team_name: string;
  responsibility_type: TeamResponsibilityType;
}

// ── Document Attachments ─────────────────────────────────────────────────────

export interface LocationAttachment {
  id: string;
  location_id: string;
  file_object_id: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  checksum_sha256: string;
  category: string;
  caption?: string | null;
  sort_order: number;
  created_at: string;
}

// ── Core Location Entities & DTOs ───────────────────────────────────────────

export interface LocationSummary {
  id: string;
  location_code: string;
  name: string;
  location_type_id: string;
  type_code: string;
  type_name: string;
  parent_location_id?: string | null;
  status: LocationStatus;
  timezone?: string | null;
  sort_order: number;
  version: number;
  has_children: boolean;
  created_at: string;
  updated_at: string;
}

export interface LocationDetail {
  id: string;
  location_code: string;
  name: string;
  location_type_id: string;
  type_code: string;
  type_name: string;
  parent_location_id?: string | null;
  status: LocationStatus;
  description?: string | null;
  address?: string | null;
  timezone?: string | null;
  department_id?: string | null;
  department_name?: string | null;
  barcode_value?: string | null;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
  created_by_user_id?: string | null;
  updated_by_user_id?: string | null;

  // Calculated hierarchy properties
  breadcrumbs: BreadcrumbItem[];
  resolved_site_id?: string | null;
  resolved_site_code?: string | null;
  resolved_site_name?: string | null;
  resolved_timezone?: string | null;

  // Associations
  teams: LocationTeamAssignment[];
  attachments: LocationAttachment[];
}

export interface LocationTreeNode {
  id: string;
  location_code: string;
  name: string;
  location_type_id: string;
  type_code: string;
  type_name: string;
  status: LocationStatus;
  sort_order: number;
  has_children: boolean;
  children: LocationTreeNode[];
}

// ── List & Query Contracts ───────────────────────────────────────────────────

export interface LocationListParams {
  parent_id?: string | null;
  is_root?: boolean;
  status?: LocationStatus | string;
  type_code?: string;
  search?: string;
  page?: number;
  page_size?: number;
}

export interface LocationListResponse {
  items: LocationSummary[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface LocationTreeParams {
  root_id?: string | null;
  max_depth?: number;
}

// ── Mutation Requests ───────────────────────────────────────────────────────

export interface LocationCreateRequest {
  name: string;
  location_type_id: string;
  parent_location_id?: string | null;
  location_code?: string | null;
  description?: string | null;
  address?: string | null;
  timezone?: string | null;
  department_id?: string | null;
  barcode_value?: string | null;
  sort_order?: number;
}

export interface LocationUpdateRequest {
  version: number;
  name?: string | null;
  description?: string | null;
  address?: string | null;
  timezone?: string | null;
  department_id?: string | null;
  barcode_value?: string | null;
  sort_order?: number | null;
  location_code?: string | null;
}

export interface LocationMoveRequest {
  version: number;
  new_parent_location_id?: string | null;
}

export interface LocationTeamAssignRequest {
  team_id: string;
  responsibility_type: TeamResponsibilityType;
}

// ── Lifecycle Operations Contracts (Phase 5E) ─────────────────────────────

export type LocationLifecycleAction = 'DEACTIVATE' | 'REACTIVATE' | 'ARCHIVE';

export interface LocationDeactivateRequest {
  version: number;
  reason?: string | null;
}

export interface LocationReactivateRequest {
  version: number;
}

export interface LocationArchiveRequest {
  version: number;
  reason?: string | null;
}

export interface LocationSummaryReportOut {
  id: string;
  location_code: string;
  name: string;
  location_type_id: string;
  type_code: string;
  type_name: string;
  status: LocationStatus;
  direct_children_count: number;
  active_children_count: number;
  inactive_children_count: number;
  archived_children_count: number;
  recursive_descendants_count: number;
  primary_teams_count: number;
  supporting_teams_count: number;
  attachments_count: number;
  resolved_site_id?: string | null;
  resolved_site_code?: string | null;
  resolved_site_name?: string | null;
  timezone: string;
  version: number;
  created_at: string;
  updated_at: string;
  archived_at?: string | null;
}

// ── Subtree Operations Contracts (Phase 5E foundation) ───────────────────────

export interface SubtreeBlocker {
  location_id: string;
  location_code: string;
  blocker_code: string;
  message: string;
  category: string;
  metadata: Record<string, unknown>;
}

export interface SubtreeNodePreview {
  id: string;
  location_code: string;
  name: string;
  location_type_code: string;
  parent_location_id?: string | null;
  depth: number;
  current_status: string;
  proposed_status: string;
  will_change: boolean;
  current_version: number;
  blockers: SubtreeBlocker[];
}

export interface SubtreeDryRunOut {
  root_location_id: string;
  root_location_code: string;
  root_location_name: string;
  operation_type: 'DEACTIVATE_SUBTREE' | 'ARCHIVE_SUBTREE' | string;
  current_root_status: string;
  current_root_version: number;
  snapshot_hash: string;
  generated_at: string;
  total_nodes_discovered: number;
  total_nodes_to_change: number;
  total_nodes_unchanged: number;
  total_blockers: number;
  can_execute: boolean;
  nodes: SubtreeNodePreview[];
  blockers: SubtreeBlocker[];
}

export interface SubtreeExecuteRequest {
  expected_root_version: number;
  snapshot_hash: string;
  confirm: boolean;
  reason?: string | null;
}

export interface SubtreeExecuteOut {
  operation_id: string;
  root_location_id: string;
  operation_type: string;
  total_nodes_discovered: number;
  locations_changed: number;
  locations_unchanged: number;
  final_root_status: string;
  executed_at: string;
  affected_location_ids: string[];
  audit_event_count: number;
}

// ── User Location Scope Contracts (Phase 5E) ───────────────────────────────

export type UserScopeMode = 'GLOBAL' | 'RESTRICTED';

export interface AssignedScopeRootOut {
  location_id: string;
  location_code: string;
  location_name: string;
  location_type: string;
  status: string;
}

export interface UserLocationScopesOut {
  user_id: string;
  scope_mode: UserScopeMode;
  scopes: AssignedScopeRootOut[];
  scope_count: number;
}

export interface UserLocationScopesReplaceRequest {
  scope_mode: UserScopeMode;
  location_ids: string[];
}

// ── Bulk Import Contracts (Phase 5F) ──────────────────────────────────────────

export interface ValidationIssue {
  row_number: number;
  location_code?: string | null;
  field_name?: string | null;
  error_code: string;
  message: string;
  severity?: 'ERROR' | 'WARNING';
}

export interface ImportDryRunResponse {
  original_filename: string;
  file_checksum: string;
  source_format: 'csv' | 'xlsx';
  total_rows: number;
  total_valid_rows: number;
  total_invalid_rows: number;
  total_warnings: number;
  can_commit: boolean;
  validation_token?: string | null;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  execution_order: string[];
}

export interface ImportCommitResponse {
  import_batch_id: string;
  total_rows: number;
  created_locations: number;
  root_locations: number;
  child_locations: number;
  source_format: 'csv' | 'xlsx';
  file_checksum: string;
  audit_correlation_id: string;
}
