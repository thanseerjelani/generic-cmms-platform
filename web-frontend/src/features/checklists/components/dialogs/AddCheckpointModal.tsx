import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, X } from 'lucide-react';
import { useForm } from 'react-hook-form';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  useAddCheckpointMutation,
  useCreateDraftFromPublishedMutation,
} from '@/features/checklists/hooks/useChecklistMutations';
import {
  addCheckpointSchema,
  type AddCheckpointFormValues,
} from '@/features/checklists/schemas/checklist.schemas';
import type { ChecklistSummary } from '@/features/checklists/types/checklist.types';
import {
  extractChecklistApiError,
  RESPONSE_TYPE_OPTIONS,
} from '@/features/checklists/utils/checklist.utils';

export interface AddCheckpointModalProps {
  checklist: ChecklistSummary | null;
  onClose: () => void;
}

export function AddCheckpointModal({ checklist, onClose }: AddCheckpointModalProps) {
  const isOpen = Boolean(checklist);
  const createDraftMutation = useCreateDraftFromPublishedMutation();
  const addCheckpointMutation = useAddCheckpointMutation();
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<AddCheckpointFormValues>({
    resolver: zodResolver(addCheckpointSchema),
    defaultValues: {
      code: '',
      prompt_snapshot: '',
      response_type: 'BOOLEAN',
      expected_value: '',
      instructions: '',
      is_required: true,
    },
  });

  useEffect(() => {
    if (isOpen) {
      setApiError(null);
      reset({
        code: '',
        prompt_snapshot: '',
        response_type: 'BOOLEAN',
        expected_value: '',
        instructions: '',
        is_required: true,
      });
    }
  }, [isOpen, checklist?.id, reset]);

  const isPending = createDraftMutation.isPending || addCheckpointMutation.isPending;

  const handleClose = () => {
    if (isPending) return;
    onClose();
  };

  const onSubmit = async (values: AddCheckpointFormValues) => {
    if (!checklist) return;
    setApiError(null);

    try {
      // Never mutate a published version: use existing draft or branch a new draft first
      let targetDraftId = checklist.active_draft_version_id;
      if (!targetDraftId) {
        if (!checklist.current_published_version_id) {
          setApiError('No editable version is available for this checklist.');
          return;
        }
        const createdDraft = await createDraftMutation.mutateAsync({
          checklistId: checklist.id,
          payload: { source_version_id: checklist.current_published_version_id },
        });
        targetDraftId = createdDraft.id;
      }

      await addCheckpointMutation.mutateAsync({
        versionId: targetDraftId,
        checklistId: checklist.id,
        payload: {
          code: values.code.trim().toUpperCase(),
          prompt_snapshot: values.prompt_snapshot.trim(),
          response_type: values.response_type,
          expected_value: values.expected_value?.trim() || null,
          instructions: values.instructions?.trim() || null,
          is_required: values.is_required,
        },
      });
      onClose();
    } catch (err) {
      // Preserve form values and keep modal open on failure
      setApiError(extractChecklistApiError(err, 'Could not add checkpoint.'));
    }
  };

  const willBranchDraft =
    Boolean(checklist?.current_published_version_id) && !checklist?.active_draft_version_id;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-lg p-0 overflow-hidden"
      data-testid="add-checkpoint-modal"
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate>
        {/* Header */}
        <div className="flex items-start justify-between border-b border-border px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <Plus className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">
                Add New Checkpoint
              </h2>
            </div>
            {checklist && (
              <p className="mt-1 text-xs text-muted-foreground">
                Adding to: <span className="font-medium text-foreground">{checklist.name}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={isPending}
            aria-label="Close add checkpoint modal"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          {willBranchDraft && (
            <Alert type="info">
              This checklist is published. Adding a checkpoint will create an editable draft version
              without modifying the published version.
            </Alert>
          )}

          {apiError && (
            <Alert type="error" title="Validation Error">
              {apiError}
            </Alert>
          )}

          <div>
            <label
              htmlFor="add-cp-code"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              <span className="text-destructive mr-1">*</span>
              Code
            </label>
            <input
              id="add-cp-code"
              type="text"
              placeholder="e.g. CL-01, CO-010, HY-03"
              {...register('code')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm uppercase text-foreground placeholder:normal-case placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {errors.code && (
              <p className="mt-1 text-xs text-destructive" role="alert">
                {errors.code.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="add-cp-prompt"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              <span className="text-destructive mr-1">*</span>
              Checkpoint
            </label>
            <input
              id="add-cp-prompt"
              type="text"
              placeholder="Enter checkpoint description"
              {...register('prompt_snapshot')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {errors.prompt_snapshot && (
              <p className="mt-1 text-xs text-destructive" role="alert">
                {errors.prompt_snapshot.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="add-cp-type"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              <span className="text-destructive mr-1">*</span>
              Type
            </label>
            <select
              id="add-cp-type"
              {...register('response_type')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            >
              {RESPONSE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="add-cp-expected"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              Expected Value
            </label>
            <input
              id="add-cp-expected"
              type="text"
              placeholder="e.g. Yes, 7.5, or Normal"
              {...register('expected_value')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {errors.expected_value && (
              <p className="mt-1 text-xs text-destructive" role="alert">
                {errors.expected_value.message}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="add-cp-remarks"
              className="block text-sm font-medium text-foreground mb-1.5"
            >
              Remarks / Method
            </label>
            <input
              id="add-cp-remarks"
              type="text"
              placeholder="Inspection method or remarks (optional)"
              {...register('instructions')}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            {errors.instructions && (
              <p className="mt-1 text-xs text-destructive" role="alert">
                {errors.instructions.message}
              </p>
            )}
          </div>

          <p className="text-xs text-muted-foreground pt-1">
            Frequency is configured later when assigning this checkpoint to a machine.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-6 py-4">
          <Button type="button" variant="outline" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={isPending}>
            Add Checkpoint
          </Button>
        </div>
      </form>
    </Modal>
  );
}
