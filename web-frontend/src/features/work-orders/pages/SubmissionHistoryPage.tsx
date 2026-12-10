import {
  ClipboardCheck,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { TablePagination } from '@/components/ui/TablePagination';
import {
  usePmAssignableAssetsQuery,
  usePmAssignableTeamsQuery,
  usePmAssignableUsersQuery,
  usePublishedChecklistsCatalogQuery,
} from '@/features/preventive-maintenance/hooks/usePmQueries';
import { useAuthStore } from '@/store/auth.store';

import { workOrdersApi } from '../api/workOrders.api';
import { WorkOrderStatusBadge } from '../components/WorkOrderStatusBadge';
import {
  useWorkOrderExecutionQuery,
  useWorkOrderSubmissionsQuery,
} from '../hooks/useWorkOrderQueries';
import type {
  WorkOrderCheckpointEvidence,
  WorkOrderCheckpointResponse,
  WorkOrderSubmissionListParams,
  WorkOrderSubmissionSummary,
} from '../types/execution.types';
import type { WorkOrderCheckpointSnapshot } from '../types/workOrder.types';
import { formatDateTime, formatSourceLabel } from '../utils/workOrderStatus';

const SUBMISSION_STATUS_OPTIONS = ['COMPLETED', 'VERIFIED', 'CLOSED'] as const;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatResponseValue(
  rule: WorkOrderCheckpointSnapshot,
  resp: WorkOrderCheckpointResponse | undefined
): string {
  if (!resp) return 'Not answered';
  if (rule.response_type === 'BOOLEAN') {
    if (resp.boolean_value === true) return 'Yes';
    if (resp.boolean_value === false) return 'No';
    return 'Not answered';
  }
  if (rule.response_type === 'NUMERIC') {
    return resp.numeric_value !== null && resp.numeric_value !== undefined
      ? String(resp.numeric_value)
      : 'Not answered';
  }
  return resp.text_value && resp.text_value.trim() ? resp.text_value : 'Not answered';
}

function EvidenceTypeIcon({ type }: { type: WorkOrderCheckpointEvidence['evidence_type'] }) {
  if (type === 'PHOTO') return <ImageIcon className="h-3.5 w-3.5 text-info" />;
  if (type === 'VIDEO') return <Film className="h-3.5 w-3.5 text-warning" />;
  return <FileText className="h-3.5 w-3.5 text-primary" />;
}

export function SubmissionHistoryPage() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const permissions = user?.effective_permissions ?? [];

  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [assigneeTypeFilter, setAssigneeTypeFilter] = useState<'' | 'USER' | 'TEAM'>('');
  const [assetFilter, setAssetFilter] = useState('');
  const [submittedByFilter, setSubmittedByFilter] = useState('');
  const [teamFilter, setTeamFilter] = useState('');
  const [checklistFilter, setChecklistFilter] = useState('');
  const [submittedFrom, setSubmittedFrom] = useState('');
  const [submittedTo, setSubmittedTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [selectedSubmission, setSelectedSubmission] =
    useState<WorkOrderSubmissionSummary | null>(null);
  const [downloadingEvidenceId, setDownloadingEvidenceId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const hasScopedView =
    permissions.includes('work_orders.view_scoped') ||
    permissions.includes('work_orders.assign') ||
    permissions.includes('work_orders.approve') ||
    permissions.includes('work_orders.verify') ||
    permissions.includes('work_orders.close');

  const canReadAssets = permissions.includes('assets.read');
  const canReadUsers = hasScopedView && permissions.includes('users.read');
  const canReadTeams = hasScopedView && permissions.includes('teams.read');
  const canViewChecklists = permissions.includes('checklists.templates.view');

  const assetsQuery = usePmAssignableAssetsQuery(canReadAssets);
  const usersQuery = usePmAssignableUsersQuery(canReadUsers);
  const teamsQuery = usePmAssignableTeamsQuery(canReadTeams);
  const checklistsQuery = usePublishedChecklistsCatalogQuery(canViewChecklists);

  const queryParams = useMemo<WorkOrderSubmissionListParams>(
    () => ({
      search: searchInput.trim() || undefined,
      status: statusFilter || undefined,
      assignee_type: assigneeTypeFilter || undefined,
      asset_id: assetFilter || undefined,
      submitted_by_user_id: submittedByFilter || undefined,
      assignee_team_id: teamFilter || undefined,
      checklist_template_id: checklistFilter || undefined,
      submitted_from: submittedFrom ? `${submittedFrom}T00:00:00Z` : undefined,
      submitted_to: submittedTo ? `${submittedTo}T23:59:59Z` : undefined,
      page,
      page_size: pageSize,
    }),
    [
      searchInput,
      statusFilter,
      assigneeTypeFilter,
      assetFilter,
      submittedByFilter,
      teamFilter,
      checklistFilter,
      submittedFrom,
      submittedTo,
      page,
      pageSize,
    ]
  );

  const submissionsQuery = useWorkOrderSubmissionsQuery(queryParams);
  const detailQuery = useWorkOrderExecutionQuery(
    selectedSubmission?.work_order_id,
    Boolean(selectedSubmission)
  );

  const hasFilters = Boolean(
    searchInput ||
      statusFilter ||
      assigneeTypeFilter ||
      assetFilter ||
      submittedByFilter ||
      teamFilter ||
      checklistFilter ||
      submittedFrom ||
      submittedTo
  );

  const clearFilters = () => {
    setSearchInput('');
    setStatusFilter('');
    setAssigneeTypeFilter('');
    setAssetFilter('');
    setSubmittedByFilter('');
    setTeamFilter('');
    setChecklistFilter('');
    setSubmittedFrom('');
    setSubmittedTo('');
    setPage(1);
  };

  const handleDownloadEvidence = async (ev: WorkOrderCheckpointEvidence) => {
    setDownloadError(null);
    setDownloadingEvidenceId(ev.id);
    try {
      const blob = await workOrdersApi.downloadExecutionEvidence(ev.work_order_id, ev.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = ev.file_name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError(`Unable to download "${ev.file_name}". Please verify your permissions.`);
    } finally {
      setDownloadingEvidenceId(null);
    }
  };

  const detailData = detailQuery.data;
  const groupedChecklists = useMemo(() => {
    if (!detailData?.work_order.checklist) return [];
    const checklist = detailData.work_order.checklist;
    const sources = checklist.checklist_sources_snapshot ?? [];
    const rules = checklist.checkpoint_rules_snapshot ?? [];
    const responsesByKey = new Map<string, WorkOrderCheckpointResponse>();
    for (const r of detailData.responses) {
      responsesByKey.set(`${r.checklist_template_version_id}:${r.template_checkpoint_id}`, r);
    }
    const evidenceByKey = new Map<string, WorkOrderCheckpointEvidence[]>();
    for (const ev of detailData.evidence) {
      const k = `${ev.checklist_template_version_id}:${ev.template_checkpoint_id}`;
      const existing = evidenceByKey.get(k) ?? [];
      existing.push(ev);
      evidenceByKey.set(k, existing);
    }

    if (sources.length === 0) {
      return [
        {
          key: checklist.checklist_template_version_id,
          name: checklist.template_name_snapshot,
          code: checklist.template_code_snapshot,
          version: checklist.version_number_snapshot,
          items: rules.map((rule) => {
            const k = `${rule.checklist_template_version_id ?? checklist.checklist_template_version_id}:${rule.template_checkpoint_id}`;
            return {
              rule,
              response: responsesByKey.get(k),
              evidence: evidenceByKey.get(k) ?? [],
            };
          }),
        },
      ];
    }

    return sources.map((src) => ({
      key: src.checklist_template_version_id,
      name: src.checklist_template_name,
      code: src.checklist_template_code,
      version: src.checklist_version_number,
      items: rules
        .filter((r) => r.checklist_template_version_id === src.checklist_template_version_id)
        .map((rule) => {
          const k = `${rule.checklist_template_version_id ?? src.checklist_template_version_id}:${rule.template_checkpoint_id}`;
          return {
            rule,
            response: responsesByKey.get(k),
            evidence: evidenceByKey.get(k) ?? [],
          };
        }),
    }));
  }, [detailData]);

  const items = submissionsQuery.data?.items ?? [];
  const total = submissionsQuery.data?.total ?? 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6 text-primary" />
            Submission History
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {hasScopedView
              ? 'Read-only archive of submitted Work Order checklist responses and attached evidence.'
              : 'Read-only archive of your submitted Work Order checklist responses and attached evidence.'}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void submissionsQuery.refetch()}
          isLoading={submissionsQuery.isFetching}
        >
          <RefreshCw className="h-4 w-4 mr-1.5" />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <div className="rounded-lg border border-border bg-card p-4 shadow-card space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              placeholder="Search WO # or title..."
              aria-label="Search submissions"
              className="h-9 w-full rounded-md border border-border bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by status"
            className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">All Submitted Statuses</option>
            {SUBMISSION_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={assigneeTypeFilter}
            onChange={(e) => {
              setAssigneeTypeFilter(e.target.value as '' | 'USER' | 'TEAM');
              setPage(1);
            }}
            aria-label="Filter by assignment type"
            className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="">Direct &amp; Team</option>
            <option value="USER">Direct Only</option>
            <option value="TEAM">Team Only</option>
          </select>

          {canReadAssets && (
            <select
              value={assetFilter}
              onChange={(e) => {
                setAssetFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by asset"
              className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All Assets</option>
              {(assetsQuery.data?.items ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.asset_code} — {a.name}
                </option>
              ))}
            </select>
          )}

          {canReadUsers && (
            <select
              value={submittedByFilter}
              onChange={(e) => {
                setSubmittedByFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by submitted technician"
              className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All Technicians</option>
              {(usersQuery.data?.items ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || u.email}
                </option>
              ))}
            </select>
          )}

          {canReadTeams && (
            <select
              value={teamFilter}
              onChange={(e) => {
                setTeamFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by assigned team"
              className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All Teams</option>
              {(teamsQuery.data ?? []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}

          {canViewChecklists && (
            <select
              value={checklistFilter}
              onChange={(e) => {
                setChecklistFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter by checklist"
              className="h-9 rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="">All Checklists</option>
              {(checklistsQuery.data ?? []).map((c) => (
                <option key={c.checklistId} value={c.checklistId}>
                  {c.checklistName}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-2">
            <input
              type="date"
              value={submittedFrom}
              onChange={(e) => {
                setSubmittedFrom(e.target.value);
                setPage(1);
              }}
              aria-label="Submitted from date"
              className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            <span className="text-xs text-muted-foreground">to</span>
            <input
              type="date"
              value={submittedTo}
              onChange={(e) => {
                setSubmittedTo(e.target.value);
                setPage(1);
              }}
              aria-label="Submitted to date"
              className="h-9 w-full rounded-md border border-border bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
          </div>
        </div>

        {hasFilters && (
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="h-3.5 w-3.5 mr-1" />
              Clear filters
            </Button>
          </div>
        )}
      </div>

      {/* Error */}
      {submissionsQuery.isError && (
        <Alert type="error" title="Unable to load Submission History">
          {(submissionsQuery.error as { message?: string } | null)?.message ||
            'An unexpected error occurred while loading submitted Work Orders.'}
        </Alert>
      )}

      {/* Table */}
      <div className="rounded-lg border border-border bg-card shadow-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3">Work Order</th>
                <th className="px-4 py-3">Asset</th>
                <th className="px-4 py-3">Submitted By</th>
                <th className="px-4 py-3">Assignment</th>
                <th className="px-4 py-3">Checklist Summary</th>
                <th className="px-4 py-3">Evidence</th>
                <th className="px-4 py-3">Submitted At</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {submissionsQuery.isLoading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                    Loading submission history...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-muted-foreground">
                    No submitted Work Order executions match your current filters.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={row.work_order_id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono text-xs font-semibold text-foreground">
                        {row.work_order_number}
                      </div>
                      <div className="text-xs text-muted-foreground line-clamp-1 max-w-[220px]">
                        {row.title}
                      </div>
                      <div className="mt-1 text-[11px] font-mono text-muted-foreground">
                        {formatSourceLabel(row.source_type)}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="font-mono text-xs text-foreground">
                        {row.asset_code ?? '—'}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {row.asset_name ?? 'Asset'}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top text-xs text-foreground">
                      {row.submitted_by_name ?? '—'}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="text-xs text-foreground">{row.assignee_name ?? '—'}</div>
                      {row.assignee_type && (
                        <span className="inline-flex mt-0.5 items-center rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {row.assignee_type === 'TEAM' ? 'Team' : 'Direct'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top font-mono tabular-nums text-xs">
                      <div>
                        {row.checklist_count} checklist{row.checklist_count === 1 ? '' : 's'} ·{' '}
                        {row.checkpoint_count} pts
                      </div>
                      <div className="text-muted-foreground">
                        Required: {row.required_answered}/{row.required_checkpoints}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top font-mono tabular-nums text-xs text-foreground">
                      {row.evidence_count} file{row.evidence_count === 1 ? '' : 's'}
                    </td>
                    <td className="px-4 py-3 align-top font-mono tabular-nums text-xs text-muted-foreground">
                      {formatDateTime(row.submitted_at)}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <WorkOrderStatusBadge status={row.status} />
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setDownloadError(null);
                          setSelectedSubmission(row);
                        }}
                      >
                        View Submission
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TablePagination
          page={page}
          pageSize={pageSize}
          total={total}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setPageSize(next);
            setPage(1);
          }}
        />
      </div>

      {/* Read-Only Submission Detail Modal */}
      <Modal
        isOpen={Boolean(selectedSubmission)}
        onClose={() => setSelectedSubmission(null)}
        className="max-w-4xl w-full p-6"
      >
        {selectedSubmission && (
          <div className="space-y-5">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h2 className="font-display text-lg font-semibold text-foreground">
                Submission Record — {selectedSubmission.work_order_number}
              </h2>
              <button
                type="button"
                onClick={() => setSelectedSubmission(null)}
                aria-label="Close submission modal"
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {/* Summary header */}
            <div className="rounded-lg border border-border bg-muted/30 p-3.5 grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
              <div>
                <div className="text-muted-foreground">Work Order</div>
                <div className="font-medium text-foreground mt-0.5">
                  {selectedSubmission.title}
                </div>
                <div className="mt-1">
                  <WorkOrderStatusBadge status={selectedSubmission.status} />
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Asset &amp; Assignment</div>
                <div className="font-mono text-foreground mt-0.5">
                  {selectedSubmission.asset_code} — {selectedSubmission.asset_name}
                </div>
                <div className="text-muted-foreground mt-0.5">
                  {selectedSubmission.assignee_type === 'TEAM' ? 'Team' : 'Direct'}:{' '}
                  {selectedSubmission.assignee_name ?? '—'}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">Submitted</div>
                <div className="text-foreground mt-0.5">
                  By: {selectedSubmission.submitted_by_name ?? '—'}
                </div>
                <div className="font-mono tabular-nums text-muted-foreground mt-0.5">
                  {formatDateTime(selectedSubmission.submitted_at)}
                </div>
              </div>
            </div>

            {downloadError && <Alert type="error">{downloadError}</Alert>}

            {detailQuery.isLoading && (
              <div className="py-8 text-center text-sm text-muted-foreground">
                Loading submitted checkpoint responses and evidence...
              </div>
            )}

            {detailQuery.isError && (
              <Alert type="error" title="Unable to load submission details">
                {(detailQuery.error as { message?: string } | null)?.message ||
                  'Could not retrieve submitted responses for this Work Order.'}
              </Alert>
            )}

            {detailData && (
              <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-1">
                {groupedChecklists.map((group) => (
                  <div
                    key={group.key}
                    className="rounded-lg border border-border bg-card overflow-hidden"
                  >
                    <div className="border-b border-border bg-muted/40 px-4 py-2.5 flex items-center justify-between">
                      <div>
                        <span className="font-mono text-xs text-muted-foreground mr-2">
                          {group.code}
                        </span>
                        <span className="text-sm font-semibold text-foreground">
                          {group.name}
                        </span>
                      </div>
                      <span className="font-mono text-xs text-muted-foreground">
                        v{group.version} · {group.items.length} checkpoints
                      </span>
                    </div>

                    <div className="divide-y divide-border">
                      {group.items.map(({ rule, response, evidence }) => (
                        <div
                          key={`${rule.checklist_template_version_id}:${rule.template_checkpoint_id}`}
                          className="p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-primary">
                                  {rule.checkpoint_code}
                                </span>
                                <span className="rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                  {rule.response_type}
                                </span>
                                {rule.is_required && (
                                  <span className="rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] text-warning">
                                    Compulsory
                                  </span>
                                )}
                              </div>
                              <p className="text-sm text-foreground mt-1">
                                {rule.prompt}
                              </p>
                            </div>
                            <div className="text-right">
                              <div className="text-[11px] text-muted-foreground">
                                Submitted Response
                              </div>
                              <div className="font-mono text-sm font-semibold text-foreground">
                                {formatResponseValue(rule, response)}
                              </div>
                            </div>
                          </div>

                          {response?.remarks && (
                            <div className="rounded bg-muted/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                              <span className="font-medium text-foreground">Remarks:</span>{' '}
                              {response.remarks}
                            </div>
                          )}

                          {evidence.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-1">
                              {evidence.map((ev) => (
                                <Button
                                  key={ev.id}
                                  variant="outline"
                                  size="sm"
                                  isLoading={downloadingEvidenceId === ev.id}
                                  onClick={() => void handleDownloadEvidence(ev)}
                                >
                                  <EvidenceTypeIcon type={ev.evidence_type} />
                                  <span className="ml-1.5 max-w-[180px] truncate">
                                    {ev.file_name}
                                  </span>
                                  <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                                    ({formatBytes(ev.file_size_bytes)})
                                  </span>
                                  <Download className="h-3.5 w-3.5 ml-1.5" />
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between border-t border-border pt-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const id = selectedSubmission.work_order_id;
                  setSelectedSubmission(null);
                  navigate(`/work-orders/${id}`);
                }}
              >
                <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                Open Work Order Lifecycle
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setSelectedSubmission(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
