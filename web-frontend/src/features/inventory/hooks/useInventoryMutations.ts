/**
 * TanStack Query v5 mutation hooks for Parts Inventory with targeted cache invalidation.
 */

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { inventoryApi } from '@/features/inventory/api/inventory.api';
import { inventoryKeys } from '@/features/inventory/api/inventory.keys';
import type {
  CompatibleAssetLinkInput,
  MaterialCreatePayload,
  MaterialListParams,
  MaterialUpdatePayload,
  StockAdjustmentPayload,
  StockIssuePayload,
  StockReceiptPayload,
  StockReturnPayload,
} from '@/features/inventory/types/inventory.types';

// ── Material Mutations ───────────────────────────────────────────────────────

export function useCreateMaterialMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: MaterialCreatePayload) => inventoryApi.createMaterial(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useUpdateMaterialMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ materialId, payload }: { materialId: string; payload: MaterialUpdatePayload }) =>
      inventoryApi.updateMaterial(materialId, payload),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialLists() });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useActivateMaterialMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (materialId: string) => inventoryApi.activateMaterial(materialId),
    onSuccess: (_data, materialId) => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialLists() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialDetail(materialId) });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useDeactivateMaterialMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (materialId: string) => inventoryApi.deactivateMaterial(materialId),
    onSuccess: (_data, materialId) => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialLists() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialDetail(materialId) });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useDeleteMaterialMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (materialId: string) => inventoryApi.deleteMaterial(materialId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialLists() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
    },
  });
}

// ── Category Mutations ───────────────────────────────────────────────────────

export function useCreateCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; description?: string | null; is_active?: boolean }) =>
      inventoryApi.createCategory(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useUpdateCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      categoryId,
      payload,
    }: {
      categoryId: string;
      payload: { name?: string; description?: string | null };
    }) => inventoryApi.updateCategory(categoryId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useActivateCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (categoryId: string) => inventoryApi.activateCategory(categoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useDeactivateCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (categoryId: string) => inventoryApi.deactivateCategory(categoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useDeleteCategoryMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (categoryId: string) => inventoryApi.deleteCategory(categoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.categories() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

// ── Global Stock Operations ──────────────────────────────────────────────────

function useInvalidateAfterStockOp() {
  const queryClient = useQueryClient();
  return (materialId: string) => {
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialDetail(materialId) });
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.materialLists() });
    void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
  };
}

export function useReceiveStockMutation() {
  const invalidate = useInvalidateAfterStockOp();
  return useMutation({
    mutationFn: (payload: StockReceiptPayload) => inventoryApi.receiveStock(payload),
    onSuccess: (_data, vars) => invalidate(vars.material_id),
  });
}

export function useIssueStockMutation() {
  const invalidate = useInvalidateAfterStockOp();
  return useMutation({
    mutationFn: (payload: StockIssuePayload) => inventoryApi.issueStock(payload),
    onSuccess: (_data, vars) => invalidate(vars.material_id),
  });
}

export function useReturnStockMutation() {
  const invalidate = useInvalidateAfterStockOp();
  return useMutation({
    mutationFn: (payload: StockReturnPayload) => inventoryApi.returnStock(payload),
    onSuccess: (_data, vars) => invalidate(vars.material_id),
  });
}

export function useAdjustStockMutation() {
  const invalidate = useInvalidateAfterStockOp();
  return useMutation({
    mutationFn: (payload: StockAdjustmentPayload) => inventoryApi.adjustStock(payload),
    onSuccess: (_data, vars) => invalidate(vars.material_id),
  });
}

// ── Compatible Assets Mutations ──────────────────────────────────────────────

