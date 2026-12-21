/**
 * Authoritative Parts Inventory API Service (Stages I-1 to I-6).
 * Uses centralized Axios client with Bearer token injection and AbortSignal support.
 */

import { apiClient } from '@/lib/axios/client';
import { isUuid } from '@/lib/utils';
import type {
  AvailableInventoryFile,
  BulkMaterialCommitResponse,
  BulkMaterialValidationResponse,
  CategoryListParams,
  CompatibleAssetLinkInput,
  InventorySummary,
  InventoryTransactionListResponse,
  MaterialCategory,
  MaterialCategoryListResponse,
  MaterialCompatibleAsset,
  MaterialCompatibleAssetListResponse,
  MaterialCreatePayload,
  MaterialDetail,
  MaterialDocument,
  MaterialDocumentListResponse,
  MaterialHistoryListResponse,
  MaterialListParams,
  MaterialListResponse,
  MaterialStock,
  MaterialUpdatePayload,
  StockAdjustmentPayload,
  StockIssuePayload,
  StockOperationResponse,
  StockReceiptPayload,
  StockRequest,
  StockRequestListParams,
  StockRequestListResponse,
  StockReturnPayload,
  ToolIssue,
  ToolIssueListParams,
  ToolIssueListResponse,
  UnitOfMeasureListResponse,
} from '@/features/inventory/types/inventory.types';

