/**
 * TypeScript domain contracts for MaintOps Asset Management (AM-4A).
 * Mirrors backend Pydantic schemas under main-backend/app/modules/assets/schemas/.
 */

export type AssetLevel =
  'UNASSIGNED' | 'COMPONENT' | 'EQUIPMENT' | 'STATION' | 'LINE' | 'AREA' | 'PLANT';

export type AssetStatus = 'ACTIVE' | 'INACTIVE' | 'UNDER_MAINTENANCE' | 'DECOMMISSIONED';

export type CriticalityRating = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type AssetViewMode = 'list' | 'grid' | 'category' | 'level' | 'location';

export type AssetArchiveTab = 'current' | 'archived';

export type AssetSortField =
  | 'name'
  | 'asset_code'
  | 'status'
  | 'asset_level'
  | 'criticality_rating'
  | 'created_at'
  | 'updated_at';

export type SummaryCardId =
  | 'total'
  | 'active'
  | 'inactive'
  | 'under_maintenance'
  | 'decommissioned'
  | 'archived'
  | 'unassigned_category'
  | 'criticality';

export type AssetLocationSelection =
  { mode: 'all' } | { mode: 'location'; locationId: string } | { mode: 'unassigned' };

// ── Embedded Reference Summaries ─────────────────────────────────────────────

export interface AssetCategorySummary {
  id: string;
  name: string;
  is_system_defined?: boolean;
}

export interface AssetLocationSummary {
  id: string;
  location_code: string;
  name: string;
}

export interface AssetDepartmentSummary {
  id: string;
  name: string;
}

export interface AssetParentSummary {
  id: string;
  asset_code: string;
  name: string;
  asset_level: AssetLevel | string;
}

// ── Core Asset DTOs ──────────────────────────────────────────────────────────

