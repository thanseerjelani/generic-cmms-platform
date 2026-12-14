import { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import {
  SortableTableHeader,
  sortTableItems,
  type SortDirection,
} from '@/components/ui/TablePagination';
import { InventoryPaginationBar } from '@/features/inventory/components/MaterialListTable';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest } from '@/features/inventory/types/inventory.types';

export interface ToolReturnStatusTabProps {
  requests: StockRequest[];
  isLoading: boolean;
  onRefresh: () => void;
}

function returnStatus(req: StockRequest): { label: string; className: string } {
  if (Number(req.pending_return_quantity ?? 0) > 0) {
    return { label: 'PENDING', className: 'bg-sky-50 text-sky-700' };
  }
  if (req.status === 'RETURNED') {
    return { label: 'RETURNED', className: 'bg-emerald-50 text-emerald-700' };
  }
  return { label: 'COLLECTED', className: 'bg-emerald-50 text-emerald-700' };
}

export function ToolReturnStatusTab({ requests, isLoading, onRefresh }: ToolReturnStatusTabProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const returned = useMemo(
    () =>
      requests.filter(
        (req) => Number(req.returned_quantity ?? 0) > 0 || req.status === 'RETURNED'
      ),
    [requests]
  );

  const filtered = returned.filter((req) => {
    if (statusFilter && returnStatus(req).label !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      req.material_name.toLowerCase().includes(q) ||
      req.material_code.toLowerCase().includes(q) ||
      (req.purpose_of_use || '').toLowerCase().includes(q) ||
      (req.collected_by_name || '').toLowerCase().includes(q)
    );
  });

  const sorted = useMemo(
    () =>
      sortTableItems(filtered, sortField, sortDir, {
        material_name: (req) => req.material_name,
        material_code: (req) => req.material_code,
        purpose_of_use: (req) => req.purpose_of_use,
        quantity: (req) => Number(req.returned_quantity),
        returned_at: (req) => req.returned_at,
        status: (req) => returnStatus(req).label,
        collected_at: (req) => req.collected_at,
        collected_by_name: (req) => req.collected_by_name,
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

  return (
    <div className="space-y-4" data-testid="tool-return-status-tab">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          data-testid="return-status-tab-filter"
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="COLLECTED">Collected</option>
          <option value="RETURNED">Returned</option>
        </select>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search returned tools..."
            aria-label="Search returned tools"
            className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs"
          />
        </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
        >
          Refresh
        </Button>
      </div>

      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
        <div className="max-h-[500px] overflow-auto" data-testid="tool-return-status-scroll">
          <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
            <thead className="sticky top-0 z-10 bg-sky-100">
              <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                <th className="bg-sky-100 px-3 py-3">SI No</th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Tool Name" active={sortField === 'material_name'} direction={sortDir} onSort={() => handleSort('material_name')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="ID Code" active={sortField === 'material_code'} direction={sortDir} onSort={() => handleSort('material_code')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Operation" active={sortField === 'purpose_of_use'} direction={sortDir} onSort={() => handleSort('purpose_of_use')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Quantity" active={sortField === 'quantity'} direction={sortDir} onSort={() => handleSort('quantity')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Returned At" active={sortField === 'returned_at'} direction={sortDir} onSort={() => handleSort('returned_at')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Status" active={sortField === 'status'} direction={sortDir} onSort={() => handleSort('status')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Collected At" active={sortField === 'collected_at'} direction={sortDir} onSort={() => handleSort('collected_at')} />
                </th>
                <th className="bg-sky-100 px-3 py-3">
                  <SortableTableHeader label="Collected By" active={sortField === 'collected_by_name'} direction={sortDir} onSort={() => handleSort('collected_by_name')} />
                </th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Loading returned tools...
                  </td>
                </tr>
              ) : pageItems.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-8 text-center text-sm text-muted-foreground"
                    data-testid="tool-return-status-empty"
                  >
                    No returned tools yet.
                  </td>
                </tr>
              ) : (
                pageItems.map((req, index) => {
                  const status = returnStatus(req);
                  const quantity = req.returned_quantity;
                  return (
                    <tr
                      key={req.id}
                      className="border-t border-border"
                      data-testid={`tool-return-status-${req.id}`}
                    >
                      <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                      <td className="px-3 py-3 font-medium">{req.material_name}</td>
                      <td className="px-3 py-3 font-mono text-xs">{req.material_code || '-'}</td>
                      <td className="px-3 py-3 text-xs">{req.purpose_of_use?.trim() || '-'}</td>
                      <td className="px-3 py-3 tabular-nums">{formatQuantity(quantity)}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {formatDateTime(req.returned_at)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}
                          data-testid={`tool-return-status-label-${req.id}`}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {req.collected_at ? formatDateTime(req.collected_at) : '-'}
                      </td>
                      <td className="px-3 py-3">{req.collected_by_name || '-'}</td>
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
