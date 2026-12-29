/**
 * InventoryListPage — Main Parts Inventory page orchestrator (/inventory).
 * Coordinates live summary cards with configurable visibility, search & filters,
 * list/category display toggle, CSV export, bulk upload navigation, category manager,
 * and server-side paginated material catalogue.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Download,
  FolderCog,
  FolderPlus,
  Package,
  Plus,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MaterialCategoryManagerModal } from '@/features/inventory/components/dialogs/MaterialCategoryManagerModal';
import { InventoryCategoryTree } from '@/features/inventory/components/InventoryCategoryTree';
import {
  MaterialListTable,
} from '@/features/inventory/components/MaterialListTable';
import { InventoryToolTabs } from '@/features/inventory/components/InventoryToolTabs';
import { RequestedToolsReviewTab } from '@/features/inventory/components/RequestedToolsReviewTab';
import { TechnicianInventoryPage } from '@/features/inventory/pages/TechnicianInventoryPage';
import {
  useAcceptToolIssueMutation,
  useApproveStockRequestMutation,
  useCollectStockRequestMutation,
  useDeleteMaterialMutation,
  useExportMaterialsMutation,
  useRejectStockRequestMutation,
  useRejectToolIssueMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  useInventorySummaryQuery,
  useMaterialCategoriesQuery,
  useMaterialsQuery,
  useStockRequestsQuery,
  useToolIssuesQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  EMPTY_INVENTORY_FILTERS,
  extractInventoryApiError,
  triggerBlobDownload,
  type InventoryFilterState,
} from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type { MaterialListItem, MaterialListParams } from '@/features/inventory/types/inventory.types';

export function InventoryListPage() {
  const { hasPermission } = useAuthStore();
  const technicianRequestView =
    hasPermission('inventory.requests.create') &&
    !hasPermission('inventory.requests.review');

  if (technicianRequestView) {
    return <TechnicianInventoryPage />;
  }

  return <AdminInventoryListPage />;
}

function AdminInventoryListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { hasPermission } = useAuthStore();

  const canCreateMaterial = hasPermission('inventory.materials.create');
  const canUpdateMaterial = hasPermission('inventory.materials.update');
  const canManageCategories = hasPermission('inventory.categories.manage');
  const canViewMaterials = hasPermission('inventory.materials.view');
  const canReviewRequests = hasPermission('inventory.requests.review');

  const [filters, setFilters] = useState<InventoryFilterState>(EMPTY_INVENTORY_FILTERS);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [categoryModalMode, setCategoryModalMode] = useState<'create' | 'manage' | null>(null);
  const requestedTabParam = searchParams.get('tab');
  const [adminTab, setAdminTab] = useState<'catalogue' | 'requested'>(
    requestedTabParam === 'requested' || requestedTabParam === 'requests' ? 'requested' : 'catalogue'
  );
  const [deleteMaterialTarget, setDeleteMaterialTarget] = useState<MaterialListItem | null>(null);

  useEffect(() => {
    if (!canReviewRequests) return;
    if (requestedTabParam === 'requested' || requestedTabParam === 'requests') {
      setAdminTab('requested');
    }
  }, [canReviewRequests, requestedTabParam]);

  const handleAdminTabChange = (id: string) => {
    const nextTab = id as 'catalogue' | 'requested';
    setAdminTab(nextTab);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'requested') {
          next.set('tab', 'requested');
        } else {
          next.delete('tab');
          next.delete('section');
        }
        return next;
      },
      { replace: true }
    );
  };

  const listParams: MaterialListParams = useMemo(() => {
    const params: MaterialListParams = { page, page_size: pageSize };
    if (filters.search.trim()) params.search = filters.search.trim();
    if (filters.category_id) params.category_id = filters.category_id;
    if (filters.material_type) params.material_type = filters.material_type;
    if (filters.inventory_type) params.inventory_type = filters.inventory_type;
    if (filters.is_active === 'true') params.is_active = true;
    if (filters.is_active === 'false') params.is_active = false;
    if (filters.is_critical === 'true') params.is_critical = true;
    if (filters.is_critical === 'false') params.is_critical = false;
    if (filters.is_hazardous === 'true') params.is_hazardous = true;
    if (filters.is_hazardous === 'false') params.is_hazardous = false;
    if (filters.stock_status) params.stock_status = filters.stock_status;
    return params;
  }, [filters, page, pageSize]);

  const materialsQuery = useMaterialsQuery(listParams, canViewMaterials);
  const analyticsMaterialsQuery = useMaterialsQuery(
    { page: 1, page_size: 200, is_active: true },
    canViewMaterials && canReviewRequests
  );
  const summaryQuery = useInventorySummaryQuery(canViewMaterials && canReviewRequests);
  const categoriesQuery = useMaterialCategoriesQuery({ page_size: 200 }, canViewMaterials);
  const requestedToolsQuery = useStockRequestsQuery({ page_size: 200 }, canReviewRequests);
  const toolIssuesQuery = useToolIssuesQuery({ page_size: 200 }, canReviewRequests);
  const approveMutation = useApproveStockRequestMutation();
  const rejectMutation = useRejectStockRequestMutation();
  const collectMutation = useCollectStockRequestMutation();
  const acceptIssueMutation = useAcceptToolIssueMutation();
  const rejectIssueMutation = useRejectToolIssueMutation();
  const exportMutation = useExportMaterialsMutation();
  const deleteMaterialMutation = useDeleteMaterialMutation();

  const categories = categoriesQuery.data?.items ?? [];
  const materials = materialsQuery.data?.items ?? [];
  const totalMaterials = materialsQuery.data?.total ?? 0;

  const hasActiveFilters = useMemo(
    () => Object.values(filters).some((v) => v !== ''),
    [filters]
  );
  const hasNonCategoryFilters = useMemo(
    () =>
      Object.entries(filters).some(([key, value]) => key !== 'category_id' && value !== ''),
    [filters]
  );

  const handleFilterChange = useCallback(
    <K extends keyof InventoryFilterState>(key: K, value: InventoryFilterState[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
      setPage(1);
    },
    []
  );

  const handleClearFilters = useCallback(() => {
    setFilters(EMPTY_INVENTORY_FILTERS);
    setPage(1);
  }, []);

  const handleRefresh = useCallback(() => {
    void materialsQuery.refetch();
    void categoriesQuery.refetch();
    if (canReviewRequests) void requestedToolsQuery.refetch();
  }, [materialsQuery, categoriesQuery, requestedToolsQuery, canReviewRequests]);

  const selectedCategoryName = filters.category_id
    ? categories.find((c) => c.id === filters.category_id)?.name
    : undefined;

  const handleAddRow = () => {
    if (filters.category_id) {
      navigate(`/inventory/new?category_id=${encodeURIComponent(filters.category_id)}`);
      return;
    }
    navigate('/inventory/new');
  };

  const handleConfirmDeleteMaterial = async () => {
    if (!deleteMaterialTarget) return;
    try {
      await deleteMaterialMutation.mutateAsync(deleteMaterialTarget.id);
      toast.success(`Material "${deleteMaterialTarget.material_name}" deleted.`);
      setDeleteMaterialTarget(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleExportCsv = async () => {
    try {
      const { page: _p, page_size: _ps, ...exportFilters } = listParams;
      void _p;
      void _ps;
      const blob = await exportMutation.mutateAsync(exportFilters);
      triggerBlobDownload(blob, 'parts-inventory-export.csv');
      toast.success('Parts Inventory CSV exported.');
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const isRefreshing = materialsQuery.isFetching && !materialsQuery.isLoading;

  const noCategoriesExist =
    !categoriesQuery.isLoading && !categoriesQuery.isError && categories.length === 0;

  return (
    <div className="space-y-5" data-testid="parts-inventory-page">
      {canReviewRequests && (
        <InventoryToolTabs
          tabs={[
            { id: 'catalogue', label: 'Catalogue' },
            { id: 'requested', label: 'Inventory Requests' },
          ]}
          activeId={adminTab}
          onChange={handleAdminTabChange}
        />
      )}

      {canReviewRequests && adminTab === 'requested' ? (
        <RequestedToolsReviewTab
          requests={requestedToolsQuery.data?.items ?? []}
          isLoading={requestedToolsQuery.isLoading}
          approvingId={approveMutation.isPending ? approveMutation.variables ?? null : null}
          collectingId={collectMutation.isPending ? collectMutation.variables ?? null : null}
          toolIssues={toolIssuesQuery.data?.items ?? []}
          toolIssuesLoading={toolIssuesQuery.isLoading}
          summary={summaryQuery.data}
          analyticsMaterials={analyticsMaterialsQuery.data?.items ?? []}
          analyticsLoading={summaryQuery.isLoading || analyticsMaterialsQuery.isLoading}
          acceptingIssueId={
            acceptIssueMutation.isPending ? acceptIssueMutation.variables?.issueId ?? null : null
          }
          rejectingIssueId={
            rejectIssueMutation.isPending ? rejectIssueMutation.variables?.issueId ?? null : null
          }
          onRefresh={() => void requestedToolsQuery.refetch()}
          onRefreshIssues={() => void toolIssuesQuery.refetch()}
          onApprove={(requestId) => {
            void approveMutation
              .mutateAsync(requestId)
              .then(() => toast.success('Request accepted. Stock quantity updated.'))
              .catch((err) => toast.error(extractInventoryApiError(err)));
          }}
          onReject={(requestId, remarks) => {
            void rejectMutation
              .mutateAsync({ requestId, reviewNote: remarks })
              .then(() => toast.success('Request rejected.'))
              .catch((err) => toast.error(extractInventoryApiError(err)));
          }}
          onCollect={(requestId) => {
            void collectMutation
              .mutateAsync(requestId)
              .then(() => toast.success('Return collected. Stock quantity updated.'))
              .catch((err) => toast.error(extractInventoryApiError(err)));
          }}
          onAcceptIssue={(issueId) => {
            void acceptIssueMutation
              .mutateAsync({ issueId })
              .then(() =>
                toast.success('Tool issue accepted. Defect quantity written off from stock.')
              )
              .catch((err) => toast.error(extractInventoryApiError(err)));
          }}
          onRejectIssue={(issueId, remarks) => {
            void rejectIssueMutation
              .mutateAsync({ issueId, reviewNote: remarks })
              .then(() => toast.success('Tool issue rejected.'))
              .catch((err) => toast.error(extractInventoryApiError(err)));
          }}
        />
      ) : (
        <>
      {/* 1. Page Header & Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Parts Inventory
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage materials, global stock balances, thresholds, and inventory categories.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleRefresh}
            isLoading={isRefreshing}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            data-testid="inventory-refresh-btn"
          >
            Refresh
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            isLoading={exportMutation.isPending}
            leftIcon={<Download className="h-3.5 w-3.5" />}
            data-testid="inventory-export-btn"
          >
            Export
          </Button>

          {canCreateMaterial && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigate('/inventory/import')}
              leftIcon={<Upload className="h-3.5 w-3.5" />}
              data-testid="inventory-bulk-upload-btn"
            >
              Bulk Upload
            </Button>
          )}

          {canManageCategories && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCategoryModalMode('manage')}
              leftIcon={<FolderCog className="h-3.5 w-3.5" />}
              data-testid="inventory-manage-categories-btn"
            >
              Manage Categories
            </Button>
          )}

          {canCreateMaterial && (
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => navigate('/inventory/new')}
              leftIcon={<Plus className="h-4 w-4" />}
              data-testid="inventory-add-material-btn"
            >
              Add New Material
            </Button>
          )}
        </div>
      </div>

      {/* 2. Error Banner */}
      {materialsQuery.isError && (
        <Alert type="error" title="Unable to load materials">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{extractInventoryApiError(materialsQuery.error)}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void materialsQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        </Alert>
      )}

      {/* 5. Dual-Pane Tree + Catalogue Content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Pane: Category & Tool Type Tree (scrolls inside the card) */}
        <div className="lg:col-span-3 xl:col-span-3 h-[600px] lg:h-[720px] sticky top-4">
          <InventoryCategoryTree
            categories={categories}
            isLoading={categoriesQuery.isLoading}
            selectedCategoryId={filters.category_id}
            totalMaterialsCount={!hasActiveFilters ? totalMaterials : undefined}
            canManageCategories={canManageCategories}
            onSelectAll={() => {
              setFilters((prev) => ({ ...prev, category_id: '', material_type: '' }));
              setPage(1);
            }}
            onSelectCategory={(categoryId) => {
              setFilters((prev) => ({
                ...prev,
                category_id: prev.category_id === categoryId ? '' : categoryId,
                material_type: '',
              }));
              setPage(1);
            }}
            onAddCategory={() => setCategoryModalMode('create')}
            onRefresh={handleRefresh}
            className="h-full"
          />
        </div>

        {/* Right Pane: Compact Header Bar + Materials Table */}
        <div className="lg:col-span-9 xl:col-span-9 space-y-3">
          {/* Compact Header Bar matching LocationLinkedAssetsTable */}
          <div className="flex flex-col gap-2.5 rounded-md border border-border bg-card px-4 py-3 shadow-card sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <Package className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <h3 className="truncate text-xs font-semibold text-foreground">
                {filters.category_id
                  ? categories.find((c) => c.id === filters.category_id)?.name ?? 'Category'
                  : 'All Materials'}
              </h3>
              <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
                {totalMaterials.toLocaleString()}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={filters.search}
                  onChange={(e) => handleFilterChange('search', e.target.value)}
                  placeholder="Search materials..."
                  aria-label="Search materials"
                  data-testid="inventory-search-input"
                  className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleRefresh}
                isLoading={isRefreshing}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                Refresh
              </Button>
              {canCreateMaterial && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleAddRow}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  data-testid="inventory-add-row-btn"
                >
                  Add Row
                </Button>
              )}
            </div>
          </div>
          {materialsQuery.isLoading ? (
            <div
              className="space-y-3 rounded-lg border border-border bg-card p-6 shadow-card"
              data-testid="inventory-list-loading"
            >
              <div className="h-8 animate-pulse rounded bg-muted/60" />
              <div className="h-12 animate-pulse rounded bg-muted/50" />
              <div className="h-12 animate-pulse rounded bg-muted/50" />
            </div>
          ) : noCategoriesExist && materials.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center shadow-card"
              data-testid="inventory-empty-no-categories"
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
                <FolderPlus className="h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold text-foreground">
                Create Material Categories First
              </h2>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                Materials must belong to an active category. Create at least one Material Category
                before registering your first spare part or consumable.
              </p>
              {canManageCategories && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  className="mt-4"
                  onClick={() => setCategoryModalMode('create')}
                  leftIcon={<FolderPlus className="h-4 w-4" />}
                  data-testid="empty-create-category-btn"
                >
                  Add Category
                </Button>
              )}
            </div>
          ) : materials.length === 0 ? (
            <div
              className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center shadow-card"
              data-testid="inventory-empty-no-materials"
            >
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                <Package className="h-6 w-6" />
              </div>
              <h2 className="text-base font-semibold text-foreground">
                {hasNonCategoryFilters
                  ? 'No materials match your filters'
                  : selectedCategoryName
                    ? `No materials in ${selectedCategoryName}`
                    : 'No materials yet'}
              </h2>
              <p className="mt-1 max-w-md text-sm text-muted-foreground">
                {hasNonCategoryFilters
                  ? 'Try adjusting or clearing your active search and filter criteria.'
                  : selectedCategoryName
                    ? 'Add a material directly to this category.'
                    : 'Add your first material or upload a CSV to start tracking global stock balances.'}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {hasNonCategoryFilters ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleClearFilters}>
                    Clear Filters
                  </Button>
                ) : (
                  canCreateMaterial && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={handleAddRow}
                      leftIcon={<Plus className="h-4 w-4" />}
                      data-testid="empty-add-material-btn"
                    >
                      {selectedCategoryName ? 'Add Row' : 'Add Material'}
                    </Button>
                  )
                )}
              </div>
            </div>
          ) : (
            <>
              <MaterialListTable
                items={materials}
                onOpenMaterial={(id) => {
                  const mat = materials.find((m) => m.id === id);
                  navigate(`/inventory/${encodeURIComponent(mat?.material_code || id)}`);
                }}
                page={page}
                pageSize={pageSize}
                total={totalMaterials}
                onPageChange={setPage}
                onPageSizeChange={(newSize) => {
                  setPageSize(newSize);
                  setPage(1);
                }}
                canEdit={canUpdateMaterial}
                canDelete={canUpdateMaterial}
                onEditMaterial={(mat) =>
                  navigate(`/inventory/${encodeURIComponent(mat.material_code)}/edit`)
                }
                onDeleteMaterial={setDeleteMaterialTarget}
              />
            </>
          )}
        </div>
      </div>

      {/* 6. Material Category Manager Modal */}
      <MaterialCategoryManagerModal
        isOpen={categoryModalMode !== null}
        mode={categoryModalMode ?? 'manage'}
        onClose={() => setCategoryModalMode(null)}
        canManageCategories={canManageCategories}
      />
      <ConfirmDialog
        isOpen={deleteMaterialTarget !== null}
        onClose={() => setDeleteMaterialTarget(null)}
        onConfirm={() => void handleConfirmDeleteMaterial()}
        variant="destructive"
        title={
          deleteMaterialTarget
            ? `Delete "${deleteMaterialTarget.material_name}"?`
            : 'Delete material?'
        }
        description="This permanently deletes the material and its stock, requests, and related records."
        confirmText="Delete"
        isLoading={deleteMaterialMutation.isPending}
        data-testid="confirm-material-delete-dialog"
      />
        </>
      )}
    </div>
  );
}
