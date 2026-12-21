/**
 * TanStack Query v5 hooks for Parts Inventory server state.
 */

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { inventoryApi } from '@/features/inventory/api/inventory.api';
import { inventoryKeys } from '@/features/inventory/api/inventory.keys';
import type {
  CategoryListParams,
  MaterialListParams,
  StockRequestListParams,
  ToolIssueListParams,
} from '@/features/inventory/types/inventory.types';

export function useInventorySummaryQuery(enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.summary(),
    queryFn: ({ signal }) => inventoryApi.getSummary(signal),
    enabled,
  });
}

export function useMaterialsQuery(params: MaterialListParams, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialList(params),
    queryFn: ({ signal }) => inventoryApi.listMaterials(params, signal),
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useMaterialDetailQuery(materialId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialDetail(materialId ?? ''),
    queryFn: ({ signal }) => inventoryApi.getMaterial(materialId!, signal),
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialStockQuery(materialId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialStock(materialId ?? ''),
    queryFn: ({ signal }) => inventoryApi.getMaterialStock(materialId!, signal),
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialTransactionsQuery(
  materialId: string | undefined,
  page = 1,
  pageSize = 25,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.materialTransactions(materialId ?? '', page, pageSize),
    queryFn: ({ signal }) =>
      inventoryApi.listMaterialTransactions(materialId!, { page, page_size: pageSize }, signal),
    placeholderData: keepPreviousData,
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialCompatibleAssetsQuery(materialId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialCompatibleAssets(materialId ?? ''),
    queryFn: ({ signal }) => inventoryApi.listCompatibleAssets(materialId!, signal),
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialDocumentsQuery(materialId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialDocuments(materialId ?? ''),
    queryFn: ({ signal }) => inventoryApi.listDocuments(materialId!, signal),
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialHistoryQuery(
  materialId: string | undefined,
  page = 1,
  pageSize = 25,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.materialHistory(materialId ?? '', page, pageSize),
    queryFn: ({ signal }) =>
      inventoryApi.listMaterialHistory(materialId!, { page, page_size: pageSize }, signal),
    placeholderData: keepPreviousData,
    enabled: Boolean(materialId) && enabled,
  });
}

export function useMaterialCategoriesQuery(params: CategoryListParams = { page_size: 200 }, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.categoryList(params),
    queryFn: ({ signal }) => inventoryApi.listCategories(params, signal),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
}

export function useUomsQuery(includeInactive = false, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.uomList(includeInactive),
    queryFn: ({ signal }) => inventoryApi.listUoms({ include_inactive: includeInactive }, signal),
    staleTime: 10 * 60 * 1000,
    enabled,
  });
}

export function useAvailableInventoryFilesQuery(search = '', enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.availableFiles(search),
    queryFn: ({ signal }) => inventoryApi.listAvailableFiles(search || undefined, signal),
    enabled,
  });
}

export function useStockRequestsQuery(params: StockRequestListParams, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.stockRequestList(params),
    queryFn: ({ signal }) => inventoryApi.listStockRequests(params, signal),
    enabled,
  });
}

export function useToolIssuesQuery(params: ToolIssueListParams = {}, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.toolIssueList(params),
    queryFn: ({ signal }) => inventoryApi.listToolIssues(params, signal),
    enabled,
  });
}
