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

export interface DocumentListParams {
  search?: string;
  category?: string;
  document_type?: string;
  assigned_user_id?: string;
  page?: number;
  page_size?: number;
}
