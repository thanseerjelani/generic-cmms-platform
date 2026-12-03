/** API client for Document Management. */

import apiClient from '@/lib/axios/client';

export interface Document {
  id: string;
  organization_id: string;
  file_object_id: string;
  title: string;
  description: string | null;
  category: string;
  tags: string[] | null;
  uploaded_by: string | null;
  created_at: string;
  updated_at: string;
  file_name: string;
  content_type: string;
  file_size_bytes: number;
}

export interface DocumentListResponse {
  items: Document[];
  total: number;
  page: number;
  page_size: number;
}

export interface DocumentCreateRequest {
  title: string;
  description?: string;
  category?: string;
  tags?: string[];
}

export interface DocumentUpdateRequest {
  title?: string;
  description?: string;
  category?: string;
  tags?: string[];
}

export const documentsApi = {
  /**
   * Upload a new document
   */
  uploadDocument: async (
    file: File,
    metadata: DocumentCreateRequest,
  ): Promise<Document> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('title', metadata.title);
    if (metadata.description) formData.append('description', metadata.description);
    formData.append('category', metadata.category || 'GENERAL');
    if (metadata.tags) formData.append('tags', metadata.tags.join(','));

    const response = await apiClient.post<Document>('/documents', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  /**
   * List documents
   */
  listDocuments: async (params?: {
    category?: string;
    page?: number;
    page_size?: number;
  }): Promise<DocumentListResponse> => {
    const response = await apiClient.get<DocumentListResponse>('/documents', { params });
    return response.data;
  },

  /**
   * Get document details
   */
  getDocument: async (documentId: string): Promise<Document> => {
    const response = await apiClient.get<Document>(`/documents/${documentId}`);
    return response.data;
  },

  /**
   * Download document file
   */
  downloadDocument: async (documentId: string): Promise<Blob> => {
    const response = await apiClient.get(`/documents/${documentId}/download`, {
      responseType: 'blob',
    });
    return response.data;
  },

  /**
   * Update document metadata
   */
  updateDocument: async (
    documentId: string,
    metadata: DocumentUpdateRequest,
  ): Promise<Document> => {
    const response = await apiClient.patch<Document>(
      `/documents/${documentId}`,
      metadata,
    );
    return response.data;
  },

  /**
   * Delete a document
   */
  deleteDocument: async (documentId: string): Promise<void> => {
    await apiClient.delete(`/documents/${documentId}`);
  },
};
