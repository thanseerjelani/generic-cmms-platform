/**
 * Technician inventory: category tree request catalogue and return-tool tab.
 */

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Alert } from '@/components/feedback/Alert';
import { InventoryCategoryTree } from '@/features/inventory/components/InventoryCategoryTree';
import { InventoryToolTabs } from '@/features/inventory/components/InventoryToolTabs';
import { ReturnToolTab } from '@/features/inventory/components/ReturnToolTab';
import { ToolIssuesTab } from '@/features/inventory/components/ToolIssuesTab';
import { ToolReturnStatusTab } from '@/features/inventory/components/ToolReturnStatusTab';
import {
  ReportIssueModal,
  type ReportIssuePayload,
} from '@/features/inventory/components/dialogs/ReportIssueModal';
import { ReturnToolModal } from '@/features/inventory/components/dialogs/ReturnToolModal';
import { StockRequestModal } from '@/features/inventory/components/dialogs/StockRequestModal';
import { TechnicianInventoryRequestTable } from '@/features/inventory/components/TechnicianInventoryRequestTable';
import {
  useCreateStockRequestMutation,
  useReportToolIssueMutation,
  useReturnStockRequestMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  useMaterialCategoriesQuery,
  useMaterialsQuery,
  useStockRequestsQuery,
  useToolIssuesQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import { extractInventoryApiError } from '@/features/inventory/utils/inventory.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  MaterialListItem,
  MaterialListParams,
  StockRequest,
} from '@/features/inventory/types/inventory.types';

