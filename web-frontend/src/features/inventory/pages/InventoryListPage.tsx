/**
 * InventoryListPage — Main Parts Inventory page orchestrator (/inventory).
 * Coordinates live summary cards with configurable visibility, search & filters,
 * list/category display toggle, CSV export, bulk upload navigation, category manager,
 * and server-side paginated material catalogue.
 */

import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  FolderCog,
  FolderPlus,
  LayoutGrid,
  List,
  Package,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { MaterialCategoryManagerModal } from '@/features/inventory/components/dialogs/MaterialCategoryManagerModal';
import { InventoryFiltersBar } from '@/features/inventory/components/InventoryFiltersBar';
import { InventorySummaryCards } from '@/features/inventory/components/InventorySummaryCards';
import {
  InventoryPaginationBar,
  MaterialCategoryView,
  MaterialListTable,
} from '@/features/inventory/components/MaterialListTable';
import { useExportMaterialsMutation } from '@/features/inventory/hooks/useInventoryMutations';
import {
  useInventorySummaryQuery,
  useMaterialCategoriesQuery,
  useMaterialsQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  DEFAULT_VISIBLE_INVENTORY_CARDS,
  EMPTY_INVENTORY_FILTERS,
  INVENTORY_SUMMARY_CARD_DEFINITIONS,
  extractInventoryApiError,
  loadVisibleSummaryCards,
  saveVisibleSummaryCards,
  triggerBlobDownload,
  type InventoryFilterState,
} from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  InventorySummaryCardId,
  InventoryViewMode,
  MaterialListParams,
} from '@/features/inventory/types/inventory.types';

