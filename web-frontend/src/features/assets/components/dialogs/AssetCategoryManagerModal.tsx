/**
 * In-form Asset Category Manager Modal (Scope H).
 * Supports listing, adding, editing, and permission-aware archiving of customer Asset Categories
 * without navigating away or resetting unsaved Asset form fields.
 */

import React, { useEffect, useState } from 'react';
import { Archive, FolderCog, Loader2, Pencil, Plus, Tag, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { useAssetCategoriesQuery } from '@/features/assets/hooks/useAssetCategories';
import {
  useArchiveAssetCategoryMutation,
  useCreateAssetCategoryMutation,
  useUpdateAssetCategoryMutation,
} from '@/features/assets/hooks/useAssetCategoryMutations';
import { assetCategoryFormSchema } from '@/features/assets/schemas/asset-form.schema';
import { extractApiErrorMessage } from '@/features/assets/utils/asset-view.utils';
import type { AssetCategory } from '@/features/assets/types/asset.types';

export interface AssetCategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  canCreateCategory: boolean;
  canUpdateCategory: boolean;
  selectedCategoryId: string;
  onCategoryCreated?: (category: AssetCategory) => void;
  onCategoryArchived?: (categoryId: string) => void;
}

export const AssetCategoryManagerModal: React.FC<AssetCategoryManagerModalProps> = ({
  isOpen,
  onClose,
  canCreateCategory,
  canUpdateCategory,
  onCategoryCreated,
  onCategoryArchived,
}) => {
  const categoriesQuery = useAssetCategoriesQuery(isOpen);
  const createMutation = useCreateAssetCategoryMutation();
  const updateMutation = useUpdateAssetCategoryMutation();
  const archiveMutation = useArchiveAssetCategoryMutation();

  const [editingCategory, setEditingCategory] = useState<AssetCategory | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [descriptionInput, setDescriptionInput] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AssetCategory | null>(null);

  const isMutating =
    createMutation.isPending || updateMutation.isPending || archiveMutation.isPending;

  const canShowForm = canCreateCategory || (canUpdateCategory && editingCategory !== null);

  const resetEditor = () => {
    setEditingCategory(null);
    setNameInput('');
    setDescriptionInput('');
    setFieldError(null);
  };

  useEffect(() => {
    if (!isOpen) {
      setEditingCategory(null);
      setNameInput('');
      setDescriptionInput('');
      setFieldError(null);
      setApiError(null);
      setSuccessMessage(null);
      setArchiveTarget(null);
    }
  }, [isOpen]);

  const handleStartEdit = (category: AssetCategory) => {
    if (!canUpdateCategory || isMutating) return;
    setEditingCategory(category);
    setNameInput(category.name);
    setDescriptionInput(category.description ?? '');
    setFieldError(null);
    setApiError(null);
    setSuccessMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isMutating) return;

    setFieldError(null);
    setApiError(null);
    setSuccessMessage(null);

    const parsed = assetCategoryFormSchema.safeParse({
      name: nameInput,
      description: descriptionInput,
    });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setFieldError(issue?.message ?? 'Invalid category details.');
      return;
    }

    const trimmedName = parsed.data.name;
    const cleanedDesc = parsed.data.description.trim() || null;

    try {
      if (editingCategory) {
        if (!canUpdateCategory) return;
        const updated = await updateMutation.mutateAsync({
          categoryId: editingCategory.id,
          payload: {
            name: trimmedName,
            description: cleanedDesc,
          },
        });
        setSuccessMessage(`Updated category "${updated.name}".`);
        resetEditor();
      } else {
        if (!canCreateCategory) return;
        const created = await createMutation.mutateAsync({
          name: trimmedName,
          description: cleanedDesc,
        });
        setSuccessMessage(`Added category "${created.name}".`);
        resetEditor();
        onCategoryCreated?.(created);
      }
    } catch (err) {
      setApiError(extractApiErrorMessage(err));
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || !canUpdateCategory) return;
    const target = archiveTarget;
    setApiError(null);
    setSuccessMessage(null);

    try {
      await archiveMutation.mutateAsync(target.id);
      if (editingCategory?.id === target.id) {
        resetEditor();
      }
      setArchiveTarget(null);
      setSuccessMessage(
        `Archived category "${target.name}". Existing asset references were preserved.`
      );
      onCategoryArchived?.(target.id);
    } catch (err) {
      setArchiveTarget(null);
      setApiError(extractApiErrorMessage(err));
    }
  };

  const categories = categoriesQuery.data ?? [];

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={() => {
          if (!isMutating && !archiveTarget) {
            onClose();
          }
        }}
        className="max-w-3xl"
        data-testid="category-manager-modal"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div className="flex items-center gap-2">
            <FolderCog className="h-4 w-4 text-primary" aria-hidden="true" />
            <h3 className="font-display text-base font-bold text-foreground">
              Manage Asset Categories
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isMutating}
            aria-label="Close category manager"
            data-testid="category-modal-close-icon"
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Feedback Banners */}
        {apiError && (
          <Alert type="error" title="Category operation failed" data-testid="category-api-error">
            {apiError}
          </Alert>
        )}
        {successMessage && (
          <Alert type="success" data-testid="category-success-alert">
            {successMessage}
          </Alert>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {canShowForm ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor="category-name-input"
                  className="block text-xs font-medium text-foreground"
                >
                  Category Name <span className="text-destructive">*</span>
                </label>
                <input
                  id="category-name-input"
                  type="text"
                  maxLength={120}
                  value={nameInput}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    if (fieldError) setFieldError(null);
                  }}
                  placeholder="Enter category name"
                  disabled={isMutating}
                  data-testid="category-name-input"
                  aria-invalid={Boolean(fieldError)}
                  className={`h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    fieldError ? 'border-destructive' : 'border-input'
                  }`}
                />
                {fieldError && (
                  <p className="text-xs text-destructive" data-testid="category-name-error">
                    {fieldError}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="category-description-input"
                  className="block text-xs font-medium text-foreground"
                >
                  Description
                </label>
                <input
                  id="category-description-input"
                  type="text"
                  value={descriptionInput}
                  onChange={(e) => setDescriptionInput(e.target.value)}
                  placeholder="Optional description"
                  disabled={isMutating}
                  data-testid="category-description-input"
                  className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </div>
          ) : (
            <Alert type="info" data-testid="category-readonly-notice">
              {canUpdateCategory
                ? 'Select Edit on an existing category below to modify it. Creating new categories requires asset creation permission.'
                : 'Category management requires asset creation or update permissions.'}
            </Alert>
          )}

          {/* Existing Categories List */}
          <div className="rounded-lg border border-border bg-muted/20">
            {categoriesQuery.isLoading ? (
              <div
                className="flex items-center justify-center gap-2 p-8 text-xs text-muted-foreground"
                data-testid="category-list-loading"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Loading active categories...</span>
              </div>
            ) : categoriesQuery.isError ? (
              <div className="p-4" data-testid="category-list-error">
                <Alert type="error" title="Could not load categories">
                  <div className="flex items-center justify-between gap-2">
                    <span>{extractApiErrorMessage(categoriesQuery.error)}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void categoriesQuery.refetch()}
                    >
                      Retry
                    </Button>
                  </div>
                </Alert>
              </div>
            ) : categories.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center gap-1.5 p-8 text-center"
                data-testid="category-list-empty"
              >
                <Tag className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                <p className="text-sm font-medium text-foreground">No active categories yet</p>
                <p className="text-xs text-muted-foreground">
                  Assets remain valid under Unassigned, or you can add a category above.
                </p>
              </div>
            ) : (
              <ul
                className="max-h-[290px] divide-y divide-border overflow-y-auto"
                data-testid="category-modal-list"
              >
                {categories.map((cat) => {
                  const isEditingThis = editingCategory?.id === cat.id;
                  return (
                    <li
                      key={cat.id}
                      data-testid={`category-row-${cat.id}`}
                      className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                        isEditingThis ? 'bg-primary/5' : 'bg-card hover:bg-muted/30'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {cat.name}
                          </span>
                          {cat.is_system_defined && (
                            <span
                              className="inline-flex items-center rounded border border-border/60 bg-muted px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-muted-foreground"
                              data-testid={`system-category-badge-${cat.id}`}
                            >
                              System
                            </span>
                          )}
                        </div>
                        {cat.description && (
                          <div className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">
                            {cat.description}
                          </div>
                        )}
                      </div>

                      {canUpdateCategory && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => handleStartEdit(cat)}
                            disabled={isMutating}
                            aria-label={`Edit ${cat.name}`}
                            data-testid={`edit-category-btn-${cat.id}`}
                            title="Edit category"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="icon"
                            onClick={() => setArchiveTarget(cat)}
                            disabled={isMutating}
                            aria-label={`Archive ${cat.name}`}
                            data-testid={`archive-category-btn-${cat.id}`}
                            title="Archive category"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Modal Footer */}
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-3">
            {editingCategory && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={resetEditor}
                disabled={isMutating}
                data-testid="category-cancel-edit-btn"
              >
                Cancel Edit
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={isMutating}
              data-testid="category-modal-close-btn"
            >
              Close
            </Button>
            {canShowForm && (
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={createMutation.isPending || updateMutation.isPending}
                leftIcon={editingCategory ? undefined : <Plus className="h-3.5 w-3.5" />}
                data-testid="category-submit-btn"
              >
                {editingCategory ? 'Update Category' : 'Add Category'}
              </Button>
            )}
          </div>
        </form>
      </Modal>

      {/* Safe Archive Confirmation Dialog */}
      <ConfirmDialog
        isOpen={archiveTarget !== null}
        onClose={() => setArchiveTarget(null)}
        onConfirm={handleConfirmArchive}
        variant="warning"
        title="Archive Asset Category?"
        description={
          archiveTarget
            ? `Archiving "${archiveTarget.name}" removes it from new asset assignments while safely preserving existing asset references.`
            : ''
        }
        confirmText="Archive Category"
        cancelText="Keep Active"
        isLoading={archiveMutation.isPending}
        data-testid="archive-category-confirm-dialog"
      />
    </>
  );
};
