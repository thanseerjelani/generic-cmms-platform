/**
 * MaterialEditPage — Orchestrator for editing an existing Material (/inventory/:materialId/edit).
 * Keeps Material Code read-only. Quantity changes post a stock adjustment.
 */

import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import {
  MaterialForm,
  type SelectedCompatibleAsset,
} from '@/features/inventory/components/form/MaterialForm';
import {
  useAdjustStockMutation,
  useReplaceCompatibleAssetsMutation,
  useUpdateMaterialMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  useMaterialCompatibleAssetsQuery,
  useMaterialDetailQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  buildUpdateMaterialPayload,
  type MaterialFormValues,
} from '@/features/inventory/schemas/inventory.schemas';
import { extractInventoryApiError } from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { CompatibleAssetLinkInput } from '@/features/inventory/types/inventory.types';

export function MaterialEditPage() {
  const { materialId } = useParams<{ materialId: string }>();
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canManageRelationships = hasPermission('inventory.materials.manage_relationships');
  const canAdjustStock = hasPermission('inventory.stock.adjust');

  const detailQuery = useMaterialDetailQuery(materialId);
  const resolvedMaterialId = detailQuery.data?.id;
  const compatQuery = useMaterialCompatibleAssetsQuery(
    resolvedMaterialId,
    Boolean(resolvedMaterialId) && canManageRelationships
  );

  const updateMutation = useUpdateMaterialMutation();
  const replaceAssetsMutation = useReplaceCompatibleAssetsMutation();
  const adjustMutation = useAdjustStockMutation();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const initialCompatibleAssets = useMemo<SelectedCompatibleAsset[] | undefined>(() => {
    if (!compatQuery.data) return undefined;
    return compatQuery.data.items.map((item) => ({
      asset_id: item.asset_id,
      asset_code: item.asset_code,
      asset_name: item.asset_name,
      asset_status: item.asset_status,
      compatibility_note: item.compatibility_note ?? '',
    }));
  }, [compatQuery.data]);

  const handleEditSubmit = async (
    values: MaterialFormValues,
    compatibleAssets: CompatibleAssetLinkInput[]
  ) => {
    if (!resolvedMaterialId || !detailQuery.data) return;
    setSubmitError(null);
    try {
      const payload = buildUpdateMaterialPayload(
        values,
        detailQuery.data.unit_of_measure.id
      );
      await updateMutation.mutateAsync({ materialId: resolvedMaterialId, payload });
      if (canManageRelationships) {
        await replaceAssetsMutation.mutateAsync({
          materialId: resolvedMaterialId,
          items: compatibleAssets,
        });
      }

      const nextQty = Number(values.opening_stock_quantity.trim() || '0');
      const currentQty = Number(detailQuery.data.on_hand_quantity || '0');
      if (nextQty !== currentQty) {
        if (!canAdjustStock) {
          throw new Error('You do not have permission to change stock quantity.');
        }
        const delta = Number(Math.abs(nextQty - currentQty).toFixed(4));
        await adjustMutation.mutateAsync({
          material_id: resolvedMaterialId,
          adjustment_direction: nextQty > currentQty ? 'INCREASE' : 'DECREASE',
          quantity: String(delta),
          reason: 'Quantity updated from material edit',
        });
      }

      toast.success('Material changes saved.');
      navigate('/inventory');
    } catch (err) {
      setSubmitError(extractInventoryApiError(err));
    }
  };

  const material = detailQuery.data;

  return (
    <SubPageContainer
      data-testid="material-edit-page"
      className="w-full"
      header={{
        backTo: '/inventory',
        backLabel: 'Back to Parts Inventory',
        backTestId: 'back-to-inventory-btn',
        title: material ? `Edit ${material.material_name}` : 'Edit Material',
        subtitle: material
          ? `Material Code: ${material.material_code} (Read-only)`
          : 'Update material specifications and stock thresholds',
      }}
    >
      {detailQuery.isLoading && (
        <div className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card">
          <div className="h-6 w-52 animate-pulse rounded bg-muted/70" />
          <div className="h-32 animate-pulse rounded bg-muted/50" />
        </div>
      )}

      {detailQuery.isError && (
        <div className="space-y-3 rounded-lg border border-border bg-card p-6 shadow-card">
          <Alert type="error" title="Unable to load material">
            {extractInventoryApiError(detailQuery.error)}
          </Alert>
          <Button type="button" variant="outline" size="sm" onClick={() => void detailQuery.refetch()}>
            Retry
          </Button>
        </div>
      )}

      {material && (
        <MaterialForm
          mode="edit"
          initialMaterial={material}
          initialCompatibleAssets={initialCompatibleAssets}
          isSubmitting={
            updateMutation.isPending ||
            replaceAssetsMutation.isPending ||
            adjustMutation.isPending
          }
          submitError={submitError}
          onSubmitForm={handleEditSubmit}
          onCancel={() => navigate('/inventory')}
        />
      )}
    </SubPageContainer>
  );
}
