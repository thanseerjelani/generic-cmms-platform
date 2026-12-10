/**
 * AssetDetailPage — Page orchestrator for comprehensive Asset Master Details (/assets/:assetId).
 * Coordinates:
 * - SubPageContainer layout with standard right-to-left animation and Back navigation
 * - Asset Detail Header with operational status, level, category, and action toolbar
 * - Structured Overview sections, Chronological Status History, and Recursive Hierarchy
 * - Permission-aware Change Status and Individual Archive workflows with dependency handling
 */

import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Boxes,
  History,
  Network,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { AssetDetailHeader } from '@/features/assets/components/details/AssetDetailHeader';
import { Asset3DPreviewCard } from '@/features/assets/components/details/Asset3DPreviewCard';
import { AssetHierarchyCard } from '@/features/assets/components/details/AssetHierarchyCard';
import { AssetOverviewCards } from '@/features/assets/components/details/AssetOverviewCards';
import { AssetStatusHistoryCard } from '@/features/assets/components/details/AssetStatusHistoryCard';
import { ChangeStatusModal } from '@/features/assets/components/dialogs/ChangeStatusModal';
import {
  useAssetDetailQuery,
  useAssetHierarchyQuery,
  useAssetStatusHistoryQuery,
} from '@/features/assets/hooks/useAssetDetailQuery';
import {
  useArchiveAssetMutation,
  useChangeAssetStatusMutation,
} from '@/features/assets/hooks/useAssetMutations';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { AssetStatus } from '@/features/assets/types/asset.types';

type DetailTabKey = 'overview' | 'history' | 'hierarchy';

