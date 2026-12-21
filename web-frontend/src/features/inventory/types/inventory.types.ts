/**
 * Canonical TypeScript contracts for MaintOps Parts Inventory V1 (Stages I-1 to I-6).
 * Strictly excludes cost, SAP, ABC, site/location, vendor, reservation, and Work Order fields.
 */

export type InventoryType = 'INTERNAL' | 'EXTERNAL';

export type MaterialType =
  | 'SPARE_PART'
  | 'TOOL'
  | 'RAW_MATERIAL'
  | 'CONSUMABLE'
  | 'NON_CONSUMABLE'
  | 'CHEMICAL'
  | 'LUBRICANT'
  | 'OTHER';

export type StockStatus =
  | 'OUT_OF_STOCK'
  | 'BELOW_MINIMUM'
  | 'LOW_STOCK'
  | 'HEALTHY'
  | 'OVER_MAXIMUM';

export type TransactionType = 'RECEIPT' | 'ISSUE' | 'RETURN' | 'ADJUSTMENT';

export type AdjustmentDirection = 'INCREASE' | 'DECREASE';

export type InventoryViewMode = 'list' | 'category';

export type InventorySummaryCardId =
  | 'total_materials'
  | 'active_materials'
  | 'inactive_materials'
  | 'critical_materials'
  | 'hazardous_materials'
  | 'total_categories'
  | 'active_categories'
  | 'inactive_categories'
  | 'out_of_stock_materials'
  | 'low_stock_materials'
  | 'below_minimum_materials'
  | 'healthy_materials'
  | 'over_maximum_materials';

export interface InventorySummary {
  total_materials: number;
  active_materials: number;
  inactive_materials: number;
  critical_materials: number;
  hazardous_materials: number;
  total_categories: number;
  active_categories: number;
  inactive_categories: number;
  out_of_stock_materials: number;
  low_stock_materials: number;
  below_minimum_materials: number;
  over_maximum_materials: number;
  healthy_materials: number;
}

