import { useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { InventoryPaginationBar } from '@/features/inventory/components/MaterialListTable';
import { formatDateTime, formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { ToolIssue, ToolIssueStatus } from '@/features/inventory/types/inventory.types';

export interface ToolIssuesTabProps {
  issues: ToolIssue[];
  isLoading?: boolean;
  canReview?: boolean;
  acceptingId?: string | null;
  rejectingId?: string | null;
  onAccept?: (issueId: string) => void;
  onReject?: (issueId: string, remarks: string) => void;
  onRefresh?: () => void;
}

function statusClass(status: ToolIssue['status']): string {
  if (status === 'ACCEPTED') return 'bg-emerald-50 text-emerald-700';
  if (status === 'REJECTED') return 'bg-red-50 text-red-700';
  return 'bg-amber-50 text-amber-700';
}

export function ToolIssuesTab({
  issues,
  isLoading = false,
  canReview = false,
  acceptingId = null,
  rejectingId = null,
  onAccept,
  onReject,
  onRefresh,
}: ToolIssuesTabProps) {
  const [acceptTarget, setAcceptTarget] = useState<ToolIssue | null>(null);
  const [rejectTarget, setRejectTarget] = useState<ToolIssue | null>(null);
  const [remarks, setRemarks] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ToolIssueStatus>('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const remarksReady = remarks.trim().length > 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...issues]
      .filter((issue) => {
        if (statusFilter && issue.status !== statusFilter) return false;
        if (!q) return true;
        return (
          issue.material_name.toLowerCase().includes(q) ||
          (issue.material_code || '').toLowerCase().includes(q) ||
          issue.category_label.toLowerCase().includes(q) ||
          (issue.description || '').toLowerCase().includes(q) ||
          issue.reported_by_name.toLowerCase().includes(q) ||
          issue.status.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [issues, search, statusFilter]);

  const pageItems = filtered.slice((page - 1) * pageSize, page * pageSize);
  const colSpan = canReview ? 11 : 10;

  return (
    <>
      <div className="space-y-4" data-testid="tool-issues-tab">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as '' | ToolIssueStatus);
                setPage(1);
              }}
              aria-label="Filter by status"
              data-testid="tool-issues-status-filter"
              className="h-8 rounded-md border border-input bg-background px-2 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">Pending</option>
              <option value="ACCEPTED">Accepted</option>
              <option value="REJECTED">Rejected</option>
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
                placeholder="Search tool issues..."
                aria-label="Search tool issues"
                data-testid="tool-issues-search"
                className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2.5 text-xs"
              />
            </div>
          </div>
          {onRefresh ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onRefresh}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              data-testid="tool-issues-refresh-btn"
            >
              Refresh
            </Button>
          ) : null}
        </div>

        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
          <div className="max-h-[500px] overflow-auto">
            <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-sky-100">
                <tr className="bg-sky-100 text-xs font-semibold text-foreground">
                  <th className="bg-sky-100 px-3 py-3">Sl No</th>
                  <th className="bg-sky-100 px-3 py-3">Tool Name</th>
                  <th className="bg-sky-100 px-3 py-3">ID Code</th>
                  <th className="bg-sky-100 px-3 py-3 text-left whitespace-nowrap">Issue Qty</th>
                  <th className="bg-sky-100 px-3 py-3">Category</th>
                  <th className="bg-sky-100 px-3 py-3">Description</th>
                  <th className="bg-sky-100 px-3 py-3">Attachments</th>
                  <th className="bg-sky-100 px-3 py-3">Status</th>
                  <th className="bg-sky-100 px-3 py-3">Reported By</th>
                  <th className="bg-sky-100 px-3 py-3">Reported At</th>
                  {canReview && <th className="bg-sky-100 px-3 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={colSpan} className="px-4 py-8 text-center text-sm text-muted-foreground">
                      Loading tool issues...
                    </td>
                  </tr>
                ) : pageItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={colSpan}
                      className="px-4 py-8 text-center text-sm text-muted-foreground"
                      data-testid="tool-issues-empty"
                    >
                      {issues.length === 0 ? 'No tool issues yet.' : 'No tool issues match your filters.'}
                    </td>
                  </tr>
                ) : (
                  pageItems.map((issue, index) => (
                    <tr key={issue.id} className="border-t border-border" data-testid={`tool-issue-row-${issue.id}`}>
                      <td className="px-3 py-3">{(page - 1) * pageSize + index + 1}</td>
                      <td className="px-3 py-3 font-medium">{issue.material_name}</td>
                      <td className="px-3 py-3 font-mono text-xs">{issue.material_code || '—'}</td>
                      <td className="px-3 py-3 text-left tabular-nums">{formatQuantity(issue.quantity)}</td>
                      <td className="px-3 py-3 text-xs">{issue.category_label}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{issue.description?.trim() || '—'}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">
                        {issue.attachments.length > 0
                          ? issue.attachments.map((file) => file.file_name).join(', ')
                          : '—'}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass(issue.status)}`}>
                          {issue.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs">{issue.reported_by_name}</td>
                      <td className="px-3 py-3 text-xs text-muted-foreground">{formatDateTime(issue.created_at)}</td>
                      {canReview && (
                        <td className="px-3 py-3">
                          {issue.status === 'PENDING' ? (
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="primary"
                                size="sm"
                                isLoading={acceptingId === issue.id}
                                onClick={() => setAcceptTarget(issue)}
                                data-testid={`accept-tool-issue-${issue.id}`}
                              >
                                Accept
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="border-destructive text-destructive hover:bg-destructive/10"
                                onClick={() => {
                                  setRemarks('');
                                  setRejectTarget(issue);
                                }}
                                data-testid={`reject-tool-issue-${issue.id}`}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <span className="block text-right text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  ))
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

      <ConfirmDialog
        isOpen={acceptTarget !== null}
        onClose={() => setAcceptTarget(null)}
        onConfirm={() => {
          if (!acceptTarget) return;
          onAccept?.(acceptTarget.id);
          setAcceptTarget(null);
        }}
        variant="primary"
        title={
          acceptTarget
            ? `Accept issue for "${acceptTarget.material_name}"?`
            : 'Accept tool issue?'
        }
        description={
          acceptTarget
            ? `Issue quantity ${formatQuantity(acceptTarget.quantity)} will be written off and will not return to stock.`
            : undefined
        }
        confirmText="Accept"
        isLoading={acceptingId === acceptTarget?.id}
        data-testid="confirm-accept-tool-issue-dialog"
      />

      <Modal
        isOpen={rejectTarget !== null}
        onClose={() => setRejectTarget(null)}
        data-testid="reject-tool-issue-modal"
      >
        <h2 className="text-base font-semibold text-foreground">Reject Tool Issue</h2>
        <p className="text-sm text-muted-foreground">
          Remarks are required to reject {rejectTarget?.material_name ?? 'this issue'}.
        </p>
        <textarea
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          data-testid="reject-tool-issue-remarks"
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
            isLoading={rejectingId === rejectTarget?.id}
            onClick={() => {
              if (!rejectTarget) return;
              onReject?.(rejectTarget.id, remarks.trim());
              setRejectTarget(null);
            }}
            data-testid="reject-tool-issue-submit"
          >
            Reject
          </Button>
        </div>
      </Modal>
    </>
  );
}
