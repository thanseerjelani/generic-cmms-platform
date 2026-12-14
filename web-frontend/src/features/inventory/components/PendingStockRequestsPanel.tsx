import { Button } from '@/components/ui/Button';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest } from '@/features/inventory/types/inventory.types';

export interface PendingStockRequestsPanelProps {
  requests: StockRequest[];
  isLoading: boolean;
  approvingId: string | null;
  rejectingId: string | null;
  onApprove: (requestId: string) => void;
  onReject: (requestId: string) => void;
}

export function PendingStockRequestsPanel({
  requests,
  isLoading,
  approvingId,
  rejectingId,
  onApprove,
  onReject,
}: PendingStockRequestsPanelProps) {
  return (
    <section
      className="rounded-lg border border-border bg-card shadow-card"
      data-testid="pending-stock-requests"
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-foreground">Pending Tool Requests</h2>
        <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-muted-foreground">
          {requests.length}
        </span>
      </div>
      {isLoading ? (
        <p className="px-4 py-6 text-sm text-muted-foreground">Loading requests...</p>
      ) : requests.length === 0 ? (
        <p className="px-4 py-6 text-sm text-muted-foreground" data-testid="pending-stock-requests-empty">
          No pending technician requests.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3">Technician</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">ID Code</th>
                <th className="px-4 py-3">Requested</th>
                <th className="px-4 py-3">Available</th>
                <th className="px-4 py-3">Requested At</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {requests.map((req) => (
                <tr key={req.id} data-testid={`pending-request-${req.id}`}>
                  <td className="px-4 py-3">{req.requested_by_name}</td>
                  <td className="px-4 py-3 font-medium">{req.material_name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{req.material_code}</td>
                  <td className="px-4 py-3 tabular-nums">{formatQuantity(req.quantity)}</td>
                  <td className="px-4 py-3 tabular-nums">
                    {formatQuantity(req.available_quantity)}
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {formatDateTime(req.created_at)}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        isLoading={approvingId === req.id}
                        onClick={() => onApprove(req.id)}
                        data-testid={`approve-request-${req.id}`}
                      >
                        Approve
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={rejectingId === req.id}
                        onClick={() => onReject(req.id)}
                        data-testid={`reject-request-${req.id}`}
                      >
                        Reject
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
