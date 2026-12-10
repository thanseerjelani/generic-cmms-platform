import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import {
  ResponseTypeBadge,
  VersionStateBadge,
} from '@/features/checklists/components/TemplateStatusBadge';
import {
  useCreateDraftFromPublishedMutation,
  usePublishVersionMutation,
  useUpdateDraftVersionMutation,
} from '@/features/checklists/hooks/useChecklistMutations';
import { useChecklistDetailQuery } from '@/features/checklists/hooks/useChecklistsQueries';
import type {
  ChecklistSummary,
  CheckpointResponseType,
} from '@/features/checklists/types/checklist.types';
import {
  extractChecklistApiError,
  RESPONSE_TYPE_OPTIONS,
  validateExpectedValueForType,
} from '@/features/checklists/utils/checklist.utils';

interface EditableCheckpointRow {
  localKey: string;
  source_library_item_id: string | null;
  code: string;
  prompt_snapshot: string;
  response_type: CheckpointResponseType;
  expected_value: string;
  instructions: string;
  is_required: boolean;
}

export interface EditChecklistModalProps {
  checklist: ChecklistSummary | null;
  canPublish: boolean;
  onClose: () => void;
}

export function EditChecklistModal({ checklist, canPublish, onClose }: EditChecklistModalProps) {
  const isOpen = Boolean(checklist);
  const detailQuery = useChecklistDetailQuery(checklist?.id, isOpen);
  const createDraftMutation = useCreateDraftFromPublishedMutation();
  const updateDraftMutation = useUpdateDraftVersionMutation();
  const publishMutation = usePublishVersionMutation();

  const [draftVersionId, setDraftVersionId] = useState<string | null>(null);
  const [draftVersionNumber, setDraftVersionNumber] = useState<number | null>(null);
  const [wasBranchedFromPublished, setWasBranchedFromPublished] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<EditableCheckpointRow[]>([]);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editBuffer, setEditBuffer] = useState<EditableCheckpointRow | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);

  const initializedForChecklistRef = useRef<string | null>(null);
  const rowSeqRef = useRef(0);

  const nextLocalKey = () => {
    rowSeqRef.current += 1;
    return `row-${rowSeqRef.current}`;
  };

  // Reset local state whenever checklist target changes or modal closes
  useEffect(() => {
    if (!checklist) {
      initializedForChecklistRef.current = null;
      setDraftVersionId(null);
      setDraftVersionNumber(null);
      setWasBranchedFromPublished(false);
      setEditingKey(null);
      setEditBuffer(null);
      setRowError(null);
      setFormError(null);
      setShowPublishConfirm(false);
    }
  }, [checklist]);

  // Load active draft if one exists, otherwise load published version into local state lazily
  // (only branching a new draft in the database when the user actually saves changes).
  useEffect(() => {
    if (!checklist || !detailQuery.data) return;
    if (initializedForChecklistRef.current === checklist.id) return;

    const detail = detailQuery.data;
    const sourceVersion = detail.active_draft_version ?? detail.current_version;
    if (!sourceVersion) return;

    initializedForChecklistRef.current = checklist.id;
    if (detail.active_draft_version) {
      setDraftVersionId(detail.active_draft_version.id);
      setDraftVersionNumber(detail.active_draft_version.version_number);
      setWasBranchedFromPublished(Boolean(detail.current_published_version_id));
    } else {
      setDraftVersionId(null);
      setDraftVersionNumber(sourceVersion.version_number + 1);
      setWasBranchedFromPublished(true);
    }

    setTitle(sourceVersion.title_snapshot);
    setDescription(sourceVersion.description_snapshot ?? '');
    setRows(
      sourceVersion.checkpoints.map((cp) => ({
        localKey: cp.id,
        source_library_item_id: cp.source_library_item_id,
        code: cp.code,
        prompt_snapshot: cp.prompt_snapshot,
        response_type: cp.response_type,
        expected_value: cp.expected_value ?? '',
        instructions: cp.instructions ?? '',
        is_required: cp.is_required,
      }))
    );
  }, [checklist, detailQuery.data]);

  const isBusy =
    updateDraftMutation.isPending || publishMutation.isPending || createDraftMutation.isPending;

  const handleClose = () => {
    if (isBusy) return;
    onClose();
  };

  const startInlineEdit = (row: EditableCheckpointRow) => {
    setRowError(null);
    setEditingKey(row.localKey);
    setEditBuffer({ ...row });
  };

  const cancelInlineEdit = () => {
    // If cancelling a freshly added blank row, remove it
    if (editingKey) {
      const target = rows.find((r) => r.localKey === editingKey);
      if (target && !target.code.trim() && !target.prompt_snapshot.trim()) {
        setRows((prev) => prev.filter((r) => r.localKey !== editingKey));
      }
    }
    setEditingKey(null);
    setEditBuffer(null);
    setRowError(null);
  };

  const commitInlineEdit = () => {
    if (!editBuffer || !editingKey) return false;
    const cleanedCode = editBuffer.code.trim().toUpperCase();
    const cleanedPrompt = editBuffer.prompt_snapshot.trim();

    if (!cleanedCode) {
      setRowError('Checkpoint code is required.');
      return false;
    }
    if (!cleanedPrompt) {
      setRowError('Checkpoint description is required.');
      return false;
    }
    const expErr = validateExpectedValueForType(
      editBuffer.response_type,
      editBuffer.expected_value
    );
    if (expErr) {
      setRowError(expErr);
      return false;
    }
    const duplicate = rows.some(
      (r) => r.localKey !== editingKey && r.code.trim().toUpperCase() === cleanedCode
    );
    if (duplicate) {
      setRowError(`Checkpoint code "${cleanedCode}" already exists in this checklist.`);
      return false;
    }

    setRows((prev) =>
      prev.map((r) =>
        r.localKey === editingKey
          ? {
              ...editBuffer,
              code: cleanedCode,
              prompt_snapshot: cleanedPrompt,
              expected_value: editBuffer.expected_value.trim(),
              instructions: editBuffer.instructions.trim(),
            }
          : r
      )
    );
    setEditingKey(null);
    setEditBuffer(null);
    setRowError(null);
    return true;
  };

  const handleAddInlineRow = () => {
    if (editingKey && !commitInlineEdit()) return;
    const newRow: EditableCheckpointRow = {
      localKey: nextLocalKey(),
      source_library_item_id: null,
      code: '',
      prompt_snapshot: '',
      response_type: 'BOOLEAN',
      expected_value: 'Yes',
      instructions: '',
      is_required: true,
    };
    setRows((prev) => [...prev, newRow]);
    setEditingKey(newRow.localKey);
    setEditBuffer({ ...newRow });
    setRowError(null);
  };

  const handleRemoveRow = (localKey: string) => {
    if (editingKey === localKey) {
      setEditingKey(null);
      setEditBuffer(null);
      setRowError(null);
    }
    setRows((prev) => prev.filter((r) => r.localKey !== localKey));
  };

  const handleMoveRow = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= rows.length) return;
    setRows((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(targetIdx, 0, moved);
      return copy;
    });
  };

  const validateAndBuildPayload = () => {
    setFormError(null);

    let effectiveRows = rows;
    if (editingKey && editBuffer) {
      const cleanedCode = editBuffer.code.trim().toUpperCase();
      const cleanedPrompt = editBuffer.prompt_snapshot.trim();
      if (!cleanedCode) {
        setRowError('Checkpoint code is required.');
        return null;
      }
      if (!cleanedPrompt) {
        setRowError('Checkpoint description is required.');
        return null;
      }
      const expErr = validateExpectedValueForType(
        editBuffer.response_type,
        editBuffer.expected_value
      );
      if (expErr) {
        setRowError(expErr);
        return null;
      }
      effectiveRows = rows.map((r) =>
        r.localKey === editingKey
          ? {
              ...editBuffer,
              code: cleanedCode,
              prompt_snapshot: cleanedPrompt,
              expected_value: editBuffer.expected_value.trim(),
              instructions: editBuffer.instructions.trim(),
            }
          : r
      );
      setRows(effectiveRows);
      setEditingKey(null);
      setEditBuffer(null);
      setRowError(null);
    }

    const cleanedTitle = title.trim();
    if (!cleanedTitle) {
      setFormError('Checklist Name is required.');
      return null;
    }
    if (effectiveRows.length === 0) {
      setFormError('At least one checkpoint is required.');
      return null;
    }

    const seen = new Set<string>();
    for (const r of effectiveRows) {
      const code = r.code.trim().toUpperCase();
      if (!code || !r.prompt_snapshot.trim()) {
        setFormError('Every checkpoint must have a valid code and description.');
        return null;
      }
      if (seen.has(code)) {
        setFormError(`Duplicate checkpoint code "${code}".`);
        return null;
      }
      seen.add(code);
      const expErr = validateExpectedValueForType(r.response_type, r.expected_value);
      if (expErr) {
        setFormError(`Checkpoint ${code}: ${expErr}`);
        return null;
      }
    }

    return {
      title: cleanedTitle,
      description: description.trim() || null,
      checkpoints: effectiveRows.map((r) => ({
        source_library_item_id: r.source_library_item_id,
        code: r.code.trim().toUpperCase(),
        prompt_snapshot: r.prompt_snapshot.trim(),
        response_type: r.response_type,
        expected_value: r.expected_value.trim() || null,
        instructions: r.instructions.trim() || null,
        is_required: r.is_required,
      })),
    };
  };

  const ensureEditableDraftVersionId = async (): Promise<string | null> => {
    if (draftVersionId) return draftVersionId;
    const detail = detailQuery.data;
    if (!detail?.current_published_version_id) return null;

    const newDraft = await createDraftMutation.mutateAsync({
      checklistId: detail.id,
      payload: { source_version_id: detail.current_published_version_id },
    });
    setDraftVersionId(newDraft.id);
    setDraftVersionNumber(newDraft.version_number);
    return newDraft.id;
  };

  const handleSave = async () => {
    if (!checklist) return;
    const payload = validateAndBuildPayload();
    if (!payload) return;
    try {
      const targetDraftId = await ensureEditableDraftVersionId();
      if (!targetDraftId) {
        setFormError('No editable version is available for this checklist.');
        return;
      }
      await updateDraftMutation.mutateAsync({
        versionId: targetDraftId,
        checklistId: checklist.id,
        payload,
      });
      onClose();
    } catch (err) {
      setFormError(extractChecklistApiError(err, 'Failed to save checklist changes.'));
    }
  };

  const handleSaveAndPublish = async () => {
    if (!checklist) return;
    const payload = validateAndBuildPayload();
    if (!payload) {
      setShowPublishConfirm(false);
      return;
    }
    try {
      const targetDraftId = await ensureEditableDraftVersionId();
      if (!targetDraftId) {
        setShowPublishConfirm(false);
        setFormError('No editable version is available for this checklist.');
        return;
      }
      await updateDraftMutation.mutateAsync({
        versionId: targetDraftId,
        checklistId: checklist.id,
        payload,
      });
      await publishMutation.mutateAsync({
        versionId: targetDraftId,
        checklistId: checklist.id,
      });
      setShowPublishConfirm(false);
      onClose();
    } catch (err) {
      setShowPublishConfirm(false);
      setFormError(extractChecklistApiError(err, 'Failed to publish checklist draft.'));
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={handleClose}
        className="max-w-5xl p-0 overflow-hidden"
        data-testid="edit-checklist-modal"
      >
        <div className="flex flex-col max-h-[88vh]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-border px-6 py-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <Pencil className="h-5 w-5 text-warning" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Edit Checklist
              </h2>
              {draftVersionNumber !== null && (
                <VersionStateBadge state="DRAFT" versionNumber={draftVersionNumber} />
              )}
            </div>
            <button
              type="button"
              onClick={handleClose}
              disabled={isBusy}
              aria-label="Close edit checklist modal"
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
                <span>Loading checklist…</span>
              </div>
            ) : detailQuery.isError ? (
              <Alert type="error" title="Could not load checklist">
                {extractChecklistApiError(detailQuery.error, 'Failed to load checklist.')}
              </Alert>
            ) : (
              <>
                {wasBranchedFromPublished && (
                  <Alert type="info">
                    {draftVersionId
                      ? `Editing Draft v${draftVersionNumber ?? ''}. `
                      : `Saving changes will create Draft v${draftVersionNumber ?? ''}. `}
                    The active published version remains immutable and unaffected until you
                    explicitly publish.
                  </Alert>
                )}

                {formError && (
                  <Alert type="error" title="Unable to save changes">
                    {formError}
                  </Alert>
                )}

                {/* Metadata Inputs */}
                <div className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="edit-checklist-name"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      <span className="text-destructive mr-1">*</span>
                      Checklist Name
                    </label>
                    <input
                      id="edit-checklist-name"
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="edit-checklist-description"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      Description
                    </label>
                    <input
                      id="edit-checklist-description"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Enter description (optional)"
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                    />
                  </div>
                </div>

                {/* Checkpoints Table */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-foreground">
                      Checkpoints ({rows.length})
                    </h3>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleAddInlineRow}
                      disabled={isBusy}
                    >
                      <Plus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                      Add Checkpoint
                    </Button>
                  </div>

                  {rowError && <Alert type="error">{rowError}</Alert>}

                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full min-w-[760px] text-left text-sm">
                      <thead className="bg-muted/50 border-b border-border text-xs font-semibold text-muted-foreground">
                        <tr>
                          <th className="w-12 px-3 py-2.5">#</th>
                          <th className="w-28 px-2.5 py-2.5">Code</th>
                          <th className="px-2.5 py-2.5">Checkpoint</th>
                          <th className="w-28 px-2.5 py-2.5">Type</th>
                          <th className="w-28 px-2.5 py-2.5">Expected</th>
                          <th className="w-44 px-2.5 py-2.5">Remarks</th>
                          <th className="w-32 px-2.5 py-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {rows.map((row, index) => {
                          const isEditing = editingKey === row.localKey && editBuffer !== null;
                          return (
                            <tr
                              key={row.localKey}
                              className={isEditing ? 'bg-primary/5' : 'bg-card hover:bg-muted/20'}
                            >
                              <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground tabular-nums">
                                {index + 1}
                              </td>
                              {isEditing ? (
                                <>
                                  <td className="px-2 py-2">
                                    <input
                                      type="text"
                                      aria-label="Edit checkpoint code"
                                      value={editBuffer.code}
                                      onChange={(e) =>
                                        setEditBuffer({ ...editBuffer, code: e.target.value })
                                      }
                                      className="w-full rounded-md border border-input bg-background px-2 py-1 font-mono text-xs uppercase text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      type="text"
                                      aria-label="Edit checkpoint description"
                                      value={editBuffer.prompt_snapshot}
                                      onChange={(e) =>
                                        setEditBuffer({
                                          ...editBuffer,
                                          prompt_snapshot: e.target.value,
                                        })
                                      }
                                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <select
                                      aria-label="Edit checkpoint type"
                                      value={editBuffer.response_type}
                                      onChange={(e) =>
                                        setEditBuffer({
                                          ...editBuffer,
                                          response_type: e.target.value as CheckpointResponseType,
                                        })
                                      }
                                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                                    >
                                      {RESPONSE_TYPE_OPTIONS.map((opt) => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      type="text"
                                      aria-label="Edit checkpoint expected value"
                                      value={editBuffer.expected_value}
                                      onChange={(e) =>
                                        setEditBuffer({
                                          ...editBuffer,
                                          expected_value: e.target.value,
                                        })
                                      }
                                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-2">
                                    <input
                                      type="text"
                                      aria-label="Edit checkpoint remarks"
                                      value={editBuffer.instructions}
                                      onChange={(e) =>
                                        setEditBuffer({
                                          ...editBuffer,
                                          instructions: e.target.value,
                                        })
                                      }
                                      placeholder="Remarks / method"
                                      className="w-full rounded-md border border-input bg-background px-2 py-1 text-xs text-foreground"
                                    />
                                  </td>
                                  <td className="px-2 py-2 text-right">
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={commitInlineEdit}
                                        aria-label="Save checkpoint row"
                                        title="Save row"
                                        className="rounded-md p-1.5 text-success hover:bg-success/10 transition-colors"
                                      >
                                        <Check className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={cancelInlineEdit}
                                        aria-label="Cancel editing checkpoint row"
                                        title="Cancel row edit"
                                        className="rounded-md p-1.5 text-muted-foreground hover:bg-muted transition-colors"
                                      >
                                        <X className="h-4 w-4" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveRow(row.localKey)}
                                        aria-label={`Remove checkpoint ${row.code || index + 1}`}
                                        title="Remove checkpoint"
                                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10 transition-colors"
                                      >
                                        <Trash2 className="h-4 w-4" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              ) : (
                                <>
                                  <td className="px-2.5 py-2.5 font-mono text-xs font-semibold text-foreground">
                                    {row.code}
                                  </td>
                                  <td className="px-2.5 py-2.5 text-xs font-medium text-foreground">
                                    {row.prompt_snapshot}
                                  </td>
                                  <td className="px-2.5 py-2.5">
                                    <ResponseTypeBadge responseType={row.response_type} />
                                  </td>
                                  <td className="px-2.5 py-2.5 font-mono text-xs text-foreground">
                                    {row.expected_value || '—'}
                                  </td>
                                  <td className="px-2.5 py-2.5 text-xs text-muted-foreground">
                                    {row.instructions || '—'}
                                  </td>
                                  <td className="px-2.5 py-2.5 text-right">
                                    <div className="inline-flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => handleMoveRow(index, -1)}
                                        disabled={index === 0 || isBusy}
                                        aria-label={`Move checkpoint ${row.code} up`}
                                        title="Move up"
                                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 transition-colors"
                                      >
                                        <ArrowUp className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleMoveRow(index, 1)}
                                        disabled={index === rows.length - 1 || isBusy}
                                        aria-label={`Move checkpoint ${row.code} down`}
                                        title="Move down"
                                        className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 transition-colors"
                                      >
                                        <ArrowDown className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => startInlineEdit(row)}
                                        disabled={isBusy}
                                        aria-label={`Edit checkpoint ${row.code}`}
                                        title="Edit checkpoint"
                                        className="rounded-md p-1.5 text-info hover:bg-info/10 transition-colors"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveRow(row.localKey)}
                                        disabled={isBusy}
                                        aria-label={`Remove checkpoint ${row.code}`}
                                        title="Remove checkpoint"
                                        className="rounded-md p-1.5 text-destructive hover:bg-destructive/10 transition-colors"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                        {rows.length === 0 && (
                          <tr>
                            <td
                              colSpan={7}
                              className="px-4 py-8 text-center text-sm text-muted-foreground"
                            >
                              No checkpoints in this draft. Click &ldquo;Add Checkpoint&rdquo; to
                              add one.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-4">
            <div>
              {canPublish && detailQuery.data && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowPublishConfirm(true)}
                  disabled={isBusy || rows.length === 0}
                >
                  <CheckCircle2 className="h-4 w-4 mr-1.5 text-success" aria-hidden="true" />
                  Save &amp; Publish
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={handleClose} disabled={isBusy}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="warning"
                onClick={handleSave}
                isLoading={createDraftMutation.isPending || updateDraftMutation.isPending}
                disabled={!detailQuery.data || publishMutation.isPending}
              >
                Update Checklist
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={showPublishConfirm}
        onClose={() => setShowPublishConfirm(false)}
        onConfirm={handleSaveAndPublish}
        title="Publish Checklist Version?"
        description={`Publishing Draft v${
          draftVersionNumber ?? ''
        } saves your current edits and creates an immutable published version.`}
        confirmText="Publish Version"
        variant="primary"
      />
    </>
  );
}