export const inventoryApi = {
  // ── Summary ────────────────────────────────────────────────────────────────
  async getSummary(signal?: AbortSignal): Promise<InventorySummary> {
    const res = await apiClient.get<InventorySummary>('/inventory/summary', { signal });
    return res.data;
  },

  // ── Reference Data: Categories & UOMs ──────────────────────────────────────
  async listCategories(
    params: CategoryListParams = {},
    signal?: AbortSignal
  ): Promise<MaterialCategoryListResponse> {
    const res = await apiClient.get<MaterialCategoryListResponse>('/inventory/categories', {
      params,
      signal,
    });
    return res.data;
  },

  async createCategory(payload: {
    name: string;
    description?: string | null;
    is_active?: boolean;
  }): Promise<MaterialCategory> {
    const res = await apiClient.post<MaterialCategory>('/inventory/categories', payload);
    return res.data;
  },

  async updateCategory(
    categoryId: string,
    payload: { name?: string; description?: string | null }
  ): Promise<MaterialCategory> {
    const res = await apiClient.patch<MaterialCategory>(
      `/inventory/categories/${categoryId}`,
      payload
    );
    return res.data;
  },

  async activateCategory(categoryId: string): Promise<MaterialCategory> {
    const res = await apiClient.post<MaterialCategory>(
      `/inventory/categories/${categoryId}/activate`
    );
    return res.data;
  },

  async deactivateCategory(categoryId: string): Promise<MaterialCategory> {
    const res = await apiClient.post<MaterialCategory>(
      `/inventory/categories/${categoryId}/deactivate`
    );
    return res.data;
  },

  async deleteCategory(categoryId: string): Promise<void> {
    await apiClient.delete(`/inventory/categories/${categoryId}`);
  },

  async listUoms(
    params: { search?: string; include_inactive?: boolean } = {},
    signal?: AbortSignal
  ): Promise<UnitOfMeasureListResponse> {
    const res = await apiClient.get<UnitOfMeasureListResponse>('/inventory/uoms', {
      params,
      signal,
    });
    return res.data;
  },

  // ── Material Master ────────────────────────────────────────────────────────
  async listMaterials(
    params: MaterialListParams = {},
    signal?: AbortSignal
  ): Promise<MaterialListResponse> {
    const res = await apiClient.get<MaterialListResponse>('/inventory/materials', {
      params,
      signal,
    });
    return res.data;
  },

  async getMaterial(materialIdOrCode: string, signal?: AbortSignal): Promise<MaterialDetail> {
    let targetId = materialIdOrCode;
    if (!isUuid(materialIdOrCode)) {
      const decoded = decodeURIComponent(materialIdOrCode);
      const list = await inventoryApi.listMaterials(
        { search: decoded, page_size: 50 },
        signal
      );
      const matched = list.items.find(
        (item) =>
          item.material_code.toLowerCase() === decoded.toLowerCase() ||
          item.id === decoded
      );
      if (!matched) {
        throw new Error(`Material "${decoded}" not found`);
      }
      targetId = matched.id;
    }
    const res = await apiClient.get<MaterialDetail>(`/inventory/materials/${targetId}`, {
      signal,
    });
    return res.data;
  },

  async createMaterial(payload: MaterialCreatePayload): Promise<MaterialDetail> {
    const res = await apiClient.post<MaterialDetail>('/inventory/materials', payload);
    return res.data;
  },

  async updateMaterial(
    materialId: string,
    payload: MaterialUpdatePayload
  ): Promise<MaterialDetail> {
    const res = await apiClient.patch<MaterialDetail>(
      `/inventory/materials/${materialId}`,
      payload
    );
    return res.data;
  },

  async activateMaterial(materialId: string): Promise<MaterialDetail> {
    const res = await apiClient.post<MaterialDetail>(
      `/inventory/materials/${materialId}/activate`
    );
    return res.data;
  },

  async deactivateMaterial(materialId: string): Promise<MaterialDetail> {
    const res = await apiClient.post<MaterialDetail>(
      `/inventory/materials/${materialId}/deactivate`
    );
    return res.data;
  },

  async deleteMaterial(materialId: string): Promise<void> {
    await apiClient.delete(`/inventory/materials/${materialId}`);
  },

  async getMaterialStock(materialId: string, signal?: AbortSignal): Promise<MaterialStock> {
    const res = await apiClient.get<MaterialStock>(`/inventory/materials/${materialId}/stock`, {
      signal,
    });
    return res.data;
  },

  async listMaterialTransactions(
    materialId: string,
    params: { page?: number; page_size?: number } = {},
    signal?: AbortSignal
  ): Promise<InventoryTransactionListResponse> {
    const res = await apiClient.get<InventoryTransactionListResponse>(
      `/inventory/materials/${materialId}/transactions`,
      { params, signal }
    );
    return res.data;
  },

  async listMaterialHistory(
    materialId: string,
    params: { page?: number; page_size?: number } = {},
    signal?: AbortSignal
  ): Promise<MaterialHistoryListResponse> {
    const res = await apiClient.get<MaterialHistoryListResponse>(
      `/inventory/materials/${materialId}/history`,
      { params, signal }
    );
    return res.data;
  },

  // ── Global Stock Operations ────────────────────────────────────────────────
  async receiveStock(payload: StockReceiptPayload): Promise<StockOperationResponse> {
    const res = await apiClient.post<StockOperationResponse>('/inventory/receipts', payload);
    return res.data;
  },

  async issueStock(payload: StockIssuePayload): Promise<StockOperationResponse> {
    const res = await apiClient.post<StockOperationResponse>('/inventory/issues', payload);
    return res.data;
  },

  async returnStock(payload: StockReturnPayload): Promise<StockOperationResponse> {
    const res = await apiClient.post<StockOperationResponse>('/inventory/returns', payload);
    return res.data;
  },

  async adjustStock(payload: StockAdjustmentPayload): Promise<StockOperationResponse> {
    const res = await apiClient.post<StockOperationResponse>('/inventory/adjustments', payload);
    return res.data;
  },

  // ── Compatible Assets ──────────────────────────────────────────────────────
  async listCompatibleAssets(
    materialId: string,
    signal?: AbortSignal
  ): Promise<MaterialCompatibleAssetListResponse> {
    const res = await apiClient.get<MaterialCompatibleAssetListResponse>(
      `/inventory/materials/${materialId}/compatible-assets`,
      { signal }
    );
    return res.data;
  },

  async addCompatibleAsset(
    materialId: string,
    payload: CompatibleAssetLinkInput
  ): Promise<MaterialCompatibleAsset> {
    const res = await apiClient.post<MaterialCompatibleAsset>(
      `/inventory/materials/${materialId}/compatible-assets`,
      payload
    );
    return res.data;
  },

  async replaceCompatibleAssets(
    materialId: string,
    items: CompatibleAssetLinkInput[]
  ): Promise<MaterialCompatibleAssetListResponse> {
    const res = await apiClient.put<MaterialCompatibleAssetListResponse>(
      `/inventory/materials/${materialId}/compatible-assets`,
      { items }
    );
    return res.data;
  },

  async removeCompatibleAsset(materialId: string, assetId: string): Promise<void> {
    await apiClient.delete(`/inventory/materials/${materialId}/compatible-assets/${assetId}`);
  },

  // ── Material Documents ─────────────────────────────────────────────────────
  async listDocuments(
    materialId: string,
    signal?: AbortSignal
  ): Promise<MaterialDocumentListResponse> {
    const res = await apiClient.get<MaterialDocumentListResponse>(
      `/inventory/materials/${materialId}/documents`,
      { signal }
    );
    return res.data;
  },

  async listAvailableFiles(
    search?: string,
    signal?: AbortSignal
  ): Promise<AvailableInventoryFile[]> {
    const res = await apiClient.get<AvailableInventoryFile[]>('/inventory/documents/available', {
      params: search ? { search } : undefined,
      signal,
    });
    return res.data;
  },

  async uploadDocument(
    materialId: string,
    file: File,
    documentType = 'DOCUMENT',
    caption?: string,
    sortOrder = 0
  ): Promise<MaterialDocument> {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('document_type', documentType);
    if (caption && caption.trim()) {
      formData.append('caption', caption.trim());
    }
    formData.append('sort_order', String(sortOrder));
    const res = await apiClient.post<MaterialDocument>(
      `/inventory/materials/${materialId}/documents`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  async attachExistingDocument(
    materialId: string,
    payload: {
      file_object_id: string;
      document_type?: string;
      caption?: string | null;
      sort_order?: number;
    }
  ): Promise<MaterialDocument> {
    const res = await apiClient.post<MaterialDocument>(
      `/inventory/materials/${materialId}/documents/attach-existing`,
      payload
    );
    return res.data;
  },

  async getDocumentContentBlob(
    materialId: string,
    documentId: string,
    download = false
  ): Promise<Blob> {
    const res = await apiClient.get<Blob>(
      `/inventory/materials/${materialId}/documents/${documentId}/content`,
      {
        params: download ? { download: true } : undefined,
        responseType: 'blob',
      }
    );
    return res.data;
  },

  async detachDocument(materialId: string, documentId: string): Promise<void> {
    await apiClient.delete(`/inventory/materials/${materialId}/documents/${documentId}`);
  },

  // ── Export & Bulk CSV Import ───────────────────────────────────────────────
  async exportMaterialsCsv(params: Omit<MaterialListParams, 'page' | 'page_size'> = {}): Promise<Blob> {
    const res = await apiClient.get<Blob>('/inventory/materials/export', {
      params,
      responseType: 'blob',
    });
    return res.data;
  },

  async downloadImportTemplate(includeSample = true): Promise<Blob> {
    const res = await apiClient.get<Blob>('/inventory/materials/import/template', {
      params: { include_sample: includeSample },
      responseType: 'blob',
    });
    return res.data;
  },

  async validateBulkImportCsv(file: File): Promise<BulkMaterialValidationResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<BulkMaterialValidationResponse>(
      '/inventory/materials/import/validate',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  async commitBulkImportCsv(file: File): Promise<BulkMaterialCommitResponse> {
    const formData = new FormData();
    formData.append('file', file);
    const res = await apiClient.post<BulkMaterialCommitResponse>(
      '/inventory/materials/import/commit',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  async listStockRequests(
    params: StockRequestListParams = {},
    signal?: AbortSignal
  ): Promise<StockRequestListResponse> {
    const res = await apiClient.get<StockRequestListResponse>('/inventory/requests', {
      params,
      signal,
    });
    return res.data;
  },

  async createStockRequest(payload: {
    material_id: string;
    quantity: number;
    purpose_of_use?: string | null;
  }): Promise<StockRequest> {
    const res = await apiClient.post<StockRequest>('/inventory/requests', payload);
    return res.data;
  },

  async approveStockRequest(requestId: string, reviewNote?: string): Promise<StockRequest> {
    const res = await apiClient.post<StockRequest>(`/inventory/requests/${requestId}/approve`, {
      review_note: reviewNote ?? null,
    });
    return res.data;
  },

  async rejectStockRequest(requestId: string, reviewNote: string): Promise<StockRequest> {
    const res = await apiClient.post<StockRequest>(`/inventory/requests/${requestId}/reject`, {
      review_note: reviewNote,
    });
    return res.data;
  },

  async returnStockRequest(
    requestId: string,
    payload: { quantity: number; remarks?: string | null }
  ): Promise<StockRequest> {
    const res = await apiClient.post<StockRequest>(`/inventory/requests/${requestId}/return`, {
      quantity: payload.quantity,
      remarks: payload.remarks ?? null,
    });
    return res.data;
  },

  async collectStockRequest(requestId: string): Promise<StockRequest> {
    const res = await apiClient.post<StockRequest>(`/inventory/requests/${requestId}/collect`);
    return res.data;
  },

  async reportToolIssue(
    requestId: string,
    payload: {
      quantity: number;
      category: string;
      customCategory?: string | null;
      description?: string | null;
      files?: File[];
    }
  ): Promise<ToolIssue> {
    const formData = new FormData();
    formData.append('quantity', String(payload.quantity));
    formData.append('category', payload.category);
    if (payload.customCategory?.trim()) {
      formData.append('custom_category', payload.customCategory.trim());
    }
    if (payload.description?.trim()) {
      formData.append('description', payload.description.trim());
    }
    for (const file of payload.files ?? []) {
      formData.append('files', file);
    }
    const res = await apiClient.post<ToolIssue>(
      `/inventory/requests/${requestId}/issues`,
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  async listToolIssues(
    params: ToolIssueListParams = {},
    signal?: AbortSignal
  ): Promise<ToolIssueListResponse> {
    const res = await apiClient.get<ToolIssueListResponse>('/inventory/tool-issues', {
      params,
      signal,
    });
    return res.data;
  },

  async acceptToolIssue(issueId: string, reviewNote?: string | null): Promise<ToolIssue> {
    const res = await apiClient.post<ToolIssue>(`/inventory/tool-issues/${issueId}/accept`, {
      review_note: reviewNote ?? null,
    });
    return res.data;
  },

  async rejectToolIssue(issueId: string, reviewNote: string): Promise<ToolIssue> {
    const res = await apiClient.post<ToolIssue>(`/inventory/tool-issues/${issueId}/reject`, {
      review_note: reviewNote,
    });
    return res.data;
  },
};
