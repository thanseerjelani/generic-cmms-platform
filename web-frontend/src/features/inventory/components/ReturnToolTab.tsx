import { CheckCircle2, Clock3, RefreshCw, RotateCcw, Search, Wrench } from 'lucide-react';
import { Button } from '@/components/ui/Button';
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
  onReturn: (requestId: string) => void;
}

function statusClass(status: StockRequestStatus): string {
  if (status === 'APPROVED') return 'text-emerald-600';
  if (status === 'REJECTED') return 'text-destructive';
  if (status === 'RETURNED') return 'text-primary';
  return 'text-amber-600';
}

export function ReturnToolTab({
  requests,
  isLoading,
  search,
  returningId,
  onSearch,
  onRefresh,
  onReturn,
}: ReturnToolTabProps) {
  const requested = requests.length;
  const collected = requests.filter((req) => req.status === 'APPROVED' || req.status === 'RETURNED').length;
  const toReturn = requests.filter(
    (req) => req.status === 'APPROVED' && Number(req.remaining_quantity) > 0
  ).length;
  const yetToCollect = requests.filter((req) => req.status === 'PENDING').length;
  const filtered = requests.filter((req) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      req.material_name.toLowerCase().includes(q) ||
      req.material_code.toLowerCase().includes(q)
    );
  });

  const cards = [
    { label: 'Total Tool Requested', value: requested, icon: Wrench, tone: 'text-primary' },
    { label: 'Total Tool Collected', value: collected, icon: CheckCircle2, tone: 'text-emerald-600' },
    { label: 'Total Tool To Be Returned', value: toReturn, icon: Clock3, tone: 'text-amber-600' },
    { label: 'Yet To Be Collected', value: yetToCollect, icon: RotateCcw, tone: 'text-destructive' },
  ];

  return (
    <div className="space-y-4" data-testid="return-tool-tab">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-border bg-card px-4 py-3 shadow-card">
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
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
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
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
            <thead>
              <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                <th className="px-3 py-3">Sl No</th>
                <th className="px-3 py-3">Tool Name</th>
                <th className="px-3 py-3">Range</th>
                <th className="px-3 py-3">ID Code</th>
                <th className="px-3 py-3">Requested Qty</th>
                <th className="px-3 py-3">Remaining Qty</th>
                <th className="px-3 py-3">Requested At</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Approved At</th>
                <th className="px-3 py-3">Approved By</th>
                <th className="px-3 py-3">Remarks</th>
                <th className="px-3 py-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {isLoading ? (
                <tr>
                  <td colSpan={12} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    Loading requested tools...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-4 py-8 text-center text-sm text-muted-foreground">
                    No requested tools yet.
                  </td>
                </tr>
              ) : (
                filtered.map((req, index) => {
                  const canReturn = req.status === 'APPROVED' && Number(req.remaining_quantity) > 0;
                  return (
                    <tr key={req.id} className="border-t border-border" data-testid={`return-row-${req.id}`}>
                      <td className="px-3 py-3">{index + 1}</td>
                      <td className="px-3 py-3 font-medium">{req.material_name}</td>
                      <td className="px-3 py-3 text-muted-foreground">{req.dimensions?.trim() || '—'}</td>
                      <td className="px-3 py-3 font-mono text-xs">{req.material_code || '—'}</td>
                      <td className="px-3 py-3 tabular-nums">{formatQuantity(req.quantity)}</td>
                      <td className="px-3 py-3 tabular-nums">{formatQuantity(req.remaining_quantity)}</td>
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
                        {req.review_note?.trim() || '—'}
                      </td>
                      <td className="px-3 py-3">
                        <Button
                          type="button"
                          variant={canReturn ? 'primary' : 'secondary'}
                          size="sm"
                          disabled={!canReturn}
                          isLoading={returningId === req.id}
                          onClick={() => onReturn(req.id)}
                          data-testid={`return-tool-${req.id}`}
                        >
                          Return Tool
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
