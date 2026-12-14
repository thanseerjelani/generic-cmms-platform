/**
 * Centralized TanStack Query key factory for Document Management.
 */

import type { DocumentListParams } from '@/features/documents/types/document.types';

export const documentKeys = {
  all: ['documents'] as const,
  lists: () => [...documentKeys.all, 'list'] as const,
  list: (params: DocumentListParams) => [...documentKeys.lists(), params] as const,
  summaries: () => [...documentKeys.all, 'summary'] as const,
  summary: () => [...documentKeys.summaries()] as const,
  details: () => [...documentKeys.all, 'detail'] as const,
  detail: (id: string) => [...documentKeys.details(), id] as const,
  pickers: () => [...documentKeys.all, 'pickers'] as const,
  assetPicker: () => [...documentKeys.pickers(), 'assets'] as const,
  userPicker: () => [...documentKeys.pickers(), 'users'] as const,
  vendorPicker: () => [...documentKeys.pickers(), 'vendors'] as const,
};
