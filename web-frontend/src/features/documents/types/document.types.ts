/**
 * Authoritative TypeScript contracts for the Document Management frontend module.
 */

export interface DocumentAssetRef {
  id: string;
  asset_code: string;
  name: string;
}

export interface DocumentItem {
  id: string;
  organization_id: string;
  file_object_id: string;
  title: string;
  description: string | null;
  category: string;
  document_type: string;
  tags: string[];
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  assigned_user_id: string | null;
  assigned_user_name: string | null;
  vendor_id: string | null;
  vendor_name?: string | null;
  related_assets: DocumentAssetRef[];
  created_at: string;
  updated_at: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
}

export interface DocumentListResponse {
  items: DocumentItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface DocumentSummary {
  total_documents: number;
  asset_specific_count: number;
  team_specific_count: number;
  vendor_specific_count: number;
  total_storage_bytes: number;
}

export type DocumentScope = 'asset' | 'team' | 'vendor';

export interface DocumentListParams {
  search?: string;
  category?: string;
  document_type?: string;
  asset_id?: string;
  assigned_user_id?: string;
  scope?: DocumentScope;
  page?: number;
  page_size?: number;
}

export interface DocumentCreateRequest {
  title: string;
  description?: string;
  category?: string;
  tags?: string[];
  related_asset_ids?: string[];
  assigned_user_id?: string | null;
  vendor_id?: string | null;
}

export interface DocumentBulkUploadRequest {
  files: File[];
  titles: string[];
  description?: string;
  category?: string;
  tags?: string[];
  related_asset_ids?: string[];
  assigned_user_id?: string | null;
  vendor_id?: string | null;
}

export interface DocumentUpdateRequest {
  title?: string;
  description?: string;
  category?: string;
  tags?: string[];
  related_asset_ids?: string[];
  assigned_user_id?: string | null;
  clear_assigned_user?: boolean;
  vendor_id?: string | null;
}

export type DocumentSummaryCardId =
  | 'total'
  | 'asset_specific'
  | 'team_specific'
  | 'vendor_specific';

export type DocumentViewMode = 'list' | 'grid';
