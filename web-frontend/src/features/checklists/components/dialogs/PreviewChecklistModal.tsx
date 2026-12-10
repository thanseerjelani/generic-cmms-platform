import { useEffect, useState } from 'react';
import { Eye, Loader2, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  ResponseTypeBadge,
  VersionStateBadge,
} from '@/features/checklists/components/TemplateStatusBadge';
import { useChecklistDetailQuery } from '@/features/checklists/hooks/useChecklistsQueries';
import type { ChecklistSummary } from '@/features/checklists/types/checklist.types';
import {
  extractChecklistApiError,
  formatChecklistTimestamp,
} from '@/features/checklists/utils/checklist.utils';

export interface PreviewChecklistModalProps {
  checklist: ChecklistSummary | null;
  onClose: () => void;
}

export function PreviewChecklistModal({ checklist, onClose }: PreviewChecklistModalProps) {
  const isOpen = Boolean(checklist);
  const [viewMode, setViewMode] = useState<'published' | 'draft'>('published');

  const detailQuery = useChecklistDetailQuery(checklist?.id, isOpen);
  const detail = detailQuery.data;

  const hasPublished = Boolean(detail?.current_published_version_id);
  const hasDraft = Boolean(detail?.active_draft_version);

  useEffect(() => {
    if (checklist) {
      setViewMode(checklist.current_published_version_id ? 'published' : 'draft');
    }
  }, [checklist]);

  // Normal published checklist preview shows the published version; unpublished shows draft.
  const displayedVersion =
    viewMode === 'draft' && detail?.active_draft_version
      ? detail.active_draft_version
      : detail?.current_version ?? detail?.active_draft_version ?? null;

  const checkpoints = displayedVersion?.checkpoints ?? [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-5xl p-0 overflow-hidden"
      data-testid="preview-checklist-modal"
    >
      <div className="flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Eye className="h-5 w-5 text-info" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">
              Preview Checklist
            </h2>
            {displayedVersion && (
              <VersionStateBadge
                state={displayedVersion.state}
                versionNumber={displayedVersion.version_number}
              />
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview checklist modal"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {detailQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Loading checklist preview…</span>
            </div>
          ) : detailQuery.isError ? (
            <Alert type="error" title="Could not load checklist">
              {extractChecklistApiError(detailQuery.error, 'Failed to load checklist preview.')}
            </Alert>
          ) : detail && displayedVersion ? (
            <>
              {/* Published vs Unpublished Draft Switcher (only when both exist) */}
              {hasPublished && hasDraft && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-4 py-2.5 text-xs">
                  <span className="text-foreground">
                    This checklist has an unpublished draft (v
                    {detail.active_draft_version?.version_number}). Preview defaults to the active
                    published version.
                  </span>
                  <div className="inline-flex rounded-md border border-border bg-card p-0.5">
                    <button
                      type="button"
                      onClick={() => setViewMode('published')}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        viewMode === 'published'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Published (v{detail.current_published_version_number})
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('draft')}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                        viewMode === 'draft'
                          ? 'bg-primary text-primary-foreground'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Draft (v{detail.active_draft_version?.version_number})
                    </button>
                  </div>
                </div>
              )}

              {/* Summary Banner */}
              <div className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-muted/40 p-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Checklist Name</p>
                  <p className="mt-1 text-sm font-semibold text-foreground">
                    {displayedVersion.title_snapshot}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Description</p>
                  <p className="mt-1 text-sm text-foreground">
                    {displayedVersion.description_snapshot || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-xs font-medium text-muted-foreground">Created</p>
                  <p className="mt-1 font-mono text-sm text-foreground tabular-nums">
                    {formatChecklistTimestamp(detail.created_at)}
                  </p>
                </div>
              </div>

              {/* Checkpoints Read-Only Table */}
              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-foreground">
                  Checkpoints ({checkpoints.length})
                </h3>

                {checkpoints.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border bg-muted/20 p-8 text-center text-sm text-muted-foreground">
                    No checkpoints are defined in this version yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[680px] text-left text-sm">
                      <thead className="bg-muted/50 border-b border-border text-xs font-semibold text-muted-foreground">
                        <tr>
                          <th className="w-12 px-3 py-2.5">#</th>
                          <th className="w-32 px-3 py-2.5">Code</th>
                          <th className="px-3 py-2.5">Checkpoint</th>
                          <th className="w-28 px-3 py-2.5">Type</th>
                          <th className="w-32 px-3 py-2.5">Expected</th>
                          <th className="w-52 px-3 py-2.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {checkpoints.map((cp, index) => (
                          <tr key={cp.id} className="bg-card hover:bg-muted/20 transition-colors">
                            <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground tabular-nums">
                              {index + 1}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs font-semibold text-foreground">
                              {cp.code}
                            </td>
                            <td className="px-3 py-2.5 text-xs font-medium text-foreground">
                              {cp.prompt_snapshot}
                            </td>
                            <td className="px-3 py-2.5">
                              <ResponseTypeBadge responseType={cp.response_type} />
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-foreground">
                              {cp.expected_value || '—'}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-muted-foreground">
                              {cp.instructions || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-border bg-muted/20 px-6 py-4">
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