export interface MaterialCategory {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialCategoryListResponse {
  items: MaterialCategory[];
  total: number;
  page: number;
  page_size: number;
}

export interface MaterialCategorySummary {
  id: string;
  name: string;
  is_active: boolean;
}

export type UnitType = 'GENERAL' | 'WEIGHT';

export interface UnitOfMeasure {
  id: string;
  code: string;
  name: string;
  decimal_precision: number;
  unit_type: UnitType;
  is_active: boolean;
}

export interface UomSummary {
  id: string;
  code: string;
  name: string;
  decimal_precision: number;
}

export interface UnitOfMeasureListResponse {
  items: UnitOfMeasure[];
  total: number;
}

export interface StockBalance {
  id: string;
  material_id: string;
  on_hand_quantity: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StockPolicy {
  id: string;
  material_id: string;
  minimum_quantity: string | null;
  maximum_quantity: string | null;
  reorder_point: string | null;
  safety_stock: string | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialListItem {
  id: string;
  organization_id: string;
  material_code: string;
  material_name: string;
  inventory_type: InventoryType;
  material_type: MaterialType;
  category: MaterialCategorySummary;
  unit_of_measure: UomSummary;
  dimensions?: string | null;
  on_hand_quantity: string;
  minimum_quantity: string | null;
  maximum_quantity: string | null;
  reorder_point: string | null;
  safety_stock: string | null;
  stock_status: StockStatus;
  is_critical: boolean;
  is_repairable: boolean;
  is_hazardous: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type StockRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED';

export interface StockRequest {
  id: string;
  organization_id: string;
  material_id: string;
  material_code: string;
  material_name: string;
  dimensions?: string | null;
  material_type?: string | null;
  purpose_of_use?: string | null;
  requested_by_user_id: string;
  requested_by_name: string;
  quantity: string;
  returned_quantity: string;
  collected_quantity?: string;
  issue_quantity?: string;
  pending_return_quantity?: string;
  remaining_quantity: string;
  status: StockRequestStatus;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  return_note?: string | null;
  returned_by_user_id?: string | null;
  returned_by_name?: string | null;
  collected_by_user_id?: string | null;
  collected_by_name?: string | null;
  created_at: string;
  reviewed_at: string | null;
  returned_at?: string | null;
  collected_at?: string | null;
  available_quantity: string | null;
}

export interface StockRequestListResponse {
  items: StockRequest[];
  total: number;
  page: number;
  page_size: number;
}

export interface StockRequestListParams {
  status?: StockRequestStatus;
  page?: number;
  page_size?: number;
}

export type ToolIssueStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface ToolIssueAttachment {
  id: string;
  file_object_id: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
}

export interface ToolIssue {
  id: string;
  organization_id: string;
  stock_request_id: string;
  material_id: string;
  material_code: string;
  material_name: string;
  quantity: string;
  category: string;
  custom_category: string | null;
  category_label: string;
  description: string | null;
  status: ToolIssueStatus;
  reported_by_user_id: string;
  reported_by_name: string;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
  attachments: ToolIssueAttachment[];
}

export interface ToolIssueListResponse {
  items: ToolIssue[];
  total: number;
  page: number;
  page_size: number;
}

export interface ToolIssueListParams {
  status?: ToolIssueStatus;
  page?: number;
  page_size?: number;
}

export interface MaterialListResponse {
  items: MaterialListItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface MaterialDetail {
  id: string;
  organization_id: string;
  material_code: string;
  material_name: string;
  description: string | null;
  inventory_type: InventoryType;
  material_type: MaterialType;
  category: MaterialCategorySummary;
  unit_of_measure: UomSummary;
  weight: string | null;
  weight_unit: UomSummary;
  dimensions: string | null;
  technical_specifications: string | null;
  is_critical: boolean;
  is_repairable: boolean;
  is_hazardous: boolean;
  is_active: boolean;
  on_hand_quantity: string;
  minimum_quantity: string | null;
  maximum_quantity: string | null;
  reorder_point: string | null;
  safety_stock: string | null;
  stock_status: StockStatus;
  stock_balance: StockBalance;
  stock_policy: StockPolicy | null;
  created_by_user_id: string | null;
  updated_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialStock {
  material_id: string;
  material_code: string;
  material_name: string;
  unit_of_measure: UomSummary;
  on_hand_quantity: string;
  minimum_quantity: string | null;
  maximum_quantity: string | null;
  reorder_point: string | null;
  safety_stock: string | null;
  stock_status: StockStatus;
  stock_balance: StockBalance;
  stock_policy: StockPolicy | null;
}

export interface InventoryTransaction {
  id: string;
  transaction_number: string;
  organization_id: string;
  material_id: string;
  transaction_type: TransactionType;
  adjustment_direction: AdjustmentDirection | null;
  quantity: string;
  quantity_delta: string;
  balance_after: string;
  unit_of_measure: UomSummary;
  reason_code: string;
  reason_text: string | null;
  reference_text: string | null;
  idempotency_key: string | null;
  created_by_user_id: string | null;
  created_at: string;
}

export interface InventoryTransactionListResponse {
  items: InventoryTransaction[];
  total: number;
  page: number;
  page_size: number;
}

export interface StockOperationResponse {
  transaction: InventoryTransaction;
  stock_balance: StockBalance;
  stock_status: StockStatus;
  idempotent_replay: boolean;
}

export interface MaterialCompatibleAsset {
  id: string;
  material_id: string;
  asset_id: string;
  asset_code: string;
  asset_name: string;
  asset_level: string;
  asset_status: string;
  is_archived: boolean;
  manufacturer: string | null;
  model: string | null;
  compatibility_note: string | null;
  created_by_user_id: string | null;
  created_at: string;
}

export interface MaterialCompatibleAssetListResponse {
  items: MaterialCompatibleAsset[];
  total: number;
}

export interface MaterialDocument {
  id: string;
  material_id: string;
  file_object_id: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  checksum_sha256: string;
  document_type: string;
  caption: string | null;
  sort_order: number;
  created_by_user_id: string | null;
  uploaded_by_user_id: string | null;
  uploaded_by_name: string | null;
  created_at: string;
}

export interface MaterialDocumentListResponse {
  items: MaterialDocument[];
  total: number;
}

export interface AvailableInventoryFile {
  id: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
  checksum_sha256: string;
  uploaded_by_name: string | null;
  created_at: string;
}

export interface MaterialHistoryEntry {
  id: string;
  event_code: string;
  actor_user_id: string | null;
  actor_name: string | null;
  target_type: string | null;
  target_id: string | null;
  occurred_at: string;
  metadata: Record<string, unknown>;
}

export interface MaterialHistoryListResponse {
  items: MaterialHistoryEntry[];
  total: number;
  page: number;
  page_size: number;
}

export interface BulkMaterialRowResult {
  row_number: number;
  material_name: string | null;
  category_name: string | null;
  unit_code: string | null;
  opening_stock_quantity: string | null;
  is_valid: boolean;
  errors: string[];
}

export interface BulkMaterialValidationResponse {
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  can_commit: boolean;
  file_errors: string[];
  rows: BulkMaterialRowResult[];
}

export interface BulkMaterialCreatedItem {
  id: string;
  material_code: string;
  material_name: string;
  opening_stock_quantity: string;
}

export interface BulkMaterialCommitResponse {
  imported_count: number;
  created_materials: BulkMaterialCreatedItem[];
}

// â”€â”€ Query Parameter & Request Payload Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface MaterialListParams {
  search?: string;
  category_id?: string;
  material_type?: MaterialType;
  inventory_type?: InventoryType;
  is_active?: boolean;
  is_critical?: boolean;
  is_hazardous?: boolean;
  stock_status?: StockStatus;
  page?: number;
  page_size?: number;
}

export interface CategoryListParams {
  search?: string;
  is_active?: boolean;
  include_inactive?: boolean;
  page?: number;
  page_size?: number;
}

export interface MaterialCreatePayload {
  material_code?: string | null;
  material_name: string;
  description?: string | null;
  inventory_type: InventoryType;
  category_id: string;
  material_type: MaterialType;
  unit_of_measure_id?: string | null;
  weight?: string | null;
  weight_unit_id?: string | null;
  dimensions?: string | null;
  technical_specifications?: string | null;
  is_critical: boolean;
  is_repairable: boolean;
  is_hazardous: boolean;
  is_active: boolean;
  opening_stock_quantity: string;
  minimum_quantity?: string | null;
  maximum_quantity?: string | null;
  reorder_point?: string | null;
  safety_stock?: string | null;
}

export interface MaterialUpdatePayload {
  material_name?: string;
  description?: string | null;
  inventory_type?: InventoryType;
  category_id?: string;
  material_type?: MaterialType;
  unit_of_measure_id?: string;
  weight?: string | null;
  weight_unit_id?: string;
  dimensions?: string | null;
  technical_specifications?: string | null;
  is_critical?: boolean;
  is_repairable?: boolean;
  is_hazardous?: boolean;
  minimum_quantity?: string | null;
  maximum_quantity?: string | null;
  reorder_point?: string | null;
  safety_stock?: string | null;
}

export interface StockReceiptPayload {
  material_id: string;
  quantity: string;
  reason?: string | null;
  reference_text?: string | null;
  idempotency_key?: string | null;
}

export interface StockIssuePayload {
  material_id: string;
  quantity: string;
  reason: string;
  reference_text?: string | null;
  idempotency_key?: string | null;
}

export interface StockReturnPayload {
  material_id: string;
  quantity: string;
  reason?: string | null;
  reference_text?: string | null;
  idempotency_key?: string | null;
}

export interface StockAdjustmentPayload {
  material_id: string;
  adjustment_direction: AdjustmentDirection;
  quantity: string;
  reason: string;
  reference_text?: string | null;
  idempotency_key?: string | null;
}

export interface CompatibleAssetLinkInput {
  asset_id: string;
  compatibility_note?: string | null;
}
