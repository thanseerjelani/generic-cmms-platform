import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Edit3,
  Pause,
  Play,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useState } from 'react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils';

import {
  useActivateAssignmentBatchMutation,
  useArchiveAssignmentBatchMutation,
  usePauseAssignmentBatchMutation,
  useResumeAssignmentBatchMutation,
  useValidateAssignmentBatchMutation,
} from '../hooks/usePmMutations';
import { useAssignmentBatchDetailQuery, useAssignmentBatchesQuery } from '../hooks/usePmQueries';
import type { AssignmentBatchDetail, AssignmentBatchSummary } from '../types/pm.types';

interface AssignmentBatchesDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onEditDraft: (batch: AssignmentBatchDetail) => void;
  onFeedback: (msg: string) => void;
}

function batchStatusBadge(status: AssignmentBatchSummary['status']): string {
  switch (status) {
    case 'ACTIVE':
      return 'bg-success/10 text-success border-success/30';
    case 'PARTIALLY_ACTIVE':
    case 'PAUSED':
      return 'bg-warning/10 text-warning border-warning/30';
    case 'ARCHIVED':
      return 'bg-muted text-muted-foreground border-border';
    default:
      return 'bg-info/10 text-info border-info/30';
  }
}

export function AssignmentBatchesDrawer({
  isOpen,
  onClose,
  onEditDraft,
  onFeedback,
}: AssignmentBatchesDrawerProps) {
  const { data: batchesPage, isLoading } = useAssignmentBatchesQuery({ page: 1, page_size: 50 }, isOpen);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const { data: batchDetail } = useAssignmentBatchDetailQuery(selectedBatchId, isOpen);

  const validateMut = useValidateAssignmentBatchMutation();
  const activateMut = useActivateAssignmentBatchMutation();
  const pauseMut = usePauseAssignmentBatchMutation();
  const resumeMut = useResumeAssignmentBatchMutation();
  const archiveMut = useArchiveAssignmentBatchMutation();

  const [actionError, setActionError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    type: 'activate' | 'partial_activate' | 'pause' | 'resume' | 'archive';
    batchId: string;
    batchCode: string;
  } | null>(null);

  const runConfirmedAction = async () => {
    if (!confirmState) return;
    setActionError(null);
    try {
      if (confirmState.type === 'activate') {
        await activateMut.mutateAsync({ batchId: confirmState.batchId, allowPartialActivation: false });
        onFeedback(`Batch ${confirmState.batchCode} activated.`);
      } else if (confirmState.type === 'partial_activate') {
        await activateMut.mutateAsync({ batchId: confirmState.batchId, allowPartialActivation: true });
        onFeedback(`Batch ${confirmState.batchCode} partially activated.`);
      } else if (confirmState.type === 'pause') {
        await pauseMut.mutateAsync(confirmState.batchId);
        onFeedback(`Batch ${confirmState.batchCode} paused.`);
      } else if (confirmState.type === 'resume') {
        await resumeMut.mutateAsync(confirmState.batchId);
        onFeedback(`Batch ${confirmState.batchCode} resumed.`);
      } else {
        await archiveMut.mutateAsync(confirmState.batchId);
        onFeedback(`Batch ${confirmState.batchCode} archived.`);
      }
      setConfirmState(null);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
      setActionError(typeof detail === 'string' ? detail : 'Batch action failed.');
      setConfirmState(null);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        className="max-w-4xl w-full p-0 overflow-hidden"
      >
        <div className="flex max-h-[88vh] flex-col bg-card text-card-foreground">
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <div>
              <h2 className="font-display text-base font-semibold text-foreground">
                PM Assignment Batches
              </h2>
              <p className="text-xs text-muted-foreground">
                Inspect multi-checklist sources, validate Core eligibility, and manage batch lifecycle
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md p-1 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {actionError && <Alert type="error">{actionError}</Alert>}

            {isLoading ? (
              <div className="py-10 text-center text-xs text-muted-foreground">
                Loading assignment batches...
              </div>
            ) : (batchesPage?.items ?? []).length === 0 ? (
              <div className="rounded-md border border-dashed border-border py-10 text-center text-xs text-muted-foreground">
                No PM assignment batches created yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {(batchesPage?.items ?? []).map((b) => {
                  const isExpanded = selectedBatchId === b.id;
                  return (
                    <div key={b.id} className="rounded-md border border-border bg-background p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-primary">
                              {b.batch_code}
                            </span>
                            {b.name && b.name !== b.batch_code && (
                              <span className="text-sm font-semibold text-foreground">{b.name}</span>
                            )}
                            <span
                              className={cn(
                                'rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium',
                                batchStatusBadge(b.status)
                              )}
                            >
                              {b.status}
                            </span>
                            {b.is_multi_checklist && (
                              <span className="rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] text-warning">
                                Multi-Checklist ({b.checklist_sources.length})
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-3 text-xs text-muted-foreground">
                            <span>
                              Assignee:{' '}
                              <strong className="text-foreground">
                                {b.assignee_name_snapshot || b.assignee_type}
                              </strong>
                            </span>
                            <span className="font-mono">
                              {b.asset_count} machine(s) · {b.checkpoint_rule_count} checkpoint(s)
                            </span>
                            <span className="font-mono">Start: {b.effective_start_date}</span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setSelectedBatchId(isExpanded ? null : b.id)}
                          >
                            {isExpanded ? 'Hide' : 'Details'}
                          </Button>
                          {b.status === 'DRAFT' && (
                            <>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                isLoading={validateMut.isPending}
                                onClick={async () => {
                                  setActionError(null);
                                  const res = await validateMut.mutateAsync(b.id);
                                  onFeedback(
                                    res.can_activate_all
                                      ? `${b.batch_code}: Ready to activate (${res.valid_asset_count} valid).`
                                      : res.compatibility_error ||
                                        `${b.batch_code}: ${res.valid_asset_count} valid, ${res.invalid_asset_count} invalid.`
                                  );
                                }}
                              >
                                <ShieldCheck className="mr-1 h-3.5 w-3.5" /> Validate
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="primary"
                                disabled={b.activation_compatibility_blocked}
                                onClick={() =>
                                  setConfirmState({
                                    type: 'activate',
                                    batchId: b.id,
                                    batchCode: b.batch_code,
                                  })
                                }
                              >
                                <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> Activate
                              </Button>
                            </>
                          )}
                          {(b.status === 'ACTIVE' || b.status === 'PARTIALLY_ACTIVE') && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setConfirmState({
                                  type: 'pause',
                                  batchId: b.id,
                                  batchCode: b.batch_code,
                                })
                              }
                            >
                              <Pause className="mr-1 h-3.5 w-3.5" /> Pause
                            </Button>
                          )}
                          {b.status === 'PAUSED' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setConfirmState({
                                  type: 'resume',
                                  batchId: b.id,
                                  batchCode: b.batch_code,
                                })
                              }
                            >
                              <Play className="mr-1 h-3.5 w-3.5" /> Resume
                            </Button>
                          )}
                          {b.status !== 'ARCHIVED' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() =>
                                setConfirmState({
                                  type: 'archive',
                                  batchId: b.id,
                                  batchCode: b.batch_code,
                                })
                              }
                            >
                              <Archive className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </div>

                      {b.activation_compatibility_blocked && b.activation_compatibility_reason && (
                        <div className="mt-2 flex items-start gap-1.5 rounded border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-[11px] text-warning">
                          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          <span>{b.activation_compatibility_reason}</span>
                        </div>
                      )}

                      {isExpanded && batchDetail && batchDetail.id === b.id && (
                        <div className="mt-3 border-t border-border pt-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap gap-1.5">
                              {batchDetail.checklist_sources.map((src) => (
                                <span
                                  key={src.id}
                                  className="rounded border border-border bg-muted/40 px-2 py-0.5 font-mono text-[11px]"
                                >
                                  {src.checklist_template_name_snapshot} v
                                  {src.checklist_version_number_snapshot}
                                </span>
                              ))}
                            </div>
                            {batchDetail.status === 'DRAFT' && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => {
                                  onEditDraft(batchDetail);
                                  onClose();
                                }}
                              >
                                <Edit3 className="mr-1 h-3.5 w-3.5" /> Edit Draft
                              </Button>
                            )}
                          </div>
                          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                            {batchDetail.batch_assets.map((ba) => (
                              <div
                                key={ba.id}
                                className="flex items-center justify-between rounded border border-border/60 bg-card px-2.5 py-1.5"
                              >
                                <span className="truncate">
                                  {ba.asset_name_snapshot || ba.asset_code_snapshot || ba.asset_id}
                                </span>
                                <span className="font-mono text-[10px] text-muted-foreground">
                                  {ba.validation_status} / {ba.activation_status}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmState)}
        onClose={() => setConfirmState(null)}
        onConfirm={runConfirmedAction}
        title={
          confirmState?.type === 'archive'
            ? `Archive ${confirmState.batchCode}?`
            : confirmState?.type === 'pause'
              ? `Pause ${confirmState.batchCode}?`
              : confirmState?.type === 'resume'
                ? `Resume ${confirmState.batchCode}?`
                : `Activate ${confirmState?.batchCode}?`
        }
        description={
          confirmState?.type === 'archive'
            ? 'Archiving stops future schedule evaluation while preserving historical occurrences.'
            : confirmState?.type === 'activate'
              ? 'Activation validates all assets and initializes asset-level PM schedules.'
              : 'Confirm this batch lifecycle transition.'
        }
        variant={confirmState?.type === 'archive' ? 'destructive' : 'primary'}
        confirmText="Confirm"
      />
    </>
  );
}
