/**
 * TanStack Query mutation hooks for Bulk Asset Upload (AM-4D.2).
 * Coordinates:
 * - Blank and sample CSV/XLSX template downloads
 * - Multipart dry-run validation (POST /api/v1/assets/import/validate)
 * - Idempotent atomic commit (POST /api/v1/assets/import/commit) with Asset Master cache invalidation
 */

import { useCallback, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { assetsApi } from '@/lib/api/assets.api';
import { assetKeys } from '@/features/assets/api/assets.keys';
import {
  parseExportImportError,
  parseExportImportErrorSync,
  triggerBlobDownload,
  type ParsedExportImportError,
} from '@/features/assets/utils/asset-export-import.utils';
import type {
  AssetImportCommitRequest,
  AssetImportCommitResponse,
  AssetImportTemplateFormat,
  AssetImportValidationResponse,
} from '@/features/assets/types/asset.types';

export interface UseAssetImportMutationsOptions {
  onValidateSuccess?: (data: AssetImportValidationResponse) => void;
  onValidateError?: (error: ParsedExportImportError) => void;
  onCommitSuccess?: (data: AssetImportCommitResponse) => void;
  onCommitError?: (error: ParsedExportImportError) => void;
}

export type TemplateDownloadKey = 'csv-blank' | 'xlsx-blank' | 'csv-sample' | 'xlsx-sample';

export function useAssetImportMutations(options: UseAssetImportMutationsOptions = {}) {
  const queryClient = useQueryClient();
  const [downloadingKey, setDownloadingKey] = useState<TemplateDownloadKey | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [validateError, setValidateError] = useState<ParsedExportImportError | null>(null);
  const [commitError, setCommitError] = useState<ParsedExportImportError | null>(null);

  const downloadTemplate = useCallback(
    async (format: AssetImportTemplateFormat, sample: boolean): Promise<void> => {
      const key: TemplateDownloadKey = `${format}-${sample ? 'sample' : 'blank'}`;
      setDownloadingKey(key);
      setDownloadError(null);
      try {
        const { blob, filename } = await assetsApi.downloadImportTemplate(format, sample);
        triggerBlobDownload(blob, filename);
      } catch (err) {
        const parsed = await parseExportImportError(
          err,
          'Failed to download import template. Please try again.'
        );
        setDownloadError(parsed.message);
      } finally {
        setDownloadingKey(null);
      }
    },
    []
  );

  const validateMutation = useMutation<AssetImportValidationResponse, unknown, File>({
    mutationFn: async (file: File) => {
      setValidateError(null);
      return assetsApi.validateAssetImport(file);
    },
    retry: 0,
    onSuccess: (data) => {
      setValidateError(null);
      options.onValidateSuccess?.(data);
    },
    onError: (err) => {
      const parsed = parseExportImportErrorSync(
        err,
        'Failed to validate the uploaded file. Please verify the file format and try again.'
      );
      setValidateError(parsed);
      options.onValidateError?.(parsed);
    },
  });

  const commitMutation = useMutation<AssetImportCommitResponse, unknown, AssetImportCommitRequest>({
    mutationFn: async (payload: AssetImportCommitRequest) => {
      setCommitError(null);
      return assetsApi.commitAssetImport(payload);
    },
    retry: 0,
    onSuccess: (data) => {
      setCommitError(null);
      void queryClient.invalidateQueries({ queryKey: assetKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: assetKeys.summaries() });
      options.onCommitSuccess?.(data);
    },
    onError: (err) => {
      const parsed = parseExportImportErrorSync(
        err,
        'Failed to commit the asset import batch. Please try again.'
      );
      setCommitError(parsed);
      options.onCommitError?.(parsed);
    },
  });

  const { reset: resetValidateMutation } = validateMutation;
  const { reset: resetCommitMutation } = commitMutation;

  const resetAll = useCallback(() => {
    setDownloadError(null);
    setValidateError(null);
    setCommitError(null);
    resetValidateMutation();
    resetCommitMutation();
  }, [resetValidateMutation, resetCommitMutation]);

  const resetCommitError = useCallback(() => {
    setCommitError(null);
    resetCommitMutation();
  }, [resetCommitMutation]);

  return {
    downloadTemplate,
    downloadingKey,
    isDownloadingTemplate: downloadingKey !== null,
    downloadError,
    validateImport: validateMutation.mutateAsync,
    isValidating: validateMutation.isPending,
    validateError,
    commitImport: commitMutation.mutateAsync,
    isCommitting: commitMutation.isPending,
    commitError,
    resetCommitError,
    resetAll,
  };
}