export function useAddCompatibleAssetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      materialId,
      payload,
    }: {
      materialId: string;
      payload: CompatibleAssetLinkInput;
    }) => inventoryApi.addCompatibleAsset(materialId, payload),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialCompatibleAssets(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

export function useReplaceCompatibleAssetsMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      materialId,
      items,
    }: {
      materialId: string;
      items: CompatibleAssetLinkInput[];
    }) => inventoryApi.replaceCompatibleAssets(materialId, items),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialCompatibleAssets(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

export function useRemoveCompatibleAssetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ materialId, assetId }: { materialId: string; assetId: string }) =>
      inventoryApi.removeCompatibleAsset(materialId, assetId),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialCompatibleAssets(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

// ── Material Document Mutations ──────────────────────────────────────────────

export function useUploadMaterialDocumentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      materialId,
      file,
      documentType,
      caption,
    }: {
      materialId: string;
      file: File;
      documentType?: string;
      caption?: string;
    }) => inventoryApi.uploadDocument(materialId, file, documentType, caption),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDocuments(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

export function useAttachExistingDocumentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      materialId,
      file_object_id,
      document_type,
      caption,
    }: {
      materialId: string;
      file_object_id: string;
      document_type?: string;
      caption?: string | null;
    }) =>
      inventoryApi.attachExistingDocument(materialId, {
        file_object_id,
        document_type,
        caption,
      }),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDocuments(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

export function useDetachMaterialDocumentMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ materialId, documentId }: { materialId: string; documentId: string }) =>
      inventoryApi.detachDocument(materialId, documentId),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDocuments(vars.materialId),
      });
      void queryClient.invalidateQueries({
        queryKey: inventoryKeys.materialDetail(vars.materialId),
      });
    },
  });
}

// ── Bulk Import & Export Mutations ───────────────────────────────────────────

export function useValidateBulkImportMutation() {
  return useMutation({
    mutationFn: (file: File) => inventoryApi.validateBulkImportCsv(file),
  });
}

export function useCommitBulkImportMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => inventoryApi.commitBulkImportCsv(file),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() });
      void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
    },
  });
}

export function useExportMaterialsMutation() {
  return useMutation({
    mutationFn: (params: Omit<MaterialListParams, 'page' | 'page_size'>) =>
      inventoryApi.exportMaterialsCsv(params),
  });
}

function invalidateStockRequestViews(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: inventoryKeys.stockRequests() });
  void queryClient.invalidateQueries({ queryKey: inventoryKeys.toolIssues() });
  void queryClient.invalidateQueries({ queryKey: inventoryKeys.materials() });
  void queryClient.invalidateQueries({ queryKey: inventoryKeys.summary() });
}

export function useCreateStockRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      material_id: string;
      quantity: number;
      purpose_of_use?: string | null;
    }) => inventoryApi.createStockRequest(payload),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useApproveStockRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) => inventoryApi.approveStockRequest(requestId),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useRejectStockRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, reviewNote }: { requestId: string; reviewNote: string }) =>
      inventoryApi.rejectStockRequest(requestId, reviewNote),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useReturnStockRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      requestId,
      quantity,
      remarks,
    }: {
      requestId: string;
      quantity: number;
      remarks?: string | null;
    }) => inventoryApi.returnStockRequest(requestId, { quantity, remarks }),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useCollectStockRequestMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) => inventoryApi.collectStockRequest(requestId),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useReportToolIssueMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      requestId,
      quantity,
      category,
      customCategory,
      description,
      files,
    }: {
      requestId: string;
      quantity: number;
      category: string;
      customCategory?: string | null;
      description?: string | null;
      files?: File[];
    }) =>
      inventoryApi.reportToolIssue(requestId, {
        quantity,
        category,
        customCategory,
        description,
        files,
      }),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useAcceptToolIssueMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ issueId, reviewNote }: { issueId: string; reviewNote?: string | null }) =>
      inventoryApi.acceptToolIssue(issueId, reviewNote),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}

export function useRejectToolIssueMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ issueId, reviewNote }: { issueId: string; reviewNote: string }) =>
      inventoryApi.rejectToolIssue(issueId, reviewNote),
    onSuccess: () => invalidateStockRequestViews(queryClient),
  });
}
