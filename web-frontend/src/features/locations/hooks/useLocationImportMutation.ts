/**
 * TanStack Query Mutation hooks for Location Bulk Import.
 * Orchestrates dry-run validation and atomic commit with replay protection,
 * template downloads, and surgical cache invalidation.
 */

import { useState, useCallback } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { locationsApi } from '@/lib/api/locations.api';
import { locationKeys } from '@/features/locations/api/locations.keys';
import type {
  ImportDryRunResponse,
  ImportCommitResponse,
} from '@/features/locations/types/location.types';

export interface UseLocationImportMutationOptions {
  onValidateSuccess?: (data: ImportDryRunResponse) => void;
  onValidateError?: (error: Error) => void;
  onCommitSuccess?: (data: ImportCommitResponse) => void;
  onCommitError?: (error: Error) => void;
}

export function useLocationImportMutation(
  options: UseLocationImportMutationOptions = {},
) {
  const queryClient = useQueryClient();
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  // 1. Template Download helper
  const downloadTemplate = useCallback(
    async (format: 'csv' | 'xlsx' = 'csv') => {
      setIsDownloadingTemplate(true);
      setDownloadError(null);
      try {
        const { blob, filename } = await locationsApi.downloadImportTemplate(format);
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        // Revoke after triggering download
        setTimeout(() => window.URL.revokeObjectURL(url), 100);
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to download import template.';
        setDownloadError(message);
        throw err;
      } finally {
        setIsDownloadingTemplate(false);
      }
    },
    [],
  );

  // 2. Validate Mutation (Dry-Run)
  const validateMutation = useMutation<ImportDryRunResponse, Error, File>({
    mutationFn: (file: File) => locationsApi.validateLocationImport(file),
    retry: 0,
    onSuccess: (data) => {
      options.onValidateSuccess?.(data);
    },
    onError: (error) => {
      options.onValidateError?.(error);
    },
  });

  // 3. Commit Mutation (Atomic persistence with single-use validation token)
  const commitMutation = useMutation<
    ImportCommitResponse,
    Error,
    { file: File; validationToken: string }
  >({
    mutationFn: ({ file, validationToken }) =>
      locationsApi.commitLocationImport(file, validationToken),
    retry: 0,
    onSuccess: (data) => {
      // Invalidate Location lists and tree caches
      void queryClient.invalidateQueries({ queryKey: locationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: locationKeys.trees() });
      options.onCommitSuccess?.(data);
    },
    onError: (error) => {
      options.onCommitError?.(error);
    },
  });

  return {
    downloadTemplate,
    isDownloadingTemplate,
    downloadError,
    validateMutation,
    commitMutation,
  };
}
