/**
 * TanStack Query hooks for reading Documents and Summary KPI metrics.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { documentKeys } from '@/features/documents/api/documents.keys';
import type { DocumentListParams } from '@/features/documents/types/document.types';
import { documentsApi } from '@/lib/api/documents.api';

export function useDocumentsQuery(params: DocumentListParams, enabled = true) {
  return useQuery({
    queryKey: documentKeys.list(params),
    queryFn: ({ signal }) => documentsApi.listDocuments(params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useDocumentSummaryQuery(enabled = true) {
  return useQuery({
    queryKey: documentKeys.summary(),
    queryFn: ({ signal }) => documentsApi.getSummary(signal),
    enabled,
  });
}
