/**
 * Material Category Management Modal (Stage I-6).
 * - mode=create: add-category form only (opened from + icon)
 * - mode=manage: list with edit, activate/deactivate, and delete
 */

import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2, Edit3, FolderPlus, Power, Search, Trash2, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  useActivateCategoryMutation,
  useCreateCategoryMutation,
  useDeactivateCategoryMutation,
  useDeleteCategoryMutation,
  useUpdateCategoryMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import { useMaterialCategoriesQuery } from '@/features/inventory/hooks/useInventoryQueries';
import {
  categoryFormSchema,
  type CategoryFormValues,
} from '@/features/inventory/schemas/inventory.schemas';
import { extractInventoryApiError } from '@/features/inventory/utils/inventory.utils';
import { toast } from '@/store/toast.store';
import type { MaterialCategory } from '@/features/inventory/types/inventory.types';

export interface MaterialCategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  canManageCategories: boolean;
  /** create = + icon flow; manage = edit/activate/delete */
  mode?: 'create' | 'manage';
  onCategoryCreated?: (category: MaterialCategory) => void;
}

export const MaterialCategoryManagerModal: React.FC<MaterialCategoryManagerModalProps> = ({
  isOpen,
  onClose,
  canManageCategories,
  mode = 'manage',
  onCategoryCreated,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [editingCategory, setEditingCategory] = useState<MaterialCategory | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmToggleTarget, setConfirmToggleTarget] = useState<MaterialCategory | null>(null);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<MaterialCategory | null>(null);

  const categoriesQuery = useMaterialCategoriesQuery(
    { page_size: 200, include_inactive: true },
    isOpen
  );
  const createMutation = useCreateCategoryMutation();
  const updateMutation = useUpdateCategoryMutation();
  const activateMutation = useActivateCategoryMutation();
  const deactivateMutation = useDeactivateCategoryMutation();
  const deleteMutation = useDeleteCategoryMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: { name: '', description: '', is_active: true },
  });

  useEffect(() => {
    if (!isOpen) return;
    setFormError(null);
    setEditingCategory(null);
    setSearch('');
    setStatusFilter('all');
    reset({ name: '', description: '', is_active: true });
  }, [isOpen, mode, reset]);

  const filteredCategories = useMemo(() => {
    const all = categoriesQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return all.filter((cat) => {
      if (statusFilter === 'active' && !cat.is_active) return false;
      if (statusFilter === 'inactive' && cat.is_active) return false;
      if (
        term &&
        !cat.name.toLowerCase().includes(term) &&
        !(cat.description ?? '').toLowerCase().includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [categoriesQuery.data?.items, search, statusFilter]);

  const clearEdit = () => {
    setEditingCategory(null);
    setFormError(null);
    reset({ name: '', description: '', is_active: true });
  };

  const startEdit = (cat: MaterialCategory) => {
    setEditingCategory(cat);
    setFormError(null);
    reset({
      name: cat.name,
      description: cat.description ?? '',
      is_active: cat.is_active,
    });
  };

  const onSubmit = async (values: CategoryFormValues) => {
    setFormError(null);
    try {
      if (mode === 'manage' && editingCategory) {
        const updated = await updateMutation.mutateAsync({
          categoryId: editingCategory.id,
          payload: {
            name: values.name.trim(),
            description: values.description.trim() || null,
          },
        });
        toast.success(`Category "${updated.name}" updated.`);
        clearEdit();
        return;
      }

      const created = await createMutation.mutateAsync({
        name: values.name.trim(),
        description: values.description.trim() || null,
        is_active: values.is_active,
      });
      toast.success(`Category "${created.name}" created.`);
      onCategoryCreated?.(created);
      reset({ name: '', description: '', is_active: true });
    } catch (err) {
      setFormError(extractInventoryApiError(err));
    }
  };

  const handleConfirmToggle = async () => {
    if (!confirmToggleTarget) return;
    try {
      if (confirmToggleTarget.is_active) {
        await deactivateMutation.mutateAsync(confirmToggleTarget.id);
        toast.success(`Category "${confirmToggleTarget.name}" deactivated.`);
      } else {
        await activateMutation.mutateAsync(confirmToggleTarget.id);
        toast.success(`Category "${confirmToggleTarget.name}" activated.`);
      }
      setConfirmToggleTarget(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    try {
      await deleteMutation.mutateAsync(confirmDeleteTarget.id);
      toast.success(`Category "${confirmDeleteTarget.name}" deleted.`);
      if (editingCategory?.id === confirmDeleteTarget.id) {
        clearEdit();
      }
      setConfirmDeleteTarget(null);
    } catch (err) {
      toast.error(extractInventoryApiError(err));
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;
  const showCreateForm = mode === 'create' && canManageCategories;
  const showEditForm = mode === 'manage' && canManageCategories && editingCategory !== null;

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        className={mode === 'create' ? 'max-w-md' : 'max-w-3xl'}
        data-testid="material-category-manager-modal"
      >
        <div className="flex items-center justify-between border-b border-border pb-3">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-foreground">
              {mode === 'create' ? 'Add Category' : 'Manage Categories'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {mode === 'create'
                ? 'Create a new material category for Parts Inventory.'
                : 'Edit, activate/deactivate, or delete categories. Deleting a category also deletes its materials.'}
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close category manager"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {(showCreateForm || showEditForm) && (
          <form
            onSubmit={handleSubmit(onSubmit)}
            className={`mt-4 space-y-3.5 rounded-lg border border-border bg-muted/30 p-4 ${
              mode === 'manage' ? 'mb-4' : ''
            }`}
            data-testid="category-form"
          >
            {mode === 'manage' && editingCategory && (
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  Edit “{editingCategory.name}”
                </h3>
                <button
                  type="button"
                  onClick={clearEdit}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Cancel edit
                </button>
              </div>
            )}

            {formError && <Alert type="error">{formError}</Alert>}

            <div className="space-y-1">
              <label
                htmlFor="category-name-input"
                className="block text-xs font-medium text-foreground"
              >
                Category Name <span className="text-destructive">*</span>
              </label>
              <input
                id="category-name-input"
                type="text"
                maxLength={100}
                {...register('name')}
                data-testid="category-name-input"
                placeholder="e.g. Bearings, Seals, Electrical"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="category-description-input"
                className="block text-xs font-medium text-foreground"
              >
                Description
              </label>
              <textarea
                id="category-description-input"
                rows={3}
                maxLength={500}
                {...register('description')}
                data-testid="category-description-input"
                placeholder="Optional description of materials in this category"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.description && (
                <p className="text-xs text-destructive">{errors.description.message}</p>
              )}
            </div>

            {mode === 'create' && (
              <label className="flex items-center gap-2 text-xs font-medium text-foreground">
                <input
                  type="checkbox"
                  {...register('is_active')}
                  data-testid="category-active-checkbox"
                  className="h-4 w-4 rounded border-input text-primary"
                />
                <span>Active on creation</span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button type="button" variant="outline" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                leftIcon={<FolderPlus className="h-3.5 w-3.5" />}
                data-testid="category-submit-btn"
              >
                {mode === 'create' ? 'Create Category' : 'Save Category'}
              </Button>
            </div>
          </form>
        )}

        {mode === 'manage' && (
          <div className="mt-4 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search categories..."
                  aria-label="Search categories"
                  data-testid="category-search-input"
                  className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
                aria-label="Filter categories by status"
                data-testid="category-status-filter"
                className="h-8 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              >
                <option value="all">All</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>

            {categoriesQuery.isLoading ? (
              <div className="space-y-2">
                <div className="h-12 animate-pulse rounded-md bg-muted/60" />
                <div className="h-12 animate-pulse rounded-md bg-muted/60" />
              </div>
            ) : filteredCategories.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                No material categories match your criteria.
              </div>
            ) : (
              <div
                className="max-h-80 divide-y divide-border overflow-y-auto rounded-lg border border-border"
                data-testid="category-list"
              >
                {filteredCategories.map((cat) => (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between gap-3 bg-card px-3.5 py-2.5"
                    data-testid={`category-item-${cat.name}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">
                          {cat.name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                            cat.is_active
                              ? 'border-success/30 bg-success/10 text-success'
                              : 'border-border bg-muted text-muted-foreground'
                          }`}
                        >
                          {cat.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      {cat.description && (
                        <p className="truncate text-xs text-muted-foreground">{cat.description}</p>
                      )}
                    </div>

                    {canManageCategories && (
                      <div className="flex shrink-0 items-center gap-1">
                        <Tooltip title="Edit">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => startEdit(cat)}
                            aria-label={`Edit ${cat.name}`}
                            data-testid={`edit-category-${cat.name}`}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </Button>
                        </Tooltip>
                        <Tooltip title={cat.is_active ? 'Deactivate' : 'Activate'}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmToggleTarget(cat)}
                            aria-label={
                              cat.is_active ? `Deactivate ${cat.name}` : `Activate ${cat.name}`
                            }
                            data-testid={`toggle-category-${cat.name}`}
                          >
                            {cat.is_active ? (
                              <Power className="h-3.5 w-3.5 text-warning" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                            )}
                          </Button>
                        </Tooltip>
                        <Tooltip title="Delete">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setConfirmDeleteTarget(cat)}
                            aria-label={`Delete ${cat.name}`}
                            data-testid={`delete-category-${cat.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        </Tooltip>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={confirmToggleTarget !== null}
        onClose={() => setConfirmToggleTarget(null)}
        onConfirm={handleConfirmToggle}
        variant={confirmToggleTarget?.is_active ? 'warning' : 'primary'}
        title={
          confirmToggleTarget?.is_active
            ? `Deactivate "${confirmToggleTarget.name}"?`
            : `Activate "${confirmToggleTarget?.name ?? ''}"?`
        }
        description={
          confirmToggleTarget?.is_active
            ? 'Inactive categories remain linked to existing materials but cannot be assigned to new materials.'
            : 'This category will become available for assigning to new and updated materials.'
        }
        confirmText={confirmToggleTarget?.is_active ? 'Deactivate' : 'Activate'}
        isLoading={activateMutation.isPending || deactivateMutation.isPending}
        data-testid="confirm-category-toggle-dialog"
      />

      <ConfirmDialog
        isOpen={confirmDeleteTarget !== null}
        onClose={() => setConfirmDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        variant="destructive"
        title={confirmDeleteTarget ? `Delete "${confirmDeleteTarget.name}"?` : 'Delete category?'}
        description="This permanently deletes the category and all materials in it, including stock, requests, and related records."
        confirmText="Delete"
        isLoading={deleteMutation.isPending}
        data-testid="confirm-category-delete-dialog"
      />
    </>
  );
};
