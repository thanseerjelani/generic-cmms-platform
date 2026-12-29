import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  SortableTableHeader,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { PagePillTabs } from '@/components/ui/PillNav';
import { InventoryAnalyticsTab } from '@/features/inventory/components/InventoryAnalyticsTab';
import { ToolIssuesTab } from '@/features/inventory/components/ToolIssuesTab';
import { InventoryPaginationBar } from '@/features/inventory/components/MaterialListTable';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type {
  InventorySummary,
  MaterialListItem,
  StockRequest,
  StockRequestStatus,
  ToolIssue,
} from '@/features/inventory/types/inventory.types';

const STATUS_LABEL: Record<StockRequestStatus, string> = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  RETURNED: 'RETURNED',
};

function statusBadge(status: StockRequestStatus): string {
  if (status === 'APPROVED') return 'bg-emerald-50 text-emerald-700';
  if (status === 'REJECTED') return 'bg-red-50 text-red-700';
  if (status === 'RETURNED') return 'bg-sky-50 text-sky-700';
  return 'bg-amber-50 text-amber-700';
}

export interface RequestedToolsReviewTabProps {
  requests: StockRequest[];
  isLoading: boolean;
  approvingId: string | null;
  collectingId: string | null;
  toolIssues?: ToolIssue[];
  toolIssuesLoading?: boolean;
  acceptingIssueId?: string | null;
  rejectingIssueId?: string | null;
  summary?: InventorySummary;
  analyticsMaterials?: MaterialListItem[];
  analyticsLoading?: boolean;
  onRefresh: () => void;
  onApprove: (requestId: string) => void;
  onReject: (requestId: string, remarks: string) => void;
  onCollect: (requestId: string) => void;
  onAcceptIssue?: (issueId: string) => void;
  onRejectIssue?: (issueId: string, remarks: string) => void;
  onRefreshIssues?: () => void;
}

