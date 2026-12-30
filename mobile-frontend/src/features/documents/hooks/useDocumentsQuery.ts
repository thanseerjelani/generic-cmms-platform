import { keepPreviousData, useQuery } from '@tanstack/react-query';

import { documentsApi } from '../api/documents.api';
import { documentKeys } from '../api/documents.keys';
import type { DocumentListParams } from '../types/document.types';

export function useDocumentsQuery(params: DocumentListParams, enabled = true) {
  return useQuery({
    queryKey: documentKeys.list(params),
    queryFn: ({ signal }) => documentsApi.listDocuments(params, signal),
    enabled,
    staleTime: 60 * 1_000,
    placeholderData: keepPreviousData,
  });
}
