/**
 * TanStack Query hooks for Asset Document management (AM-4C.1).
 * Supports listing, uploading from device, choosing existing organization docs, and detaching.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { assetKeys } from '@/features/assets/api/assets.keys';
import { assetsApi } from '@/features/assets/api/assets.api';
import { documentKeys } from '@/features/documents/api/documents.keys';
import type { AssetAttachment, AvailableFileItem } from '@/features/assets/types/asset.types';

export function useAssetDocumentsQuery(assetId?: string, enabled = true) {
  return useQuery<AssetAttachment[], Error>({
    queryKey: assetId ? assetKeys.documents(assetId) : ['assets', 'documents', 'disabled'],
    queryFn: ({ signal }) => {
      if (!assetId) return Promise.resolve([]);
      return assetsApi.getAssetDocuments(assetId, signal);
    },
    enabled: Boolean(assetId) && enabled,
    staleTime: 30 * 1_000,
  });
}

export function useAvailableDocumentsQuery(search?: string, enabled = true) {
  return useQuery<AvailableFileItem[], Error>({
    queryKey: assetKeys.availableDocuments(search),
    queryFn: ({ signal }) => assetsApi.getAvailableDocuments({ search }, signal),
    enabled,
    staleTime: 60 * 1_000,
  });
}

export function useUploadAssetDocumentMutation(assetId: string) {
  const queryClient = useQueryClient();

  return useMutation<
    AssetAttachment,
    Error,
    { file: File; category?: string; caption?: string }
  >({
    mutationFn: ({ file, category, caption }) =>
      assetsApi.uploadAssetDocument(assetId, file, category, caption),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: assetKeys.documents(assetId) });
      void queryClient.invalidateQueries({ queryKey: assetKeys.availableDocuments() });
      void queryClient.invalidateQueries({ queryKey: documentKeys.all });
    },
  });
}

export function useAttachExistingDocumentMutation(assetId: string) {
  const queryClient = useQueryClient();

  return useMutation<
    AssetAttachment,
    Error,
    { file_object_id: string; category?: string; caption?: string }
  >({
    mutationFn: (payload) => assetsApi.attachExistingDocument(assetId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: assetKeys.documents(assetId) });
      void queryClient.invalidateQueries({ queryKey: documentKeys.all });
    },
  });
}

export function useDetachAssetDocumentMutation(assetId: string) {
  const queryClient = useQueryClient();

  return useMutation<void, Error, string>({
    mutationFn: (attachmentId: string) => assetsApi.detachAssetDocument(assetId, attachmentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: assetKeys.documents(assetId) });
      void queryClient.invalidateQueries({ queryKey: assetKeys.availableDocuments() });
      void queryClient.invalidateQueries({ queryKey: documentKeys.all });
    },
  });
}
