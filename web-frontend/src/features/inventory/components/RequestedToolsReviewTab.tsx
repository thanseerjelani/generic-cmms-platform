import { useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { InventoryToolTabs } from '@/features/inventory/components/InventoryToolTabs';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest, StockRequestStatus } from '@/features/inventory/types/inventory.types';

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
  onRefresh: () => void;
  onApprove: (requestId: string) => void;
  onReject: (requestId: string, remarks: string) => void;
}

export function RequestedToolsReviewTab({
  requests,
  isLoading,
  approvingId,
  onRefresh,
  onApprove,
  onReject,
}: RequestedToolsReviewTabProps) {
  const [tab, setTab] = useState('requests');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [approveTarget, setApproveTarget] = useState<StockRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<StockRequest | null>(null);
  const [remarks, setRemarks] = useState('');
  const remarksReady = remarks.trim().length > 0;

  const pendingCount = requests.filter((req) => req.status === 'PENDING').length;
  const returnCount = requests.filter(
    (req) => req.status === 'APPROVED' && Number(req.remaining_quantity) > 0
  ).length;

  const filtered = useMemo(() => {
    return requests.filter((req) => {
      if (tab === 'returns' && req.status !== 'APPROVED' && req.status !== 'RETURNED') return false;
      if (typeFilter && req.status !== typeFilter) return false;
      if (startDate && req.created_at.slice(0, 10) < startDate) return false;
      if (endDate && req.created_at.slice(0, 10) > endDate) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        req.material_name.toLowerCase().includes(q) ||
        req.material_code.toLowerCase().includes(q) ||
        req.requested_by_name.toLowerCase().includes(q)
      );
    });
  }, [requests, tab, typeFilter, startDate, endDate, search]);

  const clearFilters = () => {
    setStartDate('');
    setEndDate('');
    setTypeFilter('');
    setSearch('');
  };

  return (
    <div className="space-y-4" data-testid="requested-tools-tab">
      <InventoryToolTabs
        tabs={[
          { id: 'requests', label: `Inventory Requests${pendingCount ? ` (${pendingCount})` : ''}` },
          { id: 'returns', label: `Return Requests${returnCount ? ` (${returnCount})` : ''}` },
          { id: 'issues', label: 'Tools Issues' },
          { id: 'analytics', label: 'Inventory Analytics' },
          { id: 'history', label: 'Transaction History' },
        ]}
        activeId={tab}
        onChange={setTab}
      />

      {tab === 'issues' || tab === 'analytics' || tab === 'history' ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
          No records on this tab yet.
        </div>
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
                <option value="PENDING">Pending</option>
                <option value="APPROVED">Approved</option>
                <option value="REJECTED">Rejected</option>
                <option value="RETURNED">Returned</option>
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
                    placeholder="Search requests by any field..."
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
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1200px] border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                    <th className="px-3 py-3">Sl no</th>
                    <th className="px-3 py-3">Tool Name</th>
                    <th className="px-3 py-3">Range</th>
                    <th className="px-3 py-3">ID Code</th>
                    <th className="px-3 py-3">Purpose</th>
                    <th className="px-3 py-3">Quantity</th>
                    <th className="px-3 py-3">Status</th>
                    <th className="px-3 py-3">Requested By</th>
                    <th className="px-3 py-3">Approved By</th>
                    <th className="px-3 py-3">Requested At</th>
                    <th className="px-3 py-3">Approved At</th>
                    <th className="px-3 py-3">Remarks</th>
                    <th className="px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-8 text-center text-sm text-muted-foreground">
                        Loading requested tools...
                      </td>
                    </tr>
                  ) : filtered.length === 0 ? (
                    <tr>
                      <td colSpan={13} className="px-4 py-8 text-center text-sm text-muted-foreground" data-testid="requested-tools-empty">
                        No requested tools.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((req, index) => (
                      <tr key={req.id} className="border-t border-border" data-testid={`requested-tool-${req.id}`}>
                        <td className="px-3 py-3">{index + 1}</td>
                        <td className="px-3 py-3 font-medium">{req.material_name}</td>
                        <td className="px-3 py-3 text-muted-foreground">{req.dimensions?.trim() || '—'}</td>
                        <td className="px-3 py-3 font-mono text-xs">{req.material_code || '—'}</td>
                        <td className="px-3 py-3 text-xs">{req.purpose_of_use?.trim() || '—'}</td>
                        <td className="px-3 py-3 tabular-nums">{formatQuantity(req.quantity)}</td>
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
            </div>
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
    </div>
  );
}
