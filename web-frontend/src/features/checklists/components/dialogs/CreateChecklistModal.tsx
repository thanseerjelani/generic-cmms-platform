import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useCreateChecklistMutation } from '@/features/checklists/hooks/useChecklistMutations';
import {
  createChecklistSchema,
  type CreateChecklistFormValues,
} from '@/features/checklists/schemas/checklist.schemas';
import {
  extractChecklistApiError,
  RESPONSE_TYPE_OPTIONS,
} from '@/features/checklists/utils/checklist.utils';

export interface CreateChecklistModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_ROW = {
  code: '',
  prompt_snapshot: '',
  response_type: 'BOOLEAN' as const,
  expected_value: 'Yes',
  instructions: '',
  is_required: true,
};

export function CreateChecklistModal({ isOpen, onClose }: CreateChecklistModalProps) {
  const createMutation = useCreateChecklistMutation();
  const [apiError, setApiError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateChecklistFormValues>({
    resolver: zodResolver(createChecklistSchema),
    defaultValues: {
      name: '',
      description: '',
      checkpoints: [{ ...DEFAULT_ROW }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'checkpoints',
  });

  useEffect(() => {
    if (isOpen) {
      setApiError(null);
      reset({
        name: '',
        description: '',
        checkpoints: [{ ...DEFAULT_ROW }],
      });
    }
  }, [isOpen, reset]);

  const handleClose = () => {
    if (createMutation.isPending) return;
    onClose();
  };

  const onSubmit = async (values: CreateChecklistFormValues) => {
    setApiError(null);
    try {
      await createMutation.mutateAsync({
        name: values.name.trim(),
        description: values.description?.trim() || null,
        checkpoints: values.checkpoints.map((row) => ({
          code: row.code.trim().toUpperCase(),
          prompt_snapshot: row.prompt_snapshot.trim(),
          response_type: row.response_type,
          expected_value: row.expected_value?.trim() || null,
          instructions: row.instructions?.trim() || null,
          is_required: row.is_required,
        })),
      });
      onClose();
    } catch (err) {
      setApiError(extractChecklistApiError(err, 'Failed to create checklist.'));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-5xl p-0 overflow-hidden"
      data-testid="create-checklist-modal"
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border px-6 py-4">
          <div className="flex items-center gap-2">
            <Plus className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">
              Create New Checklist
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={createMutation.isPending}
            aria-label="Close create checklist modal"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {apiError && (
            <Alert type="error" title="Could not save checklist">
              {apiError}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="create-checklist-name"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                <span className="text-destructive mr-1">*</span>
                Checklist Name
              </label>
              <input
                id="create-checklist-name"
                type="text"
                placeholder="Enter checklist name"
                {...register('name')}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {errors.name && (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="create-checklist-description"
                className="block text-sm font-medium text-foreground mb-1.5"
              >
                Description
              </label>
              <input
                id="create-checklist-description"
                type="text"
                placeholder="Enter description (optional)"
                {...register('description')}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
              {errors.description && (
                <p className="mt-1 text-xs text-destructive" role="alert">
                  {errors.description.message}
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-border pt-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground">
                Check Points <span className="text-destructive">*</span>
              </h3>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                Total: {fields.length}
              </span>
            </div>

            {errors.checkpoints?.root?.message && (
              <Alert type="error">{errors.checkpoints.root.message}</Alert>
            )}

            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-muted/50 border-b border-border text-xs font-semibold text-muted-foreground">
                  <tr>
                    <th className="w-10 px-3 py-2.5 text-center">#</th>
                    <th className="w-32 px-2 py-2.5">
                      Code <span className="text-destructive">*</span>
                    </th>
                    <th className="px-2 py-2.5">
                      Checkpoint <span className="text-destructive">*</span>
                    </th>
                    <th className="w-32 px-2 py-2.5">Type</th>
                    <th className="w-32 px-2 py-2.5">Expected</th>
                    <th className="w-56 px-2 py-2.5">Remarks / Method</th>
                    <th className="w-12 px-2 py-2.5 text-center">
                      <span className="sr-only">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {fields.map((field, index) => {
                    const rowErrors = errors.checkpoints?.[index];
                    return (
                      <tr key={field.id} className="align-top bg-card">
                        <td className="px-3 py-3 text-center font-mono text-xs text-muted-foreground tabular-nums">
                          {index + 1}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            placeholder={`CL-${String(index + 1).padStart(2, '0')}`}
                            aria-label={`Checkpoint ${index + 1} code`}
                            {...register(`checkpoints.${index}.code`)}
                            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 font-mono text-xs uppercase text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                          {rowErrors?.code && (
                            <p className="mt-1 text-[11px] text-destructive" role="alert">
                              {rowErrors.code.message}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            placeholder="Checkpoint"
                            aria-label={`Checkpoint ${index + 1} description`}
                            {...register(`checkpoints.${index}.prompt_snapshot`)}
                            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                          {rowErrors?.prompt_snapshot && (
                            <p className="mt-1 text-[11px] text-destructive" role="alert">
                              {rowErrors.prompt_snapshot.message}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <select
                            aria-label={`Checkpoint ${index + 1} type`}
                            {...register(`checkpoints.${index}.response_type`)}
                            className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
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
                            placeholder="Expected"
                            aria-label={`Checkpoint ${index + 1} expected value`}
                            {...register(`checkpoints.${index}.expected_value`)}
                            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                          {rowErrors?.expected_value && (
                            <p className="mt-1 text-[11px] text-destructive" role="alert">
                              {rowErrors.expected_value.message}
                            </p>
                          )}
                        </td>
                        <td className="px-2 py-2">
                          <input
                            type="text"
                            placeholder="Remarks / method"
                            aria-label={`Checkpoint ${index + 1} remarks`}
                            {...register(`checkpoints.${index}.instructions`)}
                            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                          />
                        </td>
                        <td className="px-2 py-2 text-center">
                          <button
                            type="button"
                            onClick={() => remove(index)}
                            disabled={fields.length <= 1 || createMutation.isPending}
                            aria-label={`Remove checkpoint row ${index + 1}`}
                            title={
                              fields.length <= 1
                                ? 'At least one checkpoint is required'
                                : 'Remove checkpoint row'
                            }
                            className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              onClick={() =>
                append({
                  code: '',
                  prompt_snapshot: '',
                  response_type: 'BOOLEAN',
                  expected_value: 'Yes',
                  instructions: '',
                  is_required: true,
                })
              }
              disabled={createMutation.isPending}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border bg-muted/30 py-2.5 text-sm font-medium text-foreground hover:border-primary/50 hover:bg-muted/60 transition-colors"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Checkpoint
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-border bg-muted/20 px-6 py-4">
          <Button
            type="button"
            variant="outline"
            onClick={handleClose}
            disabled={createMutation.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={createMutation.isPending}>
            Save Checklist
          </Button>
        </div>
      </form>
    </Modal>
  );
}
