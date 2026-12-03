/** API client for Document Management. */

import apiClient from '@/lib/axios/client';
import type {
  DocumentBulkUploadRequest,
  DocumentCreateRequest,
  DocumentItem,
  DocumentListParams,
  DocumentListResponse,
  DocumentSummary,
  DocumentUpdateRequest,
} from '@/features/documents/types/document.types';

export type Document = DocumentItem;
export type {
  DocumentBulkUploadRequest,
  DocumentCreateRequest,
  DocumentItem,
  DocumentListParams,
  DocumentListResponse,
  DocumentSummary,
  DocumentUpdateRequest,
};

export const documentsApi = {
  /**
   * Upload a single new document.
   * POST /api/v1/documents
   */
  uploadDocument: async (
    file: File,
    metadata: DocumentCreateRequest
  ): Promise<DocumentItem> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', metadata.title);
    if (metadata.description) formData.append('description', metadata.description);
    formData.append('category', metadata.category || 'GENERAL');
    if (metadata.tags && metadata.tags.length > 0) {
      formData.append('tags', metadata.tags.join(','));
    }
    if (metadata.related_asset_ids && metadata.related_asset_ids.length > 0) {
      formData.append('related_asset_ids', metadata.related_asset_ids.join(','));
    }
    if (metadata.assigned_user_id) {
      formData.append('assigned_user_id', metadata.assigned_user_id);
    }
    if (metadata.vendor_id) {
      formData.append('vendor_id', metadata.vendor_id);
    }

    const response = await apiClient.post<DocumentItem>('/documents', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  /**
   * Upload multiple documents in a single request.
   * POST /api/v1/documents/bulk
   */
  uploadDocumentsBulk: async (
    payload: DocumentBulkUploadRequest
  ): Promise<DocumentItem[]> => {
    const formData = new FormData();
    payload.files.forEach((file) => {
      formData.append('files', file);
    });
    formData.append('titles', JSON.stringify(payload.titles));
    if (payload.description) formData.append('description', payload.description);
    formData.append('category', payload.category || 'GENERAL');
    if (payload.tags && payload.tags.length > 0) {
      formData.append('tags', payload.tags.join(','));
    }
    if (payload.related_asset_ids && payload.related_asset_ids.length > 0) {
      formData.append('related_asset_ids', payload.related_asset_ids.join(','));
    }
    if (payload.assigned_user_id) {
      formData.append('assigned_user_id', payload.assigned_user_id);
    }
    if (payload.vendor_id) {
      formData.append('vendor_id', payload.vendor_id);
    }

    const response = await apiClient.post<DocumentItem[]>('/documents/bulk', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      timeout: 120_000,
    });
    return response.data;
  },

  /**
   * Get aggregated document KPI summary counts.
   * GET /api/v1/documents/summary
   */
  getSummary: async (signal?: AbortSignal): Promise<DocumentSummary> => {
    const response = await apiClient.get<DocumentSummary>('/documents/summary', { signal });
    return response.data;
  },

  /**
   * List documents with search, filters, and pagination.
   * GET /api/v1/documents
   */
  listDocuments: async (
    params?: DocumentListParams,
    signal?: AbortSignal
  ): Promise<DocumentListResponse> => {
    const response = await apiClient.get<DocumentListResponse>('/documents', {
      params,
      signal,
    });
    return response.data;
  },

  /**
   * Get document details.
   * GET /api/v1/documents/{document_id}
   */
  getDocument: async (documentId: string, signal?: AbortSignal): Promise<DocumentItem> => {
    const response = await apiClient.get<DocumentItem>(`/documents/${documentId}`, { signal });
    return response.data;
  },

  /**
   * Download document file.
   * GET /api/v1/documents/{document_id}/download
   */
  downloadDocument: async (documentId: string, signal?: AbortSignal): Promise<Blob> => {
    const response = await apiClient.get<Blob>(`/documents/${documentId}/download`, {
      responseType: 'blob',
      signal,
    });
    return response.data;
  },

  /**
   * Update document metadata and relations.
   * PATCH /api/v1/documents/{document_id}
   */
  updateDocument: async (
    documentId: string,
    metadata: DocumentUpdateRequest
  ): Promise<DocumentItem> => {
    const response = await apiClient.patch<DocumentItem>(
      `/documents/${documentId}`,
      metadata
    );
    return response.data;
  },

  /**
   * Delete a document.
   * DELETE /api/v1/documents/{document_id}
   */
  deleteDocument: async (documentId: string): Promise<void> => {
    await apiClient.delete(`/documents/${documentId}`);
  },
};
