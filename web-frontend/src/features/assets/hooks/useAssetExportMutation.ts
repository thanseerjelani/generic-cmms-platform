/**
 * TanStack Query mutation hook for Asset Export (AM-4D.2).
 * Handles binary file export, browser download initiation, and Blob-aware error parsing.
 */

import { useCallback, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { assetsApi } from '@/lib/api/assets.api';
import {
  parseExportImportError,
  triggerBlobDownload,
  type ParsedExportImportError,
} from '@/features/assets/utils/asset-export-import.utils';
import type {
  AssetExportRequest,
  BinaryDownloadResult,
} from '@/features/assets/types/asset.types';

export interface UseAssetExportMutationOptions {
  onSuccess?: (result: BinaryDownloadResult) => void;
  onError?: (parsedError: ParsedExportImportError) => void;
}

export function useAssetExportMutation(options: UseAssetExportMutationOptions = {}) {
  const [parsedError, setParsedError] = useState<ParsedExportImportError | null>(null);

  const mutation = useMutation<BinaryDownloadResult, unknown, AssetExportRequest>({
    mutationFn: async (payload: AssetExportRequest) => {
      setParsedError(null);
      return assetsApi.exportAssets(payload);
    },
    retry: 0,
    onSuccess: (result) => {
      triggerBlobDownload(result.blob, result.filename);
      options.onSuccess?.(result);
    },
    onError: async (error) => {
      const parsed = await parseExportImportError(
        error,
        'Failed to export assets. Please try again.'
      );
      setParsedError(parsed);
      options.onError?.(parsed);
    },
  });

  const { reset: resetMutation } = mutation;

  const reset = useCallback(() => {
    setParsedError(null);
    resetMutation();
  }, [resetMutation]);

  return {
    exportAssets: mutation.mutateAsync,
    isExporting: mutation.isPending,
    error: parsedError,
    reset,
  };
}