export function RequestedToolsReviewTab({
  requests,
  isLoading,
  approvingId,
  collectingId,
  toolIssues = [],
  toolIssuesLoading = false,
  acceptingIssueId = null,
  rejectingIssueId = null,
  summary,
  analyticsMaterials = [],
  analyticsLoading = false,
  onRefresh,
  onApprove,
  onReject,
  onCollect,
  onAcceptIssue,
  onRejectIssue,
  onRefreshIssues,
}: RequestedToolsReviewTabProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const sectionParam = searchParams.get('section');
  const [tab, setTab] = useState(
    sectionParam === 'returns' || sectionParam === 'issues' || sectionParam === 'analytics'
      ? sectionParam
      : 'requests'
  );

  useEffect(() => {
    if (sectionParam === 'returns' || sectionParam === 'issues' || sectionParam === 'analytics') {
      setTab(sectionParam);
    } else if (!sectionParam) {
      setTab('requests');
    }
  }, [sectionParam]);

  const handleSectionChange = (id: string) => {
    setTab(id);
    setPage(1);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'requested');
        if (id === 'requests') {
          next.delete('section');
        } else {
          next.set('section', id);
        }
        return next;
      },
      { replace: true }
    );
  };
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [approveTarget, setApproveTarget] = useState<StockRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StockRequest | null>(null);
  const [collectTarget, setCollectTarget] = useState<StockRequest | null>(null);
  const [remarks, setRemarks] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const remarksReady = remarks.trim().length > 0;

  const pendingCount = requests.filter((req) => req.status === 'PENDING').length;
  const returnCount = requests.filter((req) => Number(req.pending_return_quantity ?? 0) > 0).length;
  const issueCount = toolIssues.filter((issue) => issue.status === 'PENDING').length;

  const filtered = useMemo(() => {
    return requests.filter((req) => {
      const pendingReturn = Number(req.pending_return_quantity ?? 0) > 0;
      const hasReturn = Number(req.returned_quantity ?? 0) > 0 || req.status === 'RETURNED';
      if (tab === 'returns' && !hasReturn) return false;
      if (tab === 'returns' && typeFilter === 'PENDING' && !pendingReturn) return false;
      if (tab === 'returns' && typeFilter === 'COLLECTED' && pendingReturn) return false;
      if (tab !== 'returns' && typeFilter && req.status !== typeFilter) return false;
      const dateValue = (tab === 'returns' ? req.returned_at || req.created_at : req.created_at).slice(0, 10);
      if (startDate && dateValue < startDate) return false;
      if (endDate && dateValue > endDate) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        req.material_name.toLowerCase().includes(q) ||
        req.material_code.toLowerCase().includes(q) ||
        req.requested_by_name.toLowerCase().includes(q) ||
        (req.returned_by_name || '').toLowerCase().includes(q) ||
        (req.collected_by_name || '').toLowerCase().includes(q)
      );
    });
  }, [requests, tab, typeFilter, startDate, endDate, search]);

  const sorted = useMemo(
    () =>
      sortTableItems(filtered, sortField, sortDir, {
        material_name: (req) => req.material_name,
        material_code: (req) => req.material_code,
        purpose_of_use: (req) => req.purpose_of_use,
        quantity: (req) => Number(req.quantity),
        returned_quantity: (req) =>
          Number(req.pending_return_quantity ?? 0) > 0
            ? Number(req.pending_return_quantity)
            : Number(req.returned_quantity),
        status: (req) => {
          if (tab === 'returns') {
            if (Number(req.pending_return_quantity ?? 0) > 0) return 'PENDING';
            return 'COLLECTED';
          }
          return req.status;
        },
        requested_by_name: (req) => req.requested_by_name,
        reviewed_by_name: (req) => req.reviewed_by_name,
        returned_by_name: (req) => req.returned_by_name || req.requested_by_name,
        collected_by_name: (req) => req.collected_by_name,
        created_at: (req) => req.created_at,
        reviewed_at: (req) => req.reviewed_at,
        returned_at: (req) => req.returned_at,
        collected_at: (req) => req.collected_at,
        review_note: (req) => req.review_note,
        return_note: (req) => req.return_note,
      }),
    [filtered, sortField, sortDir, tab]
  );

  const pageItems = sorted.slice((page - 1) * pageSize, page * pageSize);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
    setPage(1);
  };

  const clearFilters = () => {
    setStartDate('');
    setEndDate('');
    setTypeFilter('');
    setSearch('');
    setPage(1);
  };

  return (
    <div className="space-y-4" data-testid="requested-tools-tab">
      <div data-testid="inventory-tool-tabs">
        <PagePillTabs
          ariaLabel="Inventory request sections"
          activeId={tab}
          onChange={handleSectionChange}
          items={[
            {
              id: 'requests',
              label: pendingCount > 0 ? `Inventory Requests (${pendingCount})` : 'Inventory Requests',
              ariaLabel: 'Inventory Requests',
            },
            {
              id: 'returns',
              label: returnCount > 0 ? `Return Requests (${returnCount})` : 'Return Requests',
              ariaLabel: 'Return Requests',
            },
            {
              id: 'issues',
              label: issueCount > 0 ? `Tools Issues (${issueCount})` : 'Tools Issues',
              ariaLabel: 'Tools Issues',
            },
            {
              id: 'analytics',
              label: 'Inventory Analytics',
              ariaLabel: 'Inventory Analytics',
            },
          ]}
        />
        <div className="sr-only" aria-hidden="true">
          {[
            { id: 'requests', label: 'Inventory Requests', count: pendingCount },
            { id: 'returns', label: 'Return Requests', count: returnCount },
            { id: 'issues', label: 'Tools Issues', count: issueCount },
            { id: 'analytics', label: 'Inventory Analytics' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              tabIndex={-1}
              data-testid={`inventory-tab-${item.id}`}
              onClick={() => {
                handleSectionChange(item.id);
              }}
            >
              {item.label}
              {'count' in item && item.count ? (
                <span data-testid={`inventory-tab-count-${item.id}`}>{item.count}</span>
              ) : null}
            </button>
          ))}
        </div>
      </div>

      {tab === 'issues' ? (
        <ToolIssuesTab
          issues={toolIssues}
          isLoading={toolIssuesLoading}
          canReview
          acceptingId={acceptingIssueId}
          rejectingId={rejectingIssueId}
          onAccept={(issueId) => onAcceptIssue?.(issueId)}
          onReject={(issueId, remarks) => onRejectIssue?.(issueId, remarks)}
          onRefresh={onRefreshIssues}
        />
      ) : tab === 'analytics' ? (
        <InventoryAnalyticsTab
          summary={summary}
          materials={analyticsMaterials}
          requests={requests}
          toolIssues={toolIssues}
          isLoading={analyticsLoading || isLoading || toolIssuesLoading}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 rounded-lg border border-border bg-card p-4 shadow-card md:grid-cols-4">
            <label className="text-xs font-medium text-muted-foreground">
              Date Range
              <div className="mt-1 flex gap-2">
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  aria-label="Start date"
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                />
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  aria-label="End date"
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                />
              </div>
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Type
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                aria-label="Request status"
                className="mt-1 h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="">All Types</option>
                {tab === 'returns' ? (
                  <>
                    <option value="PENDING">Pending</option>
                    <option value="COLLECTED">Collected</option>
                  </>
                ) : (
                  <>
                    <option value="PENDING">Pending</option>
                    <option value="APPROVED">Approved</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="RETURNED">Returned</option>
                  </>
                )}
              </select>
            </label>
            <label className="text-xs font-medium text-muted-foreground md:col-span-2">
              Search
              <div className="mt-1 flex flex-wrap gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={
                      tab === 'returns'
                        ? 'Search return requests by any field...'
                        : 'Search requests by any field...'
                    }
                    aria-label="Search requests"
                    className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2 text-xs"
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={onRefresh} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
                  Refresh
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={clearFilters}>
                  Clear
                </Button>
              </div>
            </label>
          </div>

          <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
            <div className="max-h-[500px] overflow-auto" data-testid="inventory-requests-table-scroll">
              {tab === 'returns' ? (
                <table className="w-full min-w-[1280px] border-collapse text-left text-sm" data-testid="return-requests-table">
                  <thead className="sticky top-0 z-10 bg-sky-100">
                    <tr className="bg-sky-100 text-left text-xs font-semibold text-foreground">
                      <th className="bg-sky-100 px-3 py-3 text-left">Sl no</th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Tool Name" active={sortField === 'material_name'} direction={sortDir} onSort={() => handleSort('material_name')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="ID Code" active={sortField === 'material_code'} direction={sortDir} onSort={() => handleSort('material_code')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Purpose" active={sortField === 'purpose_of_use'} direction={sortDir} onSort={() => handleSort('purpose_of_use')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">
                        <SortableTableHeader label="Requested Qty" active={sortField === 'quantity'} direction={sortDir} onSort={() => handleSort('quantity')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">
                        <SortableTableHeader label="Returned Qty" active={sortField === 'returned_quantity'} direction={sortDir} onSort={() => handleSort('returned_quantity')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Status" active={sortField === 'status'} direction={sortDir} onSort={() => handleSort('status')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Returned By" active={sortField === 'returned_by_name'} direction={sortDir} onSort={() => handleSort('returned_by_name')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Collected By" active={sortField === 'collected_by_name'} direction={sortDir} onSort={() => handleSort('collected_by_name')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Returned At" active={sortField === 'returned_at'} direction={sortDir} onSort={() => handleSort('returned_at')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Collected At" active={sortField === 'collected_at'} direction={sortDir} onSort={() => handleSort('collected_at')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-left">
                        <SortableTableHeader label="Remarks" active={sortField === 'return_note'} direction={sortDir} onSort={() => handleSort('return_note')} />
                      </th>
                      <th className="bg-sky-100 px-3 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {isLoading ? (
                      <tr>
                        <td colSpan={13} className="px-4 py-8 text-center text-sm text-muted-foreground">
                          Loading return requests...
                        </td>
                      </tr>
                    ) : pageItems.length === 0 ? (
                      <tr>
                        <td colSpan={13} className="px-4 py-8 text-center text-sm text-muted-foreground" data-testid="return-requests-empty">
                          No return requests.
                        </td>
                      </tr>
                    ) : (
                      pageItems.map((req, index) => {
                        const pendingReturn = Number(req.pending_return_quantity ?? 0) > 0;
                        const returnedQty = pendingReturn
                          ? req.pending_return_quantity
                          : req.returned_quantity;
                        return (
                          <tr key={req.id} className="border-t border-border" data-testid={`return-request-${req.id}`}>
                            <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                            <td className="px-3 py-3 font-medium">{req.material_name}</td>
                            <td className="px-3 py-3 font-mono text-xs">{req.material_code || '—'}</td>
                            <td className="px-3 py-3 text-xs">{req.purpose_of_use?.trim() || '—'}</td>
                            <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(req.quantity)}</td>
                            <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(returnedQty)}</td>
                            <td className="px-3 py-3">
                              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pendingReturn ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                {pendingReturn ? 'PENDING' : 'COLLECTED'}
                              </span>
                            </td>
                            <td className="px-3 py-3">{req.returned_by_name || req.requested_by_name}</td>
                            <td className="px-3 py-3">{req.collected_by_name || '—'}</td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(req.returned_at)}</td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(req.collected_at)}</td>
                            <td className="px-3 py-3 text-xs text-muted-foreground">{req.return_note?.trim() || '—'}</td>
                            <td className="px-3 py-3">
                              {pendingReturn ? (
                                <div className="flex justify-end">
                                  <Button
                                    type="button"
                                    variant="primary"
                                    size="sm"
                                    isLoading={collectingId === req.id}
                                    onClick={() => setCollectTarget(req)}
                                    data-testid={`collect-request-${req.id}`}
                                  >
                                    Collect
                                  </Button>
                                </div>
                              ) : (
                                <span className="block text-right text-xs text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              ) : (
              <table className="w-full min-w-[1200px] border-collapse text-left text-sm">
                <thead className="sticky top-0 z-10 bg-sky-100">
                  <tr className="bg-sky-100 text-left text-xs font-semibold text-foreground">
                    <th className="bg-sky-100 px-3 py-3 text-left">Sl no</th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Tool Name" active={sortField === 'material_name'} direction={sortDir} onSort={() => handleSort('material_name')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="ID Code" active={sortField === 'material_code'} direction={sortDir} onSort={() => handleSort('material_code')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Purpose" active={sortField === 'purpose_of_use'} direction={sortDir} onSort={() => handleSort('purpose_of_use')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">
                      <SortableTableHeader label="Quantity" active={sortField === 'quantity'} direction={sortDir} onSort={() => handleSort('quantity')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Status" active={sortField === 'status'} direction={sortDir} onSort={() => handleSort('status')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Requested By" active={sortField === 'requested_by_name'} direction={sortDir} onSort={() => handleSort('requested_by_name')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Approved By" active={sortField === 'reviewed_by_name'} direction={sortDir} onSort={() => handleSort('reviewed_by_name')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Requested At" active={sortField === 'created_at'} direction={sortDir} onSort={() => handleSort('created_at')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Approved At" active={sortField === 'reviewed_at'} direction={sortDir} onSort={() => handleSort('reviewed_at')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-left">
                      <SortableTableHeader label="Remarks" active={sortField === 'review_note'} direction={sortDir} onSort={() => handleSort('review_note')} />
                    </th>
                    <th className="bg-sky-100 px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        Loading requested tools...
                      </td>
                    </tr>
                  ) : pageItems.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-4 py-8 text-center text-sm text-muted-foreground" data-testid="requested-tools-empty">
                        No requested tools.
                      </td>
                    </tr>
                  ) : (
                    pageItems.map((req, index) => (
                      <tr key={req.id} className="border-t border-border" data-testid={`requested-tool-${req.id}`}>
                        <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                        <td className="px-3 py-3 font-medium">{req.material_name}</td>
                        <td className="px-3 py-3 font-mono text-xs">{req.material_code || '—'}</td>
                        <td className="px-3 py-3 text-xs">{req.purpose_of_use?.trim() || '—'}</td>
                        <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(req.quantity)}</td>
                        <td className="px-3 py-3">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusBadge(req.status)}`}>
                            {STATUS_LABEL[req.status]}
                          </span>
                        </td>
                        <td className="px-3 py-3">{req.requested_by_name}</td>
                        <td className="px-3 py-3">{req.reviewed_by_name || '—'}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(req.created_at)}</td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">
                          {req.reviewed_at ? formatDateTime(req.reviewed_at) : '—'}
                        </td>
                        <td className="px-3 py-3 text-xs text-muted-foreground">{req.review_note || '—'}</td>
                        <td className="px-3 py-3">
                          {req.status === 'PENDING' && tab === 'requests' ? (
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                isLoading={approvingId === req.id}
                                onClick={() => setApproveTarget(req)}
                                data-testid={`approve-request-${req.id}`}
                              >
                                Approve
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setRejectTarget(req);
                                  setRemarks('');
                                }}
                                data-testid={`reject-request-${req.id}`}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="block text-right text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              )}
            </div>
            <InventoryPaginationBar
              page={page}
              pageSize={pageSize}
              total={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        </>
      )}

      <Modal isOpen={approveTarget !== null} onClose={() => setApproveTarget(null)} data-testid="confirm-approval-modal">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">Confirm Approval</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Are you sure you want to approve this inventory request for {approveTarget?.material_name}?
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setApproveTarget(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              if (!approveTarget) return;
              onApprove(approveTarget.id);
              setApproveTarget(null);
            }}
            data-testid="confirm-approval-submit"
          >
            Yes, Approve
          </Button>
        </div>
      </Modal>

      <Modal isOpen={rejectTarget !== null} onClose={() => setRejectTarget(null)} data-testid="reject-remarks-modal">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">Confirm Rejection</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Are you sure you want to reject this inventory request for {rejectTarget?.material_name}?
          Remarks are required.
        </p>
        <label className="block text-xs font-medium text-foreground" htmlFor="reject-remarks">
          Remarks
        </label>
        <textarea
          id="reject-remarks"
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          data-testid="reject-remarks-input"
          className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setRejectTarget(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={!remarksReady}
            onClick={() => {
              if (!rejectTarget || !remarksReady) return;
              onReject(rejectTarget.id, remarks.trim());
              setRejectTarget(null);
            }}
            data-testid="reject-remarks-submit"
          >
            Yes, Reject
          </Button>
        </div>
      </Modal>

      <Modal isOpen={collectTarget !== null} onClose={() => setCollectTarget(null)} data-testid="confirm-collect-modal">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          <h2 className="text-base font-semibold text-foreground">Confirm Collection</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Are you sure you want to collect this returned tool for {collectTarget?.material_name}?
          Stock quantity updates only after collection.
        </p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setCollectTarget(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              if (!collectTarget) return;
              onCollect(collectTarget.id);
              setCollectTarget(null);
            }}
            data-testid="confirm-collect-submit"
          >
            Yes, Collect
          </Button>
        </div>
      </Modal>
    </div>
  );
}
