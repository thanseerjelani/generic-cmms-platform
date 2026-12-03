/**
 * TanStack Query mutation hooks for uploading, updating, and deleting Documents.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { documentKeys } from '@/features/documents/api/documents.keys';
import type {
  DocumentBulkUploadRequest,
  DocumentUpdateRequest,
} from '@/features/documents/types/document.types';
import { documentsApi } from '@/lib/api/documents.api';

export function useUploadDocumentsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: DocumentBulkUploadRequest) => {
      if (payload.files.length === 1) {
        const singleDoc = await documentsApi.uploadDocument(payload.files[0], {
          title: payload.titles[0],
          description: payload.description,
          category: payload.category,
          tags: payload.tags,
          related_asset_ids: payload.related_asset_ids,
          assigned_user_id: payload.assigned_user_id,
          vendor_id: payload.vendor_id,
        });
        return [singleDoc];
      }
      return documentsApi.uploadDocumentsBulk(payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: documentKeys.summaries() });
    },
  });
}

export function useUpdateDocumentMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      documentId,
      payload,
    }: {
      documentId: string;
      payload: DocumentUpdateRequest;
    }) => documentsApi.updateDocument(documentId, payload),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: documentKeys.summaries() });
      void queryClient.invalidateQueries({
        queryKey: documentKeys.detail(variables.documentId),
      });
    },
  });
}

export function useDeleteDocumentMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (documentId: string) => documentsApi.deleteDocument(documentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: documentKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: documentKeys.summaries() });
    },
  });
}
