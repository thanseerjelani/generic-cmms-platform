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

export type StockRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED';
export type ToolIssueStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED';

export interface MaterialCategorySummary {
  id: string;
  name: string;
  is_active: boolean;
}

export interface UomSummary {
  id: string;
  code: string;
  name: string;
  decimal_precision: number;
}

export interface MaterialCategory {
  id: string;
  organization_id: string;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface MaterialCategoryListResponse {
  items: MaterialCategory[];
  total: number;
  page: number;
  page_size: number;
}

export interface CategoryListParams {
  page?: number;
  page_size?: number;
  search?: string;
  is_active?: boolean;
  include_inactive?: boolean;
}

export interface MaterialListItem {
  id: string;
  organization_id: string;
  material_code: string;
  material_name: string;
  inventory_type: InventoryType;
  material_type: MaterialType;
  category: MaterialCategorySummary | null;
  unit_of_measure: UomSummary | null;
  dimensions?: string | null;
  on_hand_quantity: string | number;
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

export interface MaterialListParams {
  page?: number;
  page_size?: number;
  search?: string;
  category_id?: string;
  is_active?: boolean;
}

export interface MaterialListResponse {
  items: MaterialListItem[];
  total: number;
  page: number;
  page_size: number;
}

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
  quantity: string | number;
  returned_quantity: string | number;
  collected_quantity?: string | number;
  issue_quantity?: string | number;
  pending_return_quantity?: string | number;
  remaining_quantity: string | number;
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
  available_quantity: string | number | null;
}

export interface StockRequestListParams {
  page?: number;
  page_size?: number;
  status?: StockRequestStatus;
}

export interface StockRequestListResponse {
  items: StockRequest[];
  total: number;
  page: number;
  page_size: number;
}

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
  quantity: string | number;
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

export interface ToolIssueListParams {
  page?: number;
  page_size?: number;
  status?: ToolIssueStatus;
}

export interface ToolIssueListResponse {
  items: ToolIssue[];
  total: number;
  page: number;
  page_size: number;
}

export interface PhotoAttachmentInput {
  uri: string;
  fileName: string;
  mimeType: string;
}
