import { useMemo, useState } from 'react';
import { CheckCircle2, Clock3, RefreshCw, RotateCcw, Search, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { InventoryPaginationBar } from '@/features/inventory/components/MaterialListTable';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest, StockRequestStatus } from '@/features/inventory/types/inventory.types';

const STATUS_LABEL: Record<StockRequestStatus, string> = {
  PENDING: 'Pending',
  APPROVED: 'Accepted',
  REJECTED: 'Rejected',
  RETURNED: 'Returned',
};

export interface ReturnToolTabProps {
  requests: StockRequest[];
  isLoading: boolean;
  search: string;
  returningId: string | null;
  onSearch: (value: string) => void;
  onRefresh: () => void;
  onReturn: (request: StockRequest) => void;
  onReportIssue: (request: StockRequest) => void;
}

function asQty(value: string | number | null | undefined): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function statusClass(status: StockRequestStatus): string {
  if (status === 'APPROVED') return 'text-emerald-600';
  if (status === 'REJECTED') return 'text-destructive';
  if (status === 'RETURNED') return 'text-primary';
  return 'text-amber-600';
}

function remainingQuantity(req: StockRequest): number {
  const remaining = Number(req.remaining_quantity);
  return Number.isFinite(remaining) ? remaining : 0;
}

function isFullyReturned(req: StockRequest): boolean {
  return (
    req.status === 'RETURNED' ||
    (req.status === 'APPROVED' && remainingQuantity(req) <= 0)
  );
}

