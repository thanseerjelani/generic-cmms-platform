/**
 * MaterialEditPage — Orchestrator for editing an existing Material (/inventory/:materialId/edit).
 * Keeps Material Code read-only and blocks direct on-hand or opening stock edits.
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

  const detailQuery = useMaterialDetailQuery(materialId);
  const resolvedMaterialId = detailQuery.data?.id;
  const compatQuery = useMaterialCompatibleAssetsQuery(
    resolvedMaterialId,
    Boolean(resolvedMaterialId) && canManageRelationships
  );

  const updateMutation = useUpdateMaterialMutation();
  const replaceAssetsMutation = useReplaceCompatibleAssetsMutation();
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
      toast.success('Material changes saved.');
      navigate(`/inventory/${encodeURIComponent(detailQuery.data.material_code)}`);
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
        backTo: materialId ? `/inventory/${materialId}` : '/inventory',
        backLabel: 'Back to Material Details',
        backTestId: 'back-to-material-detail-btn',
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
          isSubmitting={updateMutation.isPending || replaceAssetsMutation.isPending}
          submitError={submitError}
          onSubmitForm={handleEditSubmit}
          onCancel={() => navigate(`/inventory/${encodeURIComponent(material.material_code)}`)}
        />
      )}
    </SubPageContainer>
  );
}
