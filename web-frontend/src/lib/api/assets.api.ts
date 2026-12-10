/**
 * Authoritative Asset Management API Service.
 * Uses centralized Axios client with Bearer token injection and AbortSignal support.
 */

import { apiClient } from '@/lib/axios/client';
import { isUuid } from '@/lib/utils';
import { extractContentDispositionFilename } from '@/features/assets/utils/asset-export-import.utils';
import type {
  AssetAttachment,
  AssetCategory,
  AssetCategoryListParams,
  AssetCreatePayload,
  AssetDetail,
  AssetExportRequest,
  AssetHierarchyResponse,
  AssetImportCommitRequest,
  AssetImportCommitResponse,
  AssetImportTemplateFormat,
  AssetImportValidationResponse,
  AssetListParams,
  AssetParentAssignPayload,
  AssetRelocatePayload,
  AssetStatusChangePayload,
  AssetStatusHistoryItem,
  AssetSummary,
  AssetSummaryParams,
  AssetUpdatePayload,
  AvailableFileItem,
  BinaryDownloadResult,
  CategoryCreatePayload,
  CategoryUpdatePayload,
  PaginatedAssetListResponse,
} from '@/features/assets/types/asset.types';

export const assetsApi = {
  /**
   * Search, filter, sort, and paginate assets.
   * GET /api/v1/assets
   */
  listAssets: async (
    params?: AssetListParams,
    signal?: AbortSignal
  ): Promise<PaginatedAssetListResponse> => {
    const res = await apiClient.get<PaginatedAssetListResponse>('/assets', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Compute database-aggregated Asset summary counts with full filter parity.
   * GET /api/v1/assets/summary
   */
  getSummary: async (params?: AssetSummaryParams, signal?: AbortSignal): Promise<AssetSummary> => {
    const res = await apiClient.get<AssetSummary>('/assets/summary', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Retrieve complete Asset details by UUID or asset_code.
   * GET /api/v1/assets/{asset_id}
   */
  getAsset: async (assetIdOrCode: string, signal?: AbortSignal): Promise<AssetDetail> => {
    let targetId = assetIdOrCode;
    if (!isUuid(assetIdOrCode)) {
      const decoded = decodeURIComponent(assetIdOrCode);
      const list = await assetsApi.listAssets(
        { search: decoded, include_archived: true, page_size: 50 },
        signal
      );
      const matched = list.items.find(
        (item) => item.asset_code.toLowerCase() === decoded.toLowerCase() || item.id === decoded
      );
      if (!matched) {
        throw new Error(`Asset "${decoded}" not found`);
      }
      targetId = matched.id;
    }
    const res = await apiClient.get<AssetDetail>(`/assets/${targetId}`, { signal });
    return res.data;
  },

  /**
   * Download a printable MaintOps-branded QR PNG for an asset.
   * GET /api/v1/assets/{asset_id}/qr.png
   */
  downloadAssetQrPng: async (assetId: string, signal?: AbortSignal): Promise<Blob> => {
    const res = await apiClient.get<Blob>(`/assets/${assetId}/qr.png`, {
      responseType: 'blob',
      signal,
    });
    return res.data;
  },

  /**
   * Download all active asset QR codes as a category-organized ZIP archive.
   * GET /api/v1/assets/qr/bulk.zip
   */
  downloadBulkAssetQrZip: async (signal?: AbortSignal): Promise<Blob> => {
    const res = await apiClient.get<Blob>('/assets/qr/bulk.zip', {
      responseType: 'blob',
      signal,
    });
    return res.data;
  },

  /**
   * Create a new Asset Master record (backend generates Asset Code).
   * POST /api/v1/assets
   */
  createAsset: async (payload: AssetCreatePayload): Promise<AssetDetail> => {
    const res = await apiClient.post<AssetDetail>('/assets', payload);
    return res.data;
  },

  /**
   * Partially update editable fields of an asset.
   * PATCH /api/v1/assets/{asset_id}
   */
  updateAsset: async (assetId: string, payload: AssetUpdatePayload): Promise<AssetDetail> => {
    const res = await apiClient.patch<AssetDetail>(`/assets/${assetId}`, payload);
    return res.data;
  },

  /**
   * Change an asset's operational status and record immutable history.
   * POST /api/v1/assets/{asset_id}/status
   */
  changeAssetStatus: async (
    assetId: string,
    payload: AssetStatusChangePayload
  ): Promise<AssetDetail> => {
    const res = await apiClient.post<AssetDetail>(`/assets/${assetId}/status`, payload);
    return res.data;
  },

  /**
   * Assign or update an asset's parent in the hierarchy.
   * POST /api/v1/assets/{asset_id}/parent
   */
  assignAssetParent: async (
    assetId: string,
    payload: AssetParentAssignPayload
  ): Promise<AssetDetail> => {
    const res = await apiClient.post<AssetDetail>(`/assets/${assetId}/parent`, payload);
    return res.data;
  },

  /**
   * Remove an asset's parent assignment, making it standalone.
   * DELETE /api/v1/assets/{asset_id}/parent
   */
  removeAssetParent: async (assetId: string): Promise<AssetDetail> => {
    const res = await apiClient.delete<AssetDetail>(`/assets/${assetId}/parent`);
    return res.data;
  },

  /**
   * Relocate an asset to another physical location or clear location.
   * POST /api/v1/assets/{asset_id}/relocate
   */
  relocateAsset: async (assetId: string, payload: AssetRelocatePayload): Promise<AssetDetail> => {
    const res = await apiClient.post<AssetDetail>(`/assets/${assetId}/relocate`, payload);
    return res.data;
  },

  /**
   * Retrieve parent ancestry and descendant subtree for an asset.
   * GET /api/v1/assets/{asset_id}/hierarchy
   */
  getAssetHierarchy: async (
    assetId: string,
    signal?: AbortSignal
  ): Promise<AssetHierarchyResponse> => {
    const res = await apiClient.get<AssetHierarchyResponse>(`/assets/${assetId}/hierarchy`, {
      signal,
    });
    return res.data;
  },

  /**
   * List customer-defined asset categories.
   * GET /api/v1/asset-categories
   */
  listCategories: async (
    params?: AssetCategoryListParams,
    signal?: AbortSignal
  ): Promise<AssetCategory[]> => {
    const res = await apiClient.get<AssetCategory[]>('/asset-categories', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Create a new asset category.
   * POST /api/v1/asset-categories
   */
  createCategory: async (payload: CategoryCreatePayload): Promise<AssetCategory> => {
    const res = await apiClient.post<AssetCategory>('/asset-categories', payload);
    return res.data;
  },

  /**
   * Update an existing asset category.
   * PATCH /api/v1/asset-categories/{category_id}
   */
  updateCategory: async (
    categoryId: string,
    payload: CategoryUpdatePayload
  ): Promise<AssetCategory> => {
    const res = await apiClient.patch<AssetCategory>(`/asset-categories/${categoryId}`, payload);
    return res.data;
  },

  /**
   * Archive an asset category without hard-deleting asset references.
   * POST /api/v1/asset-categories/{category_id}/archive
   */
  archiveCategory: async (categoryId: string): Promise<AssetCategory> => {
    const res = await apiClient.post<AssetCategory>(`/asset-categories/${categoryId}/archive`);
    return res.data;
  },

  /**
   * Archive an asset (soft-archive protecting active child dependencies).
   * POST /api/v1/assets/{asset_id}/archive
   */
  archiveAsset: async (assetId: string): Promise<AssetDetail> => {
    const res = await apiClient.post<AssetDetail>(`/assets/${assetId}/archive`);
    return res.data;
  },

  /**
   * Retrieve immutable status change event log ordered newest first.
   * GET /api/v1/assets/{asset_id}/status-history
   */
  getStatusHistory: async (
    assetId: string,
    params?: { page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<{ items: AssetStatusHistoryItem[]; total: number; page: number; page_size: number }> => {
    const res = await apiClient.get<{
      items: AssetStatusHistoryItem[];
      total: number;
      page: number;
      page_size: number;
    }>(`/assets/${assetId}/status-history`, {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * List all attached documents for an asset.
   * GET /api/v1/assets/{asset_id}/documents
   */
  getAssetDocuments: async (assetId: string, signal?: AbortSignal): Promise<AssetAttachment[]> => {
    const res = await apiClient.get<AssetAttachment[]>(`/assets/${assetId}/documents`, { signal });
    return res.data;
  },

  /**
   * List available organization files for attachment.
   * GET /api/v1/assets/documents/available
   */
  getAvailableDocuments: async (
    params?: { search?: string; limit?: number },
    signal?: AbortSignal
  ): Promise<AvailableFileItem[]> => {
    const res = await apiClient.get<AvailableFileItem[]>('/assets/documents/available', {
      params,
      signal,
    });
    return res.data;
  },

  /**
   * Upload a document and attach to asset.
   * POST /api/v1/assets/{asset_id}/documents
   */
  uploadAssetDocument: async (
    assetId: string,
    file: File,
    category = 'OTHER',
    caption?: string
  ): Promise<AssetAttachment> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('category', category);
    if (caption) formData.append('caption', caption);

    const res = await apiClient.post<AssetAttachment>(`/assets/${assetId}/documents`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return res.data;
  },

  /**
   * Attach an existing organization file to asset.
   * POST /api/v1/assets/{asset_id}/documents/attach-existing
   */
  attachExistingDocument: async (
    assetId: string,
    payload: { file_object_id: string; category?: string; caption?: string }
  ): Promise<AssetAttachment> => {
    const res = await apiClient.post<AssetAttachment>(
      `/assets/${assetId}/documents/attach-existing`,
      payload
    );
    return res.data;
  },

  /**
   * Detach document from asset (purging if unreferenced).
   * DELETE /api/v1/assets/{asset_id}/documents/{attachment_id}
   */
  detachAssetDocument: async (assetId: string, attachmentId: string): Promise<void> => {
    await apiClient.delete(`/assets/${assetId}/documents/${attachmentId}`);
  },

  /**
   * Download / preview URL for an attachment content.
   */
  getAssetDocumentContentUrl: (assetId: string, attachmentId: string): string => {
    return `/api/v1/assets/${assetId}/documents/${attachmentId}/content`;
  },

  /**
   * Fetch attachment content as an authenticated Blob for in-app preview or download.
   */
  getAssetDocumentContentBlob: async (
    assetId: string,
    attachmentId: string,
    signal?: AbortSignal
  ): Promise<Blob> => {
    const res = await apiClient.get<Blob>(
      `/assets/${assetId}/documents/${attachmentId}/content`,
      {
        responseType: 'blob',
        signal,
      }
    );
    return res.data;
  },

  // ── Export & Bulk Upload (AM-4D) ─────────────────────────────────────────

  /**
   * Download a blank or sample bulk asset import template in CSV or XLSX format.
   * GET /api/v1/assets/export/template
   */
  downloadImportTemplate: async (
    format: AssetImportTemplateFormat = 'csv',
    sample = false,
    signal?: AbortSignal
  ): Promise<BinaryDownloadResult> => {
    const res = await apiClient.get<Blob>('/assets/export/template', {
      params: { format, sample },
      responseType: 'blob',
      signal,
    });
    const headers = res?.headers ?? {};
    const disposition = (headers['content-disposition'] as string | undefined) ?? '';
    const fallback = sample
      ? `maintops_asset_import_sample.${format}`
      : `maintops_asset_import_template.${format}`;
    const filename = extractContentDispositionFilename(disposition, fallback);
    return { blob: res.data, filename };
  },

  /**
   * Export assets in CSV or XLSX format matching selection, active filters, or current page.
   * POST /api/v1/assets/export
   */
  exportAssets: async (
    payload: AssetExportRequest,
    signal?: AbortSignal
  ): Promise<BinaryDownloadResult> => {
    const res = await apiClient.post<Blob>('/assets/export', payload, {
      responseType: 'blob',
      timeout: 60_000,
      signal,
    });
    const headers = res?.headers ?? {};
    const disposition = (headers['content-disposition'] as string | undefined) ?? '';
    const fallback = `maintops_assets_export.${payload.format}`;
    const filename = extractContentDispositionFilename(disposition, fallback);
    return { blob: res.data, filename };
  },

  /**
   * Dry-run validate a CSV or XLSX bulk asset import file.
   * POST /api/v1/assets/import/validate
   */
  validateAssetImport: async (
    file: File,
    signal?: AbortSignal
  ): Promise<AssetImportValidationResponse> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<AssetImportValidationResponse>(
      '/assets/import/validate',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        timeout: 60_000,
        signal,
      }
    );
    return res.data;
  },

  /**
   * Atomically commit a validated bulk asset import batch using the signed validation token.
   * POST /api/v1/assets/import/commit
   */
  commitAssetImport: async (
    payload: AssetImportCommitRequest
  ): Promise<AssetImportCommitResponse> => {
    const res = await apiClient.post<AssetImportCommitResponse>('/assets/import/commit', payload, {
      timeout: 60_000,
    });
    return res.data;
  },
};