export function InventoryListPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuthStore();

  const canCreateMaterial = hasPermission('inventory.materials.create');
  const canManageCategories = hasPermission('inventory.categories.manage');
  const canViewMaterials = hasPermission('inventory.materials.view');

  const [filters, setFilters] = useState<InventoryFilterState>(EMPTY_INVENTORY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [viewMode, setViewMode] = useState<InventoryViewMode>('list');
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [visibleCards, setVisibleCards] = useState<InventorySummaryCardId[]>(() =>
    loadVisibleSummaryCards()
  );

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

  const summaryQuery = useInventorySummaryQuery(canViewMaterials);
  const materialsQuery = useMaterialsQuery(listParams, canViewMaterials);
  const categoriesQuery = useMaterialCategoriesQuery({ page_size: 200 }, canViewMaterials);
  const exportMutation = useExportMaterialsMutation();

  const categories = categoriesQuery.data?.items ?? [];
  const materials = materialsQuery.data?.items ?? [];
  const totalMaterials = materialsQuery.data?.total ?? 0;

  const hasActiveFilters = useMemo(
    () => Object.values(filters).some((v) => v !== ''),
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

  const handleToggleSummaryCard = useCallback((cardId: InventorySummaryCardId) => {
    setVisibleCards((prev) => {
      const next = prev.includes(cardId)
        ? prev.length <= 1
          ? prev
          : prev.filter((id) => id !== cardId)
        : [...prev, cardId];
      saveVisibleSummaryCards(next);
      return next;
    });
  }, []);

  const handleResetSummaryCards = useCallback(() => {
    const next = [...DEFAULT_VISIBLE_INVENTORY_CARDS];
    setVisibleCards(next);
    saveVisibleSummaryCards(next);
  }, []);

  const handleShowAllSummaryCards = useCallback(() => {
    const next = INVENTORY_SUMMARY_CARD_DEFINITIONS.map((c) => c.id);
    setVisibleCards(next);
    saveVisibleSummaryCards(next);
  }, []);

  const activeSummaryCardId = useMemo<InventorySummaryCardId | null>(() => {
    if (filters.stock_status === 'OUT_OF_STOCK') return 'out_of_stock_materials';
    if (filters.stock_status === 'LOW_STOCK') return 'low_stock_materials';
    if (filters.stock_status === 'BELOW_MINIMUM') return 'below_minimum_materials';
    if (filters.stock_status === 'HEALTHY') return 'healthy_materials';
    if (filters.stock_status === 'OVER_MAXIMUM') return 'over_maximum_materials';
    if (filters.is_critical === 'true') return 'critical_materials';
    if (filters.is_hazardous === 'true') return 'hazardous_materials';
    if (filters.is_active === 'true') return 'active_materials';
    if (filters.is_active === 'false') return 'inactive_materials';
    return null;
  }, [filters]);

  const handleSummaryCardClick = useCallback(
    (cardId: InventorySummaryCardId) => {
      if (
        cardId === 'total_categories' ||
        cardId === 'active_categories' ||
        cardId === 'inactive_categories'
      ) {
        setCategoryModalOpen(true);
        return;
      }
      setPage(1);
      if (cardId === 'total_materials') {
        setFilters(EMPTY_INVENTORY_FILTERS);
        return;
      }
      const resetBase: InventoryFilterState = { ...EMPTY_INVENTORY_FILTERS };
      switch (cardId) {
        case 'active_materials':
          resetBase.is_active = filters.is_active === 'true' ? '' : 'true';
          break;
        case 'inactive_materials':
          resetBase.is_active = filters.is_active === 'false' ? '' : 'false';
          break;
        case 'critical_materials':
          resetBase.is_critical = filters.is_critical === 'true' ? '' : 'true';
          break;
        case 'hazardous_materials':
          resetBase.is_hazardous = filters.is_hazardous === 'true' ? '' : 'true';
          break;
        case 'out_of_stock_materials':
          resetBase.stock_status =
            filters.stock_status === 'OUT_OF_STOCK' ? '' : 'OUT_OF_STOCK';
          break;
        case 'low_stock_materials':
          resetBase.stock_status = filters.stock_status === 'LOW_STOCK' ? '' : 'LOW_STOCK';
          break;
        case 'below_minimum_materials':
          resetBase.stock_status =
            filters.stock_status === 'BELOW_MINIMUM' ? '' : 'BELOW_MINIMUM';
          break;
        case 'healthy_materials':
          resetBase.stock_status = filters.stock_status === 'HEALTHY' ? '' : 'HEALTHY';
          break;
        case 'over_maximum_materials':
          resetBase.stock_status =
            filters.stock_status === 'OVER_MAXIMUM' ? '' : 'OVER_MAXIMUM';
          break;
        default:
          break;
      }
      setFilters(resetBase);
    },
    [filters]
  );

  const handleRefresh = useCallback(() => {
    void summaryQuery.refetch();
    void materialsQuery.refetch();
    void categoriesQuery.refetch();
  }, [summaryQuery, materialsQuery, categoriesQuery]);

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

  const isRefreshing =
    (materialsQuery.isFetching && !materialsQuery.isLoading) ||
    (summaryQuery.isFetching && !summaryQuery.isLoading);

  const noCategoriesExist =
    !categoriesQuery.isLoading && !categoriesQuery.isError && categories.length === 0;

  return (
    <div className="space-y-5" data-testid="parts-inventory-page">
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

          <div
            className="inline-flex rounded-md border border-border bg-card p-0.5"
            role="group"
            aria-label="Catalogue display mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              data-testid="view-mode-list-btn"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'list'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
            <button
              type="button"
              onClick={() => setViewMode('category')}
              aria-pressed={viewMode === 'category'}
              data-testid="view-mode-category-btn"
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                viewMode === 'category'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              By Category
            </button>
          </div>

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
              onClick={() => setCategoryModalOpen(true)}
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

      {/* 2. Summary Cards */}
      <InventorySummaryCards
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
        isError={summaryQuery.isError}
        error={summaryQuery.error}
        onRetry={() => void summaryQuery.refetch()}
        visibleCards={visibleCards}
        onToggleCard={handleToggleSummaryCard}
        onResetCards={handleResetSummaryCards}
        onShowAllCards={handleShowAllSummaryCards}
        activeCardId={activeSummaryCardId}
        onCardClick={handleSummaryCardClick}
      />

      {/* 3. Search & Filters */}
      <InventoryFiltersBar
        filters={filters}
        categories={categories}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen((prev) => !prev)}
        onChangeFilter={handleFilterChange}
        onClearFilters={handleClearFilters}
      />

      {/* 4. Error Banner */}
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

      {/* 5. Empty States or Catalogue Content */}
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
              onClick={() => setCategoryModalOpen(true)}
              leftIcon={<FolderPlus className="h-4 w-4" />}
              data-testid="empty-create-category-btn"
            >
              Manage Categories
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
            {hasActiveFilters ? 'No materials match your filters' : 'No materials yet'}
          </h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">
            {hasActiveFilters
              ? 'Try adjusting or clearing your active search and filter criteria.'
              : 'Add your first material or upload a CSV to start tracking global stock balances.'}
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilters ? (
              <Button type="button" variant="outline" size="sm" onClick={handleClearFilters}>
                Clear Filters
              </Button>
            ) : (
              canCreateMaterial && (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => navigate('/inventory/new')}
                  leftIcon={<Plus className="h-4 w-4" />}
                  data-testid="empty-add-material-btn"
                >
                  Add Material
                </Button>
              )
            )}
          </div>
        </div>
      ) : (
        <>
          {viewMode === 'list' ? (
            <MaterialListTable
              items={materials}
              onOpenMaterial={(id) => navigate(`/inventory/${id}`)}
            />
          ) : (
            <MaterialCategoryView
              items={materials}
              onOpenMaterial={(id) => navigate(`/inventory/${id}`)}
            />
          )}

          <InventoryPaginationBar
            page={page}
            pageSize={pageSize}
            total={totalMaterials}
            onPageChange={setPage}
            onPageSizeChange={(newSize) => {
              setPageSize(newSize);
              setPage(1);
            }}
          />
        </>
      )}

      {/* 6. Material Category Manager Modal */}
      <MaterialCategoryManagerModal
        isOpen={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        canManageCategories={canManageCategories}
      />
    </div>
  );
}
