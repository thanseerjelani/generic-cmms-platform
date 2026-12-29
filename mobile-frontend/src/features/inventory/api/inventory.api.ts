import { apiClient } from '../../../lib/api/client';
import type {
  CategoryListParams,
  MaterialCategoryListResponse,
  MaterialListParams,
  MaterialListResponse,
  PhotoAttachmentInput,
  StockRequest,
  StockRequestListParams,
  StockRequestListResponse,
  ToolIssue,
  ToolIssueListParams,
  ToolIssueListResponse,
} from '../types/inventory.types';

export const inventoryApi = {
  listCategories: async (
    params: CategoryListParams,
    signal?: AbortSignal
  ): Promise<MaterialCategoryListResponse> => {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (typeof params.is_active === 'boolean') {
      query.set('is_active', String(params.is_active));
    }
    if (typeof params.include_inactive === 'boolean') {
      query.set('include_inactive', String(params.include_inactive));
    }
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.page_size !== undefined) {
      query.set('page_size', String(params.page_size));
    }

    const qs = query.toString();
    const response = await apiClient.get<MaterialCategoryListResponse>(
      qs ? `/inventory/categories?${qs}` : '/inventory/categories',
      { signal }
    );
    return response.data;
  },

  listMaterials: async (
    params: MaterialListParams,
    signal?: AbortSignal
  ): Promise<MaterialListResponse> => {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.category_id) query.set('category_id', params.category_id);
    if (typeof params.is_active === 'boolean') {
      query.set('is_active', String(params.is_active));
    }
    query.set('page', String(params.page ?? 1));
    query.set('page_size', String(params.page_size ?? 10));

    const response = await apiClient.get<MaterialListResponse>(
      `/inventory/materials?${query.toString()}`,
      { signal }
    );
    return response.data;
  },

  listStockRequests: async (
    params: StockRequestListParams,
    signal?: AbortSignal
  ): Promise<StockRequestListResponse> => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.page_size !== undefined) {
      query.set('page_size', String(params.page_size));
    }

    const qs = query.toString();
    const response = await apiClient.get<StockRequestListResponse>(
      qs ? `/inventory/requests?${qs}` : '/inventory/requests',
      { signal }
    );
    return response.data;
  },

  createStockRequest: async (payload: {
    material_id: string;
    quantity: number;
    purpose_of_use?: string | null;
  }): Promise<StockRequest> => {
    const response = await apiClient.post<StockRequest>(
      '/inventory/requests',
      {
        material_id: payload.material_id,
        quantity: payload.quantity,
        purpose_of_use: payload.purpose_of_use ?? null,
      }
    );
    return response.data;
  },

  returnStockRequest: async (
    requestId: string,
    payload: { quantity: number; remarks?: string | null }
  ): Promise<StockRequest> => {
    const response = await apiClient.post<StockRequest>(
      `/inventory/requests/${requestId}/return`,
      {
        quantity: payload.quantity,
        remarks: payload.remarks ?? null,
      }
    );
    return response.data;
  },

  reportToolIssue: async (
    requestId: string,
    payload: {
      quantity: number;
      category: string;
      custom_category?: string | null;
      description?: string | null;
      files?: PhotoAttachmentInput[];
    }
  ): Promise<ToolIssue> => {
    const formData = new FormData();
    formData.append('quantity', String(payload.quantity));
    formData.append('category', payload.category);
    if (payload.custom_category?.trim()) {
      formData.append('custom_category', payload.custom_category.trim());
    }
    if (payload.description?.trim()) {
      formData.append('description', payload.description.trim());
    }
    if (payload.files && payload.files.length > 0) {
      payload.files.forEach((photo) => {
        formData.append('files', {
          uri: photo.uri,
          name: photo.fileName,
          type: photo.mimeType,
        } as unknown as Blob);
      });
    }

    const response = await apiClient.post<ToolIssue>(
      `/inventory/requests/${requestId}/issues`,
      formData,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        transformRequest: (data) => data,
      }
    );
    return response.data;
  },

  listToolIssues: async (
    params: ToolIssueListParams,
    signal?: AbortSignal
  ): Promise<ToolIssueListResponse> => {
    const query = new URLSearchParams();
    if (params.status) query.set('status', params.status);
    if (params.page !== undefined) query.set('page', String(params.page));
    if (params.page_size !== undefined) {
      query.set('page_size', String(params.page_size));
    }

    const qs = query.toString();
    const response = await apiClient.get<ToolIssueListResponse>(
      qs ? `/inventory/tool-issues?${qs}` : '/inventory/tool-issues',
      { signal }
    );
    return response.data;
  },
};
