/**
 * AssetEditPage — Orchestrator for single-page Asset editing (/assets/:assetId/edit).
 * Enforces loading, not-found/scope-restricted, and archived states, and coordinates
 * dedicated backend endpoints (PATCH, status transition, parent hierarchy, physical relocation).
 */

import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, ShieldAlert } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { AssetForm } from '@/features/assets/components/form/AssetForm';
import {
  useAssetDetailQuery,
  useAssetHierarchyQuery,
} from '@/features/assets/hooks/useAssetDetailQuery';
import { useSaveAssetEditMutation } from '@/features/assets/hooks/useAssetMutations';
import {
  buildEditAssetOperations,
  type AssetFormValues,
} from '@/features/assets/schemas/asset-form.schema';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import { toast } from '@/store/toast.store';

export function AssetEditPage() {
  const { assetId } = useParams<{ assetId: string }>();
  const navigate = useNavigate();

  const detailQuery = useAssetDetailQuery(assetId);
  const hierarchyQuery = useAssetHierarchyQuery(assetId, Boolean(detailQuery.data));
  const saveMutation = useSaveAssetEditMutation();

  const [submitError, setSubmitError] = useState<string | null>(null);

  const disallowedParentIds = useMemo(() => {
    const ids = new Set<string>();
    if (assetId) ids.add(assetId);
    for (const node of hierarchyQuery.data?.descendants ?? []) {
      ids.add(node.id);
    }
    return ids;
  }, [assetId, hierarchyQuery.data?.descendants]);

  const handleSaveSubmit = async (values: AssetFormValues) => {
    if (!detailQuery.data || !assetId) return;
    setSubmitError(null);

    const operations = buildEditAssetOperations(values, detailQuery.data);
    try {
      const result = await saveMutation.mutateAsync({ assetId, operations });
      if (result.didMutate) {
        toast.success(`Saved changes to ${result.asset.asset_code}.`);
      } else {
        toast.info('No changes detected.');
      }
    } catch (err) {
      setSubmitError(extractApiErrorMessage(err));
    }
  };

  return (
    <SubPageContainer
      data-testid="asset-edit-page"
      className="w-full"
      header={{
        backTo: '/assets',
        backLabel: 'Back to Asset Master',
        backTestId: 'back-to-assets-btn',
        title: detailQuery.data ? `Edit Asset: ${detailQuery.data.name}` : 'Edit Asset',
        subtitle: 'Update asset classification, operational status, hierarchy, and specifications',
      }}
    >
      {/* Loading Skeleton */}
      {detailQuery.isLoading && (
        <div
          className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
          data-testid="asset-edit-loading"
        >
          <div className="h-6 w-48 animate-pulse rounded bg-muted/70" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="h-10 animate-pulse rounded bg-muted/70" />
            <div className="h-10 animate-pulse rounded bg-muted/70" />
            <div className="h-10 animate-pulse rounded bg-muted/70" />
            <div className="h-10 animate-pulse rounded bg-muted/70" />
          </div>
        </div>
      )}

      {/* Not Found / Inaccessible Location Scope / Error */}
      {detailQuery.isError && (
        <div
          className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
          data-testid="asset-edit-error"
        >
          <Alert type="error" title="Unable to load asset">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{extractApiErrorMessage(detailQuery.error)}</span>
            </div>
          </Alert>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => navigate('/assets')}>
              Return to Asset Master
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void detailQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* Archived Asset Guard */}
      {detailQuery.data?.is_archived && (
        <div
          className="space-y-4 rounded-lg border border-warning/40 bg-card p-6 shadow-card"
          data-testid="asset-edit-archived-guard"
        >
          <Alert type="warning" title="Archived asset cannot be edited">
            <div className="flex items-start gap-2">
              <Archive className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Asset <code className="font-mono">{detailQuery.data.asset_code}</code> is archived.
                Archived records are read-only and cannot be modified.
              </span>
            </div>
          </Alert>
          <Button type="button" variant="outline" size="sm" onClick={() => navigate('/assets')}>
            Return to Asset Master
          </Button>
        </div>
      )}

      {/* Active Edit Form */}
      {detailQuery.data && !detailQuery.data.is_archived && (
        <AssetForm
          mode="edit"
          initialAsset={detailQuery.data}
          disallowedParentIds={disallowedParentIds}
          isSubmitting={saveMutation.isPending}
          submitError={submitError}
          onSubmitForm={handleSaveSubmit}
          onCancel={() => navigate('/assets')}
        />
      )}
    </SubPageContainer>
  );
}