export interface AssetListItem {
  id: string;
  organization_id: string;
  asset_code: string;
  name: string;
  category: AssetCategorySummary | null;
  asset_level: AssetLevel;
  status: AssetStatus;
  criticality_rating: CriticalityRating | null;
  location: AssetLocationSummary | null;
  department: AssetDepartmentSummary | null;
  parent: AssetParentSummary | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface PaginatedAssetListResponse {
  items: AssetListItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface AssetCriticalityDistribution {
  LOW: number;
  MEDIUM: number;
  HIGH: number;
  CRITICAL: number;
  UNASSIGNED: number;
  [key: string]: number;
}

export interface AssetSummary {
  total_assets: number;
  active_assets: number;
  inactive_assets: number;
  under_maintenance_assets: number;
  decommissioned_assets: number;
  archived_assets: number;
  unassigned_category_assets: number;
  criticality_distribution: AssetCriticalityDistribution;
}

export interface AssetCategory {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  is_system_defined: boolean;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

// ── Query Parameters ─────────────────────────────────────────────────────────

export interface AssetSummaryParams {
  search?: string;
  category_id?: string;
  is_category_unassigned?: boolean;
  asset_level?: AssetLevel;
  criticality_rating?: CriticalityRating;
  location_id?: string;
  include_descendant_locations?: boolean;
  is_location_unassigned?: boolean;
  department_id?: string;
  parent_asset_id?: string;
  manufacturer?: string;
}

export interface AssetListParams extends AssetSummaryParams {
  status?: AssetStatus;
  is_archived?: boolean;
  include_archived?: boolean;
  sort_by?: AssetSortField;
  sort_desc?: boolean;
  page?: number;
  page_size?: number;
}

export interface AssetCategoryListParams {
  search?: string;
  include_archived?: boolean;
}

// ── Detail, Hierarchy & Form Payloads (AM-4B) ────────────────────────────────

export interface AssetChildSummary {
  id: string;
  asset_code: string;
  name: string;
  asset_level: AssetLevel | string;
  status: AssetStatus | string;
}

export interface AssetDetail {
  id: string;
  organization_id: string;
  asset_code: string;
  name: string;
  description: string | null;
  category: AssetCategorySummary | null;
  asset_level: AssetLevel;
  status: AssetStatus;
  technical_specifications: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  year_of_manufacture: number | null;
  criticality_rating: CriticalityRating | null;
  installation_date: string | null;
  commissioning_date: string | null;
  last_maintenance_date: string | null;
  next_maintenance_date: string | null;
  maintenance_type: string | null;
  planned_production_time_hours: string | number | null;
  ideal_cycle_time_minutes: string | number | null;
  design_capacity: string | number | null;
  capacity_unit: string | null;
  parent: AssetParentSummary | null;
  location: AssetLocationSummary | null;
  department: AssetDepartmentSummary | null;
  children: AssetChildSummary[];
  is_archived: boolean;
  archived_at: string | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssetHierarchyNode {
  id: string;
  organization_id: string;
  asset_code: string;
  name: string;
  asset_level: AssetLevel | string;
  status: AssetStatus | string;
  parent_asset_id: string | null;
  location_id: string | null;
  depth: number;
}

export interface AssetHierarchyResponse {
  ancestry: AssetHierarchyNode[];
  descendants: AssetHierarchyNode[];
}

export interface AssetCreatePayload {
  name: string;
  description?: string | null;
  category_id?: string | null;
  asset_level?: AssetLevel;
  status?: AssetStatus;
  technical_specifications?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serial_number?: string | null;
  year_of_manufacture?: number | null;
  criticality_rating?: CriticalityRating | null;
  installation_date?: string | null;
  commissioning_date?: string | null;
  last_maintenance_date?: string | null;
  next_maintenance_date?: string | null;
  maintenance_type?: string | null;
  planned_production_time_hours?: string | number | null;
  ideal_cycle_time_minutes?: string | number | null;
  design_capacity?: string | number | null;
  capacity_unit?: string | null;
  parent_asset_id?: string | null;
  location_id?: string | null;
  department_id?: string | null;
}

export interface AssetUpdatePayload {
  name?: string;
  description?: string | null;
  category_id?: string | null;
  asset_level?: AssetLevel;
  technical_specifications?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serial_number?: string | null;
  year_of_manufacture?: number | null;
  criticality_rating?: CriticalityRating | null;
  installation_date?: string | null;
  commissioning_date?: string | null;
  last_maintenance_date?: string | null;
  next_maintenance_date?: string | null;
  maintenance_type?: string | null;
  planned_production_time_hours?: string | number | null;
  ideal_cycle_time_minutes?: string | number | null;
  design_capacity?: string | number | null;
  capacity_unit?: string | null;
  department_id?: string | null;
}

export interface AssetStatusChangePayload {
  new_status: AssetStatus;
  reason?: string | null;
}

export interface AssetParentAssignPayload {
  parent_asset_id: string;
}

export interface AssetRelocatePayload {
  location_id: string | null;
}

export interface CategoryCreatePayload {
  name: string;
  description?: string | null;
}

export interface CategoryUpdatePayload {
  name?: string;
  description?: string | null;
}

export interface AssetStatusHistoryItem {
  id: string;
  asset_id: string;
  organization_id: string;
  previous_status: AssetStatus | string;
  new_status: AssetStatus | string;
  reason: string | null;
  changed_by_user_id: string | null;
  changed_by_name: string | null;
  changed_at: string;
}

export interface AssetStatusHistoryResponse {
  items: AssetStatusHistoryItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AssetAttachment {
  id: string;
  asset_id: string;
  file_object_id: string;
  file_name: string;
  file_size_bytes: number;
  mime_type: string;
  category: string;
  caption: string | null;
  sort_order: number;
  created_at: string;
}

export interface AvailableFileItem {
  id: string;
  file_name: string;
  file_size_bytes: number;
  mime_type: string;
  created_at: string;
}

export interface StagedDeviceDocument {
  id: string;
  kind: 'device';
  file: File;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  category: string;
  caption?: string;
  status?: 'pending' | 'uploading' | 'success' | 'error';
  error?: string;
}

export interface StagedExistingDocument {
  id: string;
  kind: 'existing';
  fileObjectId: string;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  category: string;
  caption?: string;
  status?: 'pending' | 'uploading' | 'success' | 'error';
  error?: string;
}

export type StagedDocument = StagedDeviceDocument | StagedExistingDocument;

// ── Export & Bulk Import Contracts (AM-4D) ───────────────────────────────────

export type AssetExportFormat = 'csv' | 'xlsx' | 'pdf';

export type AssetImportTemplateFormat = 'csv' | 'xlsx';

export type AssetExportScope = 'selected' | 'all_matching' | 'current_page';

export interface AssetExportRequest {
  format: AssetExportFormat;
  scope: AssetExportScope;
  asset_ids?: string[] | null;

  // Filter parameters matching GET /api/v1/assets
  search?: string | null;
  status?: AssetStatus | null;
  category_id?: string | null;
  is_category_unassigned?: boolean;
  asset_level?: AssetLevel | null;
  criticality_rating?: CriticalityRating | null;
  location_id?: string | null;
  include_descendant_locations?: boolean;
  is_location_unassigned?: boolean;
  department_id?: string | null;
  parent_asset_id?: string | null;
  manufacturer?: string | null;
  is_archived?: boolean | null;
  include_archived?: boolean;
  sort_by?: AssetSortField;
  sort_desc?: boolean;
  page?: number;
  page_size?: number;
}

export interface BinaryDownloadResult {
  blob: Blob;
  filename: string;
}

export type AssetImportRowStatus = 'VALID' | 'WARNING' | 'ERROR';

export interface AssetImportIssue {
  field: string | null;
  message: string;
  code: string | null;
}

export interface AssetImportRowDiagnostic {
  row_number: number;
  status: AssetImportRowStatus;
  asset_name: string | null;
  data: Record<string, unknown>;
  errors: AssetImportIssue[];
  warnings: AssetImportIssue[];
}

export interface AssetImportValidationResponse {
  filename: string;
  file_checksum: string;
  source_format: string;
  total_rows: number;
  valid_rows: number;
  warning_rows: number;
  error_rows: number;
  can_commit: boolean;
  validation_token: string | null;
  expires_at: string | null;
  rows: AssetImportRowDiagnostic[];
}

export interface AssetImportCommitRequest {
  validation_token: string;
}

export interface AssetImportCommitResponse {
  imported_count: number;
  asset_codes: string[];
  audit_correlation_id: string;
  already_committed: boolean;
  message: string;
}



