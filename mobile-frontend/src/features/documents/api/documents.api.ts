import { apiClient } from '../../../lib/api/client';
import type {
  DocumentListParams,
  DocumentListResponse,
} from '../types/document.types';

export const documentsApi = {
  listDocuments: async (
    params: DocumentListParams,
    signal?: AbortSignal
  ): Promise<DocumentListResponse> => {
    const query = new URLSearchParams();
    if (params.search?.trim()) query.set('search', params.search.trim());
    if (params.category?.trim()) query.set('category', params.category.trim());
    if (params.document_type?.trim()) {
      query.set('document_type', params.document_type.trim());
    }
    if (params.assigned_user_id) {
      query.set('assigned_user_id', params.assigned_user_id);
    }
    query.set('page', String(params.page ?? 1));
    query.set('page_size', String(params.page_size ?? 15));

    const response = await apiClient.get<DocumentListResponse>(
      `/documents?${query.toString()}`,
      { signal }
    );
    return response.data;
  },

  fetchDocumentBytes: async (
    documentId: string,
    signal?: AbortSignal
  ): Promise<ArrayBuffer> => {
    const response = await apiClient.get<ArrayBuffer>(
      `/documents/${documentId}/download`,
      {
        responseType: 'arraybuffer',
        signal,
      }
    );
    return response.data;
  },
};
