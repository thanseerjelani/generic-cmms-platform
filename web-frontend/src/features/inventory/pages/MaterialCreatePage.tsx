/**
 * MaterialCreatePage — Orchestrator for registering a new Material (/inventory/new).
 */

import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ExternalLink, Plus } from 'lucide-react';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { MaterialForm } from '@/features/inventory/components/form/MaterialForm';
import {
  useCreateMaterialMutation,
  useReplaceCompatibleAssetsMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  buildCreateMaterialPayload,
  type MaterialFormValues,
} from '@/features/inventory/schemas/inventory.schemas';
import { extractInventoryApiError } from '@/features/inventory/utils/inventory.utils';
import { toast } from '@/store/toast.store';
import type {
  CompatibleAssetLinkInput,
  MaterialDetail,
} from '@/features/inventory/types/inventory.types';

export function MaterialCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCategoryId = searchParams.get('category_id') ?? undefined;
  const createMutation = useCreateMaterialMutation();
  const replaceAssetsMutation = useReplaceCompatibleAssetsMutation();

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdMaterial, setCreatedMaterial] = useState<MaterialDetail | null>(null);
  const [assetLinkWarning, setAssetLinkWarning] = useState<string | null>(null);

  const handleCreateSubmit = async (
    values: MaterialFormValues,
    compatibleAssets: CompatibleAssetLinkInput[]
  ) => {
    setSubmitError(null);
    setAssetLinkWarning(null);

    let created: MaterialDetail;
    try {
      const payload = buildCreateMaterialPayload(values);
      created = await createMutation.mutateAsync(payload);
    } catch (err) {
      setSubmitError(extractInventoryApiError(err));
      return;
    }

    if (compatibleAssets.length > 0) {
      try {
        await replaceAssetsMutation.mutateAsync({
          materialId: created.id,
          items: compatibleAssets,
        });
      } catch (err) {
        const msg = extractInventoryApiError(err);
        setAssetLinkWarning(
          `Material ${created.material_code} was created, but compatible asset linking failed: ${msg}`
        );
      }
    }

    setCreatedMaterial(created);
    toast.success(`Material ${created.material_code} created successfully.`);
  };

  return (
    <SubPageContainer
      data-testid="material-create-page"
      className="w-full"
      header={{
        backTo: '/inventory',
        backLabel: 'Back to Parts Inventory',
        backTestId: 'back-to-inventory-btn',
        title: 'Add New Material',
        subtitle: 'Register a new material with global stock balance and optional thresholds',
      }}
    >
      {createdMaterial ? (
        <div
          className="space-y-4 rounded-lg border border-success/30 bg-card p-6 shadow-card"
          data-testid="material-created-confirmation"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" aria-hidden="true" />
            <div className="space-y-1">
              <h2 className="font-display text-lg font-bold text-foreground">
                Material Created Successfully
              </h2>
              <p className="text-sm text-muted-foreground">
                Assigned Material Code:{' '}
                <span
                  className="rounded border border-primary/30 bg-primary/10 px-2 py-0.5 font-mono font-bold tabular-nums text-primary"
                  data-testid="created-material-code"
                >
                  {createdMaterial.material_code}
                </span>
              </p>
              <p className="text-sm text-foreground">{createdMaterial.material_name}</p>
            </div>
          </div>

          {assetLinkWarning && (
            <p className="rounded-md border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
              {assetLinkWarning}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate(`/inventory/${encodeURIComponent(createdMaterial.material_code)}`)}
              leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
              data-testid="view-created-material-btn"
            >
              View Material Details
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setCreatedMaterial(null);
                setSubmitError(null);
                setAssetLinkWarning(null);
              }}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Create Another
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => navigate('/inventory')}
            >
              Back to Parts Inventory
            </Button>
          </div>
        </div>
      ) : (
        <MaterialForm
          mode="create"
          initialCategoryId={initialCategoryId}
          isSubmitting={createMutation.isPending || replaceAssetsMutation.isPending}
          submitError={submitError}
          onSubmitForm={handleCreateSubmit}
          onCancel={() => navigate('/inventory')}
        />
      )}
    </SubPageContainer>
  );
}