export function AssetDetailPage() {
  const { assetId } = useParams<{ assetId: string }>();
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();
  const canUpdateAsset = hasPermission('assets.update');

  const [activeTab, setActiveTab] = useState<DetailTabKey>('overview');
  const [changeStatusOpen, setChangeStatusOpen] = useState(false);
  const [archiveDialogOpen, setArchiveDialogOpen] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);

  const detailQuery = useAssetDetailQuery(assetId);
  const asset = detailQuery.data;
  const resolvedAssetId = asset?.id;
  const hierarchyQuery = useAssetHierarchyQuery(resolvedAssetId, Boolean(resolvedAssetId));
  const statusHistoryQuery = useAssetStatusHistoryQuery(resolvedAssetId, Boolean(resolvedAssetId));

  const changeStatusMutation = useChangeAssetStatusMutation();
  const archiveMutation = useArchiveAssetMutation();

  const handleChangeStatusSubmit = async (newStatus: AssetStatus, reason: string | null) => {
    if (!resolvedAssetId) return;
    await changeStatusMutation.mutateAsync({
      assetId: resolvedAssetId,
      payload: { new_status: newStatus, reason },
    });
    toast.success(`Operational status transitioned to ${newStatus}.`);
  };

  const handleConfirmArchive = async () => {
    if (!resolvedAssetId || !asset) return;
    setArchiveError(null);
    try {
      await archiveMutation.mutateAsync(resolvedAssetId);
      toast.success(`Asset ${asset.asset_code} archived successfully.`);
      setArchiveDialogOpen(false);
    } catch (err) {
      const msg = extractApiErrorMessage(err);
      setArchiveError(msg);
      toast.error(msg);
    }
  };

  return (
    <SubPageContainer
      data-testid="asset-detail-page"
      className="w-full"
      header={{
        backTo: '/assets',
        backLabel: 'Back to Asset Master',
        backTestId: 'back-to-assets-btn',
        className: 'pb-3',
      }}
    >
      {/* ── Loading Skeleton ────────────────────────────────────────────────── */}
      {detailQuery.isLoading && (
        <div
          className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
          data-testid="asset-detail-loading"
        >
          <div className="h-6 w-48 animate-pulse rounded bg-muted/70" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="h-12 animate-pulse rounded bg-muted/70" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
            <div className="h-12 animate-pulse rounded bg-muted/70" />
          </div>
          <div className="h-40 animate-pulse rounded bg-muted/70" />
        </div>
      )}

      {/* ── Error / Scope Restricted / Not Found ────────────────────────────── */}
      {detailQuery.isError && (
        <div
          className="space-y-4 rounded-lg border border-border bg-card p-6 shadow-card"
          data-testid="asset-detail-error"
        >
          <Alert type="error" title="Unable to load asset">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{extractApiErrorMessage(detailQuery.error)}</span>
            </div>
          </Alert>
          <div className="pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void detailQuery.refetch()}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Retry
            </Button>
          </div>
        </div>
      )}

      {/* ── Loaded Asset Record ────────────────────────────────────────────── */}
      {asset && (
        <div className="space-y-5">
          {/* Header & Quick Telemetry Toolbar */}
          <AssetDetailHeader
            asset={asset}
            canUpdateAsset={canUpdateAsset}
            onEdit={() => navigate(`/assets/${encodeURIComponent(asset.asset_code)}/edit`)}
            onChangeStatus={() => setChangeStatusOpen(true)}
            onArchive={() => {
              setArchiveError(null);
              setArchiveDialogOpen(true);
            }}
            isArchiving={archiveMutation.isPending}
          />

          {/* Archived Warning Banner if is_archived = true */}
          {asset.is_archived && (
            <div
              className="flex items-start gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200 shadow-sm"
              data-testid="asset-archived-banner"
            >
              <div className="space-y-0.5 text-xs">
                <span className="font-bold">Asset Archived</span>
                <p className="text-muted-foreground">
                  This asset is archived. Operational history and hierarchy references are preserved.
                </p>
              </div>
            </div>
          )}

          {archiveError && (
            <Alert type="error" title="Could not archive asset" data-testid="archive-error-alert">
              {archiveError}
            </Alert>
          )}

          {/* ── Split Workspace: Left Tabs + Bento Cards | Right Sticky 3D Preview ── */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 space-y-4 min-w-0">
              {/* Tab Navigation Controls */}
              <div
                role="tablist"
                aria-label="Asset detail views"
                className="grid grid-cols-3 rounded-lg border border-border bg-muted/40 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'overview'}
                  onClick={() => setActiveTab('overview')}
                  data-testid="tab-detail-overview"
                  className={`inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-all ${
                    activeTab === 'overview'
                      ? 'border border-border/80 bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Overview & Specs</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'history'}
                  onClick={() => setActiveTab('history')}
                  data-testid="tab-detail-history"
                  className={`inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-all ${
                    activeTab === 'history'
                      ? 'border border-border/80 bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Status History</span>
                  {statusHistoryQuery.data && (
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      ({statusHistoryQuery.data.total})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'hierarchy'}
                  onClick={() => setActiveTab('hierarchy')}
                  data-testid="tab-detail-hierarchy"
                  className={`inline-flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium transition-all ${
                    activeTab === 'hierarchy'
                      ? 'border border-border/80 bg-card text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Network className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hierarchy & Children</span>
                  {asset.children?.length > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                      ({asset.children.length})
                    </span>
                  )}
                </button>
              </div>

              {/* Active Tab Content */}
              {activeTab === 'overview' && <AssetOverviewCards asset={asset} />}

              {activeTab === 'history' && (
                <AssetStatusHistoryCard
                  items={statusHistoryQuery.data?.items ?? []}
                  total={statusHistoryQuery.data?.total ?? 0}
                  isLoading={statusHistoryQuery.isLoading}
                  isError={statusHistoryQuery.isError}
                  error={statusHistoryQuery.error}
                  onRetry={() => void statusHistoryQuery.refetch()}
                  currentStatus={asset.status}
                />
              )}

              {activeTab === 'hierarchy' && (
                <AssetHierarchyCard
                  currentAsset={asset}
                  ancestry={hierarchyQuery.data?.ancestry ?? []}
                  descendants={hierarchyQuery.data?.descendants ?? []}
                  isLoading={hierarchyQuery.isLoading}
                  isError={hierarchyQuery.isError}
                  error={hierarchyQuery.error}
                  onRetry={() => void hierarchyQuery.refetch()}
                />
              )}
            </div>

            {/* Right Sticky 3D Preview Panel */}
            <div className="lg:col-span-4 lg:sticky lg:top-4">
              <Asset3DPreviewCard asset={asset} />
            </div>
          </div>

          {/* Change Operational Status Dialog */}
          <ChangeStatusModal
            isOpen={changeStatusOpen}
            onClose={() => setChangeStatusOpen(false)}
            asset={asset}
            isSubmitting={changeStatusMutation.isPending}
            onSubmit={handleChangeStatusSubmit}
          />

          {/* Individual Archive Confirm Dialog */}
          <ConfirmDialog
            isOpen={archiveDialogOpen}
            onClose={() => {
              if (!archiveMutation.isPending) setArchiveDialogOpen(false);
            }}
            onConfirm={handleConfirmArchive}
            title="Archive Asset"
            variant="destructive"
            confirmText={archiveMutation.isPending ? 'Archiving...' : 'Archive Asset'}
            cancelText="Cancel"
            data-testid="archive-asset-confirm-dialog"
          >
            <div className="space-y-3 text-xs text-foreground">
              <p>
                Are you sure you want to archive <strong>{asset.name}</strong> (
                <span className="font-mono">{asset.asset_code}</span>)?
              </p>
              <p className="rounded-md border border-border bg-muted/40 p-2.5 text-muted-foreground">
                Archiving removes this record from current active asset listings. Operational
                status, historical telemetry, and relationships are preserved.
              </p>
              <p className="text-destructive font-medium">
                Note: Archiving will be rejected by the backend if active child assets are attached.
              </p>
            </div>
          </ConfirmDialog>
        </div>
      )}
    </SubPageContainer>
  );
}