export function TechnicianInventoryPage() {
  const { hasPermission } = useAuthStore();
  const canViewMaterials = hasPermission('inventory.materials.view');
  const canRequest = hasPermission('inventory.requests.create');

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const tab: 'request' | 'return' | 'return-status' | 'issues' =
    tabParam === 'return' || tabParam === 'return-status' || tabParam === 'issues'
      ? tabParam
      : 'request';
  const setTab = (nextTab: 'request' | 'return' | 'return-status' | 'issues') => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextTab === 'request') {
          next.delete('tab');
        } else {
          next.set('tab', nextTab);
        }
        return next;
      },
      { replace: true }
    );
  };
  const [search, setSearch] = useState('');
  const [returnSearch, setReturnSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState<MaterialListItem | null>(null);
  const [returnTarget, setReturnTarget] = useState<StockRequest | null>(null);
  const [issueTarget, setIssueTarget] = useState<StockRequest | null>(null);

  const listParams: MaterialListParams = useMemo(() => {
    const params: MaterialListParams = { page, page_size: pageSize, is_active: true };
    if (search.trim()) params.search = search.trim();
    if (categoryId) params.category_id = categoryId;
    return params;
  }, [page, pageSize, search, categoryId]);

  const materialsQuery = useMaterialsQuery(listParams, canViewMaterials);
  const categoriesQuery = useMaterialCategoriesQuery({ page_size: 200 }, canViewMaterials);
  const pendingQuery = useStockRequestsQuery({ status: 'PENDING', page_size: 200 }, canRequest);
  const allRequestsQuery = useStockRequestsQuery({ page_size: 200 }, canRequest);
  const toolIssuesQuery = useToolIssuesQuery({ page_size: 200 }, canRequest);
  const createMutation = useCreateStockRequestMutation();
  const returnMutation = useReturnStockRequestMutation();
  const reportIssueMutation = useReportToolIssueMutation();

  const materials = materialsQuery.data?.items ?? [];
  const total = materialsQuery.data?.total ?? 0;
  const categories = categoriesQuery.data?.items ?? [];
  const pendingMaterialIds = useMemo(
    () => new Set((pendingQuery.data?.items ?? []).map((req) => req.material_id)),
    [pendingQuery.data]
  );
  const returnStatusCount = (allRequestsQuery.data?.items ?? []).filter(
    (req) => Number(req.pending_return_quantity ?? 0) > 0
  ).length;

  const handleSubmit = async (payload: { quantity: number; purpose_of_use: string }) => {
    if (!selected) return;
    try {
      await createMutation.mutateAsync({
        material_id: selected.id,
        quantity: payload.quantity,
        purpose_of_use: payload.purpose_of_use || null,
      });
      toast.success('Tool request submitted for admin approval.');
      setSelected(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleReturn = async (payload: { quantity: number; remarks: string }) => {
    if (!returnTarget) return;
    try {
      await returnMutation.mutateAsync({
        requestId: returnTarget.id,
        quantity: payload.quantity,
        remarks: payload.remarks || null,
      });
      toast.success('Return submitted. Stock updates after admin collection.');
      setReturnTarget(null);
      setTab('return-status');
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleReportIssue = async (payload: ReportIssuePayload) => {
    if (!issueTarget) return;
    try {
      await reportIssueMutation.mutateAsync({
        requestId: issueTarget.id,
        quantity: payload.quantity,
        category: payload.category,
        customCategory: payload.customCategory || null,
        description: payload.description || null,
        files: payload.files,
      });
      toast.success('Tool issue reported.');
      setIssueTarget(null);
      setTab('issues');
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  return (
    <div className="space-y-4" data-testid="technician-inventory-page">
      <InventoryToolTabs
        tabs={[
          { id: 'request', label: 'Request Tool' },
          { id: 'return', label: 'Return Tool' },
          { id: 'return-status', label: 'Tool Return Status', count: returnStatusCount },
          { id: 'issues', label: 'Tool Issues', count: toolIssuesQuery.data?.total },
        ]}
        activeId={tab}
        onChange={(id) => setTab(id as 'request' | 'return' | 'return-status' | 'issues')}
      />

      {tab === 'return-status' ? (
        <ToolReturnStatusTab
          requests={allRequestsQuery.data?.items ?? []}
          isLoading={allRequestsQuery.isLoading}
          onRefresh={() => void allRequestsQuery.refetch()}
        />
      ) : tab === 'issues' ? (
        <ToolIssuesTab
          issues={toolIssuesQuery.data?.items ?? []}
          isLoading={toolIssuesQuery.isLoading}
          onRefresh={() => void toolIssuesQuery.refetch()}
        />
      ) : tab === 'return' ? (
        <ReturnToolTab
          requests={allRequestsQuery.data?.items ?? []}
          isLoading={allRequestsQuery.isLoading}
          search={returnSearch}
          returningId={returnMutation.isPending ? returnMutation.variables?.requestId ?? null : null}
          onSearch={setReturnSearch}
          onRefresh={() => void allRequestsQuery.refetch()}
          onReturn={setReturnTarget}
          onReportIssue={setIssueTarget}
        />
      ) : (
        <>
          {materialsQuery.isError && (
            <Alert type="error" title="Unable to load inventory">
              {extractInventoryApiError(materialsQuery.error)}
            </Alert>
          )}

          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            <div className="h-[640px] lg:col-span-3">
              <InventoryCategoryTree
                categories={categories}
                isLoading={categoriesQuery.isLoading}
                selectedCategoryId={categoryId}
                totalMaterialsCount={categoryId ? undefined : total}
                canManageCategories={false}
                onSelectAll={() => {
                  setCategoryId('');
                  setPage(1);
                }}
                onSelectCategory={(id) => {
                  setCategoryId((prev) => (prev === id ? '' : id));
                  setPage(1);
                }}
                onRefresh={() => {
                  void categoriesQuery.refetch();
                  void materialsQuery.refetch();
                }}
                className="h-full"
              />
            </div>

            <div className="space-y-3 lg:col-span-9">
              <div className="flex flex-col gap-2 rounded-md border border-border bg-card px-4 py-3 shadow-card sm:flex-row sm:items-center sm:justify-between">
                <h2 className="text-sm font-semibold text-foreground">
                  {categoryId
                    ? categories.find((c) => c.id === categoryId)?.name ?? 'Category'
                    : 'All Tools'}
                </h2>
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search items..."
                  aria-label="Search tools"
                  data-testid="technician-inventory-search"
                  className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs sm:w-56"
                />
              </div>

              {materialsQuery.isLoading ? (
                <div className="space-y-3 rounded-lg border border-border bg-card p-6 shadow-card">
                  <div className="h-8 animate-pulse rounded bg-muted/60" />
                  <div className="h-12 animate-pulse rounded bg-muted/50" />
                </div>
              ) : materials.length === 0 ? (
                <div
                  className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center"
                  data-testid="technician-inventory-empty"
                >
                  <p className="text-sm text-muted-foreground">No tools available to request.</p>
                </div>
              ) : (
                <>
                  <TechnicianInventoryRequestTable
                    items={materials}
                    page={page}
                    pageSize={pageSize}
                    total={total}
                    pendingMaterialIds={pendingMaterialIds}
                    onRequest={setSelected}
                    onPageChange={setPage}
                    onPageSizeChange={(size) => {
                      setPageSize(size);
                      setPage(1);
                    }}
                  />
                </>
              )}
            </div>
          </div>
        </>
      )}

      <StockRequestModal
        material={selected}
        isSubmitting={createMutation.isPending}
        onClose={() => setSelected(null)}
        onSubmit={(payload) => void handleSubmit(payload)}
      />
      <ReturnToolModal
        request={returnTarget}
        isSubmitting={returnMutation.isPending}
        onClose={() => setReturnTarget(null)}
        onSubmit={(payload) => void handleReturn(payload)}
      />
      <ReportIssueModal
        request={issueTarget}
        isSubmitting={reportIssueMutation.isPending}
        onClose={() => setIssueTarget(null)}
        onSubmit={(payload) => void handleReportIssue(payload)}
      />
    </div>
  );
}
