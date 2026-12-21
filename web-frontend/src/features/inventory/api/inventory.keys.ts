/**
 * Centralized hierarchical TanStack Query key factory for Parts Inventory.
 */

import type {
  CategoryListParams,
  MaterialListParams,
  StockRequestListParams,
  ToolIssueListParams,
} from '@/features/inventory/types/inventory.types';

export const inventoryKeys = {
  all: ['inventory'] as const,
  summary: () => [...inventoryKeys.all, 'summary'] as const,

  categories: () => [...inventoryKeys.all, 'categories'] as const,
  categoryList: (params: CategoryListParams = {}) =>
    [...inventoryKeys.categories(), 'list', params] as const,

  uoms: () => [...inventoryKeys.all, 'uoms'] as const,
  uomList: (includeInactive = false) =>
    [...inventoryKeys.uoms(), { includeInactive }] as const,

  materials: () => [...inventoryKeys.all, 'materials'] as const,
  materialLists: () => [...inventoryKeys.materials(), 'list'] as const,
  materialList: (params: MaterialListParams = {}) =>
    [...inventoryKeys.materialLists(), params] as const,

  materialDetails: () => [...inventoryKeys.materials(), 'detail'] as const,
  materialDetail: (id: string) => [...inventoryKeys.materialDetails(), id] as const,
  materialStock: (id: string) => [...inventoryKeys.materialDetail(id), 'stock'] as const,
  materialTransactions: (id: string, page = 1, pageSize = 25) =>
    [...inventoryKeys.materialDetail(id), 'transactions', { page, pageSize }] as const,
  materialCompatibleAssets: (id: string) =>
    [...inventoryKeys.materialDetail(id), 'compatible-assets'] as const,
  materialDocuments: (id: string) => [...inventoryKeys.materialDetail(id), 'documents'] as const,
  materialHistory: (id: string, page = 1, pageSize = 25) =>
    [...inventoryKeys.materialDetail(id), 'history', { page, pageSize }] as const,

  availableFiles: (search = '') => [...inventoryKeys.all, 'available-files', { search }] as const,

  stockRequests: () => [...inventoryKeys.all, 'stock-requests'] as const,
  stockRequestList: (params: StockRequestListParams = {}) =>
    [...inventoryKeys.stockRequests(), params] as const,

  toolIssues: () => [...inventoryKeys.all, 'tool-issues'] as const,
  toolIssueList: (params: ToolIssueListParams = {}) =>
    [...inventoryKeys.toolIssues(), params] as const,
};
