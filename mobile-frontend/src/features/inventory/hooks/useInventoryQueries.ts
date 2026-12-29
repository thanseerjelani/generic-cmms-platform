import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { inventoryApi } from '../api/inventory.api';
import { inventoryKeys } from '../api/inventory.keys';
import type {
  CategoryListParams,
  MaterialListParams,
  PhotoAttachmentInput,
  StockRequestListParams,
  ToolIssueListParams,
} from '../types/inventory.types';

export function useMaterialCategoriesQuery(
  params: CategoryListParams,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.categoryList(params),
    queryFn: ({ signal }) => inventoryApi.listCategories(params, signal),
    enabled,
    staleTime: 5 * 60 * 1_000,
    placeholderData: keepPreviousData,
  });
}

export function useMaterialsQuery(params: MaterialListParams, enabled = true) {
  return useQuery({
    queryKey: inventoryKeys.materialList(params),
    queryFn: ({ signal }) => inventoryApi.listMaterials(params, signal),
    enabled,
    staleTime: 60 * 1_000,
    placeholderData: keepPreviousData,
  });
}

export function useStockRequestsQuery(
  params: StockRequestListParams,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.stockRequestList(params),
    queryFn: ({ signal }) => inventoryApi.listStockRequests(params, signal),
    enabled,
    staleTime: 30 * 1_000,
    placeholderData: keepPreviousData,
  });
}

export function useToolIssuesQuery(
  params: ToolIssueListParams,
  enabled = true
) {
  return useQuery({
    queryKey: inventoryKeys.toolIssueList(params),
    queryFn: ({ signal }) => inventoryApi.listToolIssues(params, signal),
    enabled,
    staleTime: 30 * 1_000,
    placeholderData: keepPreviousData,
  });
}

export function useInventoryMutations() {
  const queryClient = useQueryClient();

  const invalidateInventoryViews = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: inventoryKeys.stockRequests() }),
      queryClient.invalidateQueries({ queryKey: inventoryKeys.toolIssues() }),
      queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() }),
    ]);
  };

  const createStockRequestMutation = useMutation({
    mutationFn: (payload: {
      material_id: string;
      quantity: number;
      purpose_of_use?: string | null;
    }) => inventoryApi.createStockRequest(payload),
    onSuccess: invalidateInventoryViews,
  });

  const returnStockRequestMutation = useMutation({
    mutationFn: (input: {
      requestId: string;
      quantity: number;
      remarks?: string | null;
    }) =>
      inventoryApi.returnStockRequest(input.requestId, {
        quantity: input.quantity,
        remarks: input.remarks,
      }),
    onSuccess: invalidateInventoryViews,
  });

  const reportToolIssueMutation = useMutation({
    mutationFn: (input: {
      requestId: string;
      quantity: number;
      category: string;
      custom_category?: string | null;
      description?: string | null;
      files?: PhotoAttachmentInput[];
    }) =>
      inventoryApi.reportToolIssue(input.requestId, {
        quantity: input.quantity,
        category: input.category,
        custom_category: input.custom_category,
        description: input.description,
        files: input.files,
      }),
    onSuccess: invalidateInventoryViews,
  });

  return {
    createStockRequestMutation,
    returnStockRequestMutation,
    reportToolIssueMutation,
  };
}
