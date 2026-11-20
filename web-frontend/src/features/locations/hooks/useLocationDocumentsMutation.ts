/**
 * TanStack Query Mutation hooks for Location Document Attachments.
 * Supports upload and deletion with cache invalidation.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type { LocationAttachment } from '@/features/locations/types/location.types';

export interface UploadDocumentVariables {
  locationId: string;
  formData: FormData;
}

export interface DeleteDocumentVariables {
  locationId: string;
  attachmentId: string;
}

export interface UseDocumentMutationOptions<T = unknown> {
  onSuccess?: (data: T) => void;
  onError?: (error: Error) => void;
}

export function useUploadLocationDocumentMutation(
  options: UseDocumentMutationOptions<LocationAttachment> = {},
) {
  const queryClient = useQueryClient();

  return useMutation<LocationAttachment, Error, UploadDocumentVariables>({
    mutationFn: ({ locationId, formData }) =>
      locationsApi.uploadLocationDocument(locationId, formData),
    onSuccess: (data, variables) => {
      void queryClient.invalidateQueries({
        queryKey: locationKeys.documents(variables.locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      options.onSuccess?.(data);
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}

export function useDeleteLocationDocumentMutation(
  options: UseDocumentMutationOptions<void> = {},
) {
  const queryClient = useQueryClient();

  return useMutation<void, Error, DeleteDocumentVariables>({
    mutationFn: ({ locationId, attachmentId }) =>
      locationsApi.deleteLocationDocument(locationId, attachmentId),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({
        queryKey: locationKeys.documents(variables.locationId),
      });
      void queryClient.invalidateQueries({
        queryKey: locationKeys.detail(variables.locationId),
      });
      options.onSuccess?.();
    },
    onError: (error) => {
      options.onError?.(error);
    },
  });
}