export function ReturnToolTab({
  requests,
  isLoading,
  search,
  returningId,
  onSearch,
  onRefresh,
  onReturn,
  onReportIssue,
}: ReturnToolTabProps) {
  const requested = requests.reduce((sum, req) => sum + asQty(req.quantity), 0);
  const collected = requests
    .filter((req) => req.status === 'APPROVED' || req.status === 'RETURNED')
    .reduce((sum, req) => sum + asQty(req.quantity), 0);
  const toReturn = requests
    .filter((req) => req.status === 'APPROVED' && remainingQuantity(req) > 0)
    .reduce((sum, req) => sum + remainingQuantity(req), 0);
  const yetToCollect = requests.reduce(
    (sum, req) => sum + asQty(req.pending_return_quantity),
    0
  );
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [statusFilter, setStatusFilter] = useState('');
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');
  const filtered = requests.filter((req) => {
    const pendingCollection = Number(req.pending_return_quantity ?? 0) > 0;
    if (statusFilter === 'PENDING_COLLECTION' && !pendingCollection) return false;
    if (statusFilter && statusFilter !== 'PENDING_COLLECTION' && req.status !== statusFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      req.material_name.toLowerCase().includes(q) ||
      req.material_code.toLowerCase().includes(q) ||
      (req.purpose_of_use || '').toLowerCase().includes(q)
    );
  });
  const sorted = useMemo(
    () =>
      sortTableItems(filtered, sortField, sortDir, {
        material_name: (req) => req.material_name,
        material_code: (req) => req.material_code,
        purpose_of_use: (req) => req.purpose_of_use,
        quantity: (req) => Number(req.quantity),
        remaining_quantity: (req) => remainingQuantity(req),
        created_at: (req) => req.created_at,
        status: (req) => req.status,
        reviewed_at: (req) => req.reviewed_at,
        reviewed_by_name: (req) => req.reviewed_by_name,
        review_note: (req) => req.review_note || req.return_note,
      }),
    [filtered, sortField, sortDir]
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

  const cards = [
    { id: 'kpi-total-requested', label: 'Total Tool Requested', value: requested, icon: Wrench, tone: 'text-primary' },
    { id: 'kpi-total-collected', label: 'Total Tool Collected', value: collected, icon: CheckCircle2, tone: 'text-emerald-600' },
    { id: 'kpi-to-return', label: 'Total Tool To Be Returned', value: toReturn, icon: Clock3, tone: 'text-amber-600' },
    { id: 'kpi-yet-to-collect', label: 'Yet To Be Collected', value: yetToCollect, icon: RotateCcw, tone: 'text-destructive' },
  ];

  return (
    <div className="space-y-4" data-testid="return-tool-tab">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-lg border border-border bg-card px-4 py-3 shadow-card"
            data-testid={card.id}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {card.label}
            </p>
            <div className="mt-1 flex items-center justify-between">
              <span className="text-2xl font-semibold text-foreground">{card.value}</span>
              <card.icon className={`h-5 w-5 ${card.tone}`} aria-hidden="true" />
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          data-testid="return-status-filter"
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="APPROVED">Approved</option>
          <option value="REJECTED">Rejected</option>
          <option value="RETURNED">Returned</option>
          <option value="PENDING_COLLECTION">Pending Collection</option>
        </select>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              onSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search requested tools..."
            aria-label="Search requested tools"
            className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs"
          />
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onRefresh} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
          Refresh
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
        <div className="max-h-[500px] overflow-auto" data-testid="return-tool-table-scroll">
          <table className="w-full min-w-[1280px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-sky-100">
              <tr className="bg-sky-100 text-left text-xs font-semibold text-foreground">
                <th className="bg-sky-100 px-3 py-3 text-left">Sl No</th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Tool Name" active={sortField === 'material_name'} direction={sortDir} onSort={() => handleSort('material_name')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="ID Code" active={sortField === 'material_code'} direction={sortDir} onSort={() => handleSort('material_code')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Operation" active={sortField === 'purpose_of_use'} direction={sortDir} onSort={() => handleSort('purpose_of_use')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">
                  <SortableTableHeader label="Requested Qty" active={sortField === 'quantity'} direction={sortDir} onSort={() => handleSort('quantity')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">
                  <SortableTableHeader label="Remaining Qty" active={sortField === 'remaining_quantity'} direction={sortDir} onSort={() => handleSort('remaining_quantity')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Requested At" active={sortField === 'created_at'} direction={sortDir} onSort={() => handleSort('created_at')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Status" active={sortField === 'status'} direction={sortDir} onSort={() => handleSort('status')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Approved At" active={sortField === 'reviewed_at'} direction={sortDir} onSort={() => handleSort('reviewed_at')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Approved By" active={sortField === 'reviewed_by_name'} direction={sortDir} onSort={() => handleSort('reviewed_by_name')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left">
                  <SortableTableHeader label="Remarks" active={sortField === 'review_note'} direction={sortDir} onSort={() => handleSort('review_note')} />
                </th>
                <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">Action</th>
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
                  <td colSpan={12} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No requested tools yet.
                  </td>
                </tr>
              ) : (
                pageItems.map((req, index) => {
                  const canReturn = req.status === 'APPROVED' && remainingQuantity(req) > 0;
                  const returned = isFullyReturned(req);
                  return (
                    <tr key={req.id} className="border-t border-border" data-testid={`return-row-${req.id}`}>
                      <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                      <td className="px-3 py-3 font-medium">{req.material_name}</td>
                      <td className="px-3 py-3 font-mono text-xs">{req.material_code || '—'}</td>
                      <td className="px-3 py-3 text-xs">{req.purpose_of_use?.trim() || '—'}</td>
                      <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(req.quantity)}</td>
                      <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(req.remaining_quantity)}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(req.created_at)}</td>
                      <td className={`px-3 py-3 text-xs font-semibold uppercase ${statusClass(req.status)}`}>
                        {STATUS_LABEL[req.status]}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {req.reviewed_at ? formatDateTime(req.reviewed_at) : '—'}
                      </td>
                      <td className="px-3 py-3 text-xs">
                        {req.status === 'PENDING' ? 'Pending' : req.reviewed_by_name || '—'}
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground" data-testid={`request-remarks-${req.id}`}>
                        {req.review_note?.trim() || req.return_note?.trim() || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-nowrap items-center gap-2 whitespace-nowrap">
                          <Button
                            type="button"
                            variant={canReturn ? 'primary' : 'secondary'}
                            size="sm"
                            disabled={!canReturn}
                            isLoading={returningId === req.id}
                            onClick={() => onReturn(req)}
                            data-testid={`return-tool-${req.id}`}
                            className="shrink-0"
                          >
                            {returned ? 'Returned' : 'Return Tool'}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={!canReturn}
                            onClick={() => onReportIssue(req)}
                            data-testid={`report-issue-${req.id}`}
                            className="shrink-0 border-destructive text-destructive hover:bg-destructive/10"
                          >
                            Report Issue
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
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
    </div>
  );
}
