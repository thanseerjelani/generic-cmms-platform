/**
 * Reusable Create / Edit Material Form (Stage I-6).
 * Sections:
 * 1. Basic Information
 * 2. Physical Properties
 * 3. Supply Chain
 * 4. Technical Details (Technical Specifications + Compatible Assets)
 * 5. Properties (Critical, Repairable, Hazardous, Active)
 * 6. Stock & Inventory (Opening stock ONLY in create mode; thresholds editable; no Reserved/Available)
 *
 * Strictly excludes cost, SAP, ABC, site/location, vendor, and Work Order fields.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FolderPlus, Info, Plus, Save, Search, Trash2, Wrench } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { MaterialCategoryManagerModal } from '@/features/inventory/components/dialogs/MaterialCategoryManagerModal';
import {
  useMaterialCategoriesQuery,
  useUomsQuery,
} from '@/features/inventory/hooks/useInventoryQueries';
import {
  getCreateMaterialDefaults,
  mapMaterialDetailToFormValues,
  materialCreateFormSchema,
  materialEditFormSchema,
  type MaterialFormValues,
} from '@/features/inventory/schemas/inventory.schemas';
import {
  INVENTORY_TYPE_OPTIONS,
  MATERIAL_TYPE_OPTIONS,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import { assetsApi } from '@/lib/api/assets.api';
import { useAuthStore } from '@/store/auth.store';
import type {
  CompatibleAssetLinkInput,
  MaterialDetail,
} from '@/features/inventory/types/inventory.types';

export interface SelectedCompatibleAsset {
  asset_id: string;
  asset_code: string;
  asset_name: string;
  asset_status: string;
  compatibility_note: string;
}

export interface MaterialFormProps {
  mode: 'create' | 'edit';
  initialMaterial?: MaterialDetail;
  initialCompatibleAssets?: SelectedCompatibleAsset[];
  isSubmitting: boolean;
  submitError: string | null;
  onSubmitForm: (
    values: MaterialFormValues,
    compatibleAssets: CompatibleAssetLinkInput[]
  ) => Promise<void> | void;
  onCancel: () => void;
  onDirtyChange?: (isDirty: boolean) => void;
}

export const MaterialForm: React.FC<MaterialFormProps> = ({
  mode,
  initialMaterial,
  initialCompatibleAssets,
  isSubmitting,
  submitError,
  onSubmitForm,
  onCancel,
  onDirtyChange,
}) => {
  const { hasPermission } = useAuthStore();
  const canManageCategories = hasPermission('inventory.categories.manage');
  const canManageRelationships = hasPermission('inventory.materials.manage_relationships');
  const canReadAssets = hasPermission('assets.read');

  const categoriesQuery = useMaterialCategoriesQuery({ page_size: 200 });
  const uomsQuery = useUomsQuery(false);

  const categories = useMemo(
    () => categoriesQuery.data?.items ?? [],
    [categoriesQuery.data?.items]
  );
  const activeCategories = useMemo(
    () => categories.filter((c) => c.is_active),
    [categories]
  );
  const uoms = useMemo(() => uomsQuery.data?.items ?? [], [uomsQuery.data?.items]);

  const defaultPcsId = useMemo(
    () => uoms.find((u) => u.code === 'PCS')?.id ?? uoms[0]?.id ?? '',
    [uoms]
  );
  const defaultKgId = useMemo(
    () => uoms.find((u) => u.code === 'KG')?.id ?? uoms[0]?.id ?? '',
    [uoms]
  );

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  // Compatible Assets picker state
  const [selectedAssets, setSelectedAssets] = useState<SelectedCompatibleAsset[]>(
    initialCompatibleAssets ?? []
  );
  const [assetsDirty, setAssetsDirty] = useState(false);
  const [assetSearch, setAssetSearch] = useState('');
  const [assetResults, setAssetResults] = useState<
    Array<{ id: string; asset_code: string; name: string; status: string }>
  >([]);
  const [isSearchingAssets, setIsSearchingAssets] = useState(false);

  useEffect(() => {
    if (initialCompatibleAssets) {
      setSelectedAssets(initialCompatibleAssets);
      setAssetsDirty(false);
    }
  }, [initialCompatibleAssets]);

  const defaultValues = useMemo(
    () =>
      mode === 'edit' && initialMaterial
        ? mapMaterialDetailToFormValues(initialMaterial)
        : getCreateMaterialDefaults(defaultPcsId, defaultKgId),
    [mode, initialMaterial, defaultPcsId, defaultKgId]
  );

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<MaterialFormValues>({
    resolver: zodResolver(mode === 'create' ? materialCreateFormSchema : materialEditFormSchema),
    defaultValues,
  });

  const { fields: specFields, append: appendSpec, remove: removeSpec } = useFieldArray({
    control,
    name: 'technical_specifications',
  });

  // Apply default PCS / KG UOMs once UOMs finish loading in create mode
  const currentUomId = watch('unit_of_measure_id');
  const currentWeightUnitId = watch('weight_unit_id');
  useEffect(() => {
    if (mode === 'create' && defaultPcsId && !currentUomId) {
      setValue('unit_of_measure_id', defaultPcsId, { shouldDirty: false });
    }
    if (mode === 'create' && defaultKgId && !currentWeightUnitId) {
      setValue('weight_unit_id', defaultKgId, { shouldDirty: false });
    }
  }, [mode, defaultPcsId, defaultKgId, currentUomId, currentWeightUnitId, setValue]);

  // Re-sync edit form when initialMaterial loads
  useEffect(() => {
    if (mode === 'edit' && initialMaterial) {
      reset(mapMaterialDetailToFormValues(initialMaterial));
    }
  }, [mode, initialMaterial, reset]);

  const combinedDirty = isDirty || assetsDirty;
  useEffect(() => {
    onDirtyChange?.(combinedDirty);
  }, [combinedDirty, onDirtyChange]);

  const handleSearchAssets = async () => {
    if (!canReadAssets) return;
    setIsSearchingAssets(true);
    try {
      const res = await assetsApi.listAssets({
        search: assetSearch.trim() || undefined,
        status: 'ACTIVE',
        is_archived: false,
        page: 1,
        page_size: 20,
      });
      setAssetResults(
        res.items.map((a) => ({
          id: a.id,
          asset_code: a.asset_code,
          name: a.name,
          status: a.status,
        }))
      );
    } catch {
      setAssetResults([]);
    } finally {
      setIsSearchingAssets(false);
    }
  };

  const handleAddSelectedAsset = (asset: {
    id: string;
    asset_code: string;
    name: string;
    status: string;
  }) => {
    if (selectedAssets.some((a) => a.asset_id === asset.id)) return;
    setSelectedAssets((prev) => [
      ...prev,
      {
        asset_id: asset.id,
        asset_code: asset.asset_code,
        asset_name: asset.name,
        asset_status: asset.status,
        compatibility_note: '',
      },
    ]);
    setAssetsDirty(true);
  };

  const handleRemoveSelectedAsset = (assetId: string) => {
    setSelectedAssets((prev) => prev.filter((a) => a.asset_id !== assetId));
    setAssetsDirty(true);
  };

  const handleUpdateAssetNote = (assetId: string, note: string) => {
    setSelectedAssets((prev) =>
      prev.map((a) => (a.asset_id === assetId ? { ...a, compatibility_note: note } : a))
    );
    setAssetsDirty(true);
  };

  const handleCancelClick = () => {
    if (combinedDirty) {
      setDiscardDialogOpen(true);
    } else {
      onCancel();
    }
  };

  const onValidSubmit = async (values: MaterialFormValues) => {
    const compatInputs: CompatibleAssetLinkInput[] = selectedAssets.map((a) => ({
      asset_id: a.asset_id,
      compatibility_note: a.compatibility_note.trim() || null,
    }));
    await onSubmitForm(values, compatInputs);
  };

  const categoryOptions = useMemo(() => {
    if (mode === 'edit' && initialMaterial && !initialMaterial.category.is_active) {
      const hasCurrent = activeCategories.some((c) => c.id === initialMaterial.category.id);
      if (!hasCurrent) {
        return [
          {
            id: initialMaterial.category.id,
            name: `${initialMaterial.category.name} (Inactive)`,
          },
          ...activeCategories.map((c) => ({ id: c.id, name: c.name })),
        ];
      }
    }
    return activeCategories.map((c) => ({ id: c.id, name: c.name }));
  }, [mode, initialMaterial, activeCategories]);

  return (
    <>
      <form
        onSubmit={handleSubmit(onValidSubmit)}
        className="space-y-6"
        data-testid={`material-form-${mode}`}
        noValidate
      >
        {submitError && (
          <Alert type="error" title="Unable to save material">
            {submitError}
          </Alert>
        )}

        {/* Generated Material Code Notice / Read-Only Display */}
        {mode === 'edit' && initialMaterial ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <div>
              <div className="text-xs font-medium text-muted-foreground">
                Material Code (System Generated · Read-Only)
              </div>
              <input
                type="text"
                value={initialMaterial.material_code}
                readOnly
                disabled
                aria-label="Material Code"
                data-testid="material-code-readonly"
                className="mt-1 h-8 w-44 cursor-not-allowed rounded-md border border-border bg-muted px-2.5 font-mono text-sm font-bold tabular-nums text-foreground"
              />
            </div>
            <div className="text-right">
              <div className="text-xs font-medium text-muted-foreground">Current On-Hand Stock</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums text-foreground">
                {formatQuantity(
                  initialMaterial.on_hand_quantity,
                  initialMaterial.unit_of_measure.decimal_precision
                )}{' '}
                <span className="text-xs font-normal text-muted-foreground">
                  {initialMaterial.unit_of_measure.code}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-start gap-2.5 rounded-lg border border-info/30 bg-info/10 px-4 py-3 text-xs text-info">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              A unique Material Code (e.g. <code className="font-mono font-semibold">MAT-000001</code>)
              will be generated automatically when this material is created.
            </span>
          </div>
        )}

        {/* Section 1: Basic Information */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Basic Information
            </h2>
            <p className="text-xs text-muted-foreground">
              Core identity, classification, and category assignment.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1 md:col-span-2">
              <label htmlFor="mat-name" className="block text-xs font-medium text-foreground">
                Material Name <span className="text-destructive">*</span>
              </label>
              <input
                id="mat-name"
                type="text"
                maxLength={100}
                {...register('material_name')}
                data-testid="input-material-name"
                placeholder="e.g. SKF Deep Groove Ball Bearing 6205"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.material_name && (
                <p className="text-xs text-destructive" data-testid="error-material-name">
                  {errors.material_name.message}
                </p>
              )}
            </div>

            <div className="space-y-1 md:col-span-2">
              <label htmlFor="mat-desc" className="block text-xs font-medium text-foreground">
                Description
              </label>
              <textarea
                id="mat-desc"
                rows={3}
                maxLength={500}
                {...register('description')}
                data-testid="input-description"
                placeholder="Optional technical summary, usage notes, or application details (max 500 chars)"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.description && (
                <p className="text-xs text-destructive">{errors.description.message}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-inv-type" className="block text-xs font-medium text-foreground">
                Inventory Type <span className="text-destructive">*</span>
              </label>
              <select
                id="mat-inv-type"
                {...register('inventory_type')}
                data-testid="select-inventory-type"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {INVENTORY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-type" className="block text-xs font-medium text-foreground">
                Material Type <span className="text-destructive">*</span>
              </label>
              <select
                id="mat-type"
                {...register('material_type')}
                data-testid="select-material-type"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {MATERIAL_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1 md:col-span-2">
              <div className="flex items-center justify-between">
                <label htmlFor="mat-category" className="block text-xs font-medium text-foreground">
                  Category <span className="text-destructive">*</span>
                </label>
                {canManageCategories && (
                  <button
                    type="button"
                    onClick={() => setCategoryModalOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    data-testid="form-manage-categories-btn"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    Manage Categories
                  </button>
                )}
              </div>
              <select
                id="mat-category"
                {...register('category_id')}
                data-testid="select-category"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <option value="">Select a category...</option>
                {categoryOptions.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
              {errors.category_id && (
                <p className="text-xs text-destructive" data-testid="error-category">
                  {errors.category_id.message}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Physical Properties */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Physical Properties
            </h2>
            <p className="text-xs text-muted-foreground">
              Measurement unit, weight, and physical dimensions.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <label htmlFor="mat-uom" className="block text-xs font-medium text-foreground">
                Unit <span className="text-destructive">*</span>
              </label>
              <select
                id="mat-uom"
                {...register('unit_of_measure_id')}
                data-testid="select-uom"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {uoms.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-weight" className="block text-xs font-medium text-foreground">
                Weight
              </label>
              <input
                id="mat-weight"
                type="text"
                inputMode="decimal"
                {...register('weight')}
                data-testid="input-weight"
                placeholder="e.g. 0.128"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.weight && <p className="text-xs text-destructive">{errors.weight.message}</p>}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mat-weight-unit"
                className="block text-xs font-medium text-foreground"
              >
                Weight Unit
              </label>
              <select
                id="mat-weight-unit"
                {...register('weight_unit_id')}
                data-testid="select-weight-unit"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {uoms.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-dimensions" className="block text-xs font-medium text-foreground">
                Dimensions
              </label>
              <input
                id="mat-dimensions"
                type="text"
                maxLength={100}
                {...register('dimensions')}
                data-testid="input-dimensions"
                placeholder="e.g. 25x52x15 mm"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>
        </section>

        {/* Section 3: Supply Chain */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">Supply Chain</h2>
            <p className="text-xs text-muted-foreground">
              Replenishment planning parameters (procurement and costing are excluded in V1).
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="mat-lead-time" className="block text-xs font-medium text-foreground">
                Lead Time (days)
              </label>
              <input
                id="mat-lead-time"
                type="text"
                inputMode="numeric"
                {...register('lead_time_days')}
                data-testid="input-lead-time"
                placeholder="e.g. 7"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.lead_time_days && (
                <p className="text-xs text-destructive">{errors.lead_time_days.message}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-moq" className="block text-xs font-medium text-foreground">
                Minimum Order Quantity
              </label>
              <input
                id="mat-moq"
                type="text"
                inputMode="decimal"
                {...register('minimum_order_quantity')}
                data-testid="input-moq"
                placeholder="e.g. 10"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.minimum_order_quantity && (
                <p className="text-xs text-destructive">{errors.minimum_order_quantity.message}</p>
              )}
            </div>
          </div>
        </section>

        {/* Section 4: Technical Details */}
        <section className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Technical Details
            </h2>
            <p className="text-xs text-muted-foreground">
              Key-value engineering specifications and compatible plant Assets.
            </p>
          </div>

          {/* Technical Specifications */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                Technical Specifications
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => appendSpec({ key: '', value: '' })}
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                data-testid="add-tech-spec-btn"
              >
                Add Specification
              </Button>
            </div>

            {specFields.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No technical specifications added yet (optional).
              </p>
            ) : (
              <div className="space-y-2">
                {specFields.map((field, index) => (
                  <div key={field.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder="Property (e.g. Bore Diameter)"
                      {...register(`technical_specifications.${index}.key`)}
                      className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    />
                    <input
                      type="text"
                      placeholder="Value (e.g. 25 mm)"
                      {...register(`technical_specifications.${index}.value`)}
                      className="h-9 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeSpec(index)}
                      aria-label="Remove specification"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-destructive" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Compatible Assets Selector */}
          {canManageRelationships && canReadAssets && (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center gap-2">
                <Wrench className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-xs font-semibold text-foreground">Compatible Assets</span>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={assetSearch}
                    onChange={(e) => setAssetSearch(e.target.value)}
                    placeholder="Search active Assets by code or name..."
                    data-testid="form-asset-search-input"
                    className="h-9 w-full rounded-md border border-input bg-background pl-8 pr-3 text-sm text-foreground"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleSearchAssets()}
                  isLoading={isSearchingAssets}
                  data-testid="form-asset-search-btn"
                >
                  Search Assets
                </Button>
              </div>

              {assetResults.length > 0 && (
                <div className="max-h-40 divide-y divide-border overflow-y-auto rounded-md border border-border bg-muted/20">
                  {assetResults.map((asset) => {
                    const alreadyAdded = selectedAssets.some((a) => a.asset_id === asset.id);
                    return (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold text-primary">
                            {asset.asset_code}
                          </span>{' '}
                          <span className="text-foreground">{asset.name}</span>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={alreadyAdded}
                          onClick={() => handleAddSelectedAsset(asset)}
                        >
                          {alreadyAdded ? 'Added' : 'Link'}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              {selectedAssets.length > 0 && (
                <div className="space-y-2" data-testid="form-selected-compatible-assets">
                  {selectedAssets.map((item) => (
                    <div
                      key={item.asset_id}
                      className="flex flex-col gap-2 rounded-md border border-border bg-background p-2.5 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {item.asset_code}
                        </span>{' '}
                        <span className="text-sm font-medium text-foreground">
                          {item.asset_name}
                        </span>
                      </div>
                      <input
                        type="text"
                        value={item.compatibility_note}
                        onChange={(e) => handleUpdateAssetNote(item.asset_id, e.target.value)}
                        placeholder="Optional compatibility note"
                        maxLength={500}
                        className="h-8 flex-1 rounded border border-input bg-background px-2.5 text-xs text-foreground"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveSelectedAsset(item.asset_id)}
                        aria-label={`Remove ${item.asset_code}`}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 5: Properties */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">Properties</h2>
            <p className="text-xs text-muted-foreground">
              Operational flags controlling maintenance priority and handling.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="flex items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                {...register('is_critical')}
                data-testid="checkbox-critical"
                className="h-4 w-4 rounded border-input text-primary"
              />
              <span>Critical</span>
            </label>

            <label className="flex items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                {...register('is_repairable')}
                data-testid="checkbox-repairable"
                className="h-4 w-4 rounded border-input text-primary"
              />
              <span>Repairable</span>
            </label>

            <label className="flex items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground">
              <input
                type="checkbox"
                {...register('is_hazardous')}
                data-testid="checkbox-hazardous"
                className="h-4 w-4 rounded border-input text-primary"
              />
              <span>Hazardous</span>
            </label>

            {mode === 'create' && (
              <label className="flex items-center gap-2.5 rounded-md border border-border bg-background px-3 py-2.5 text-sm font-medium text-foreground">
                <input
                  type="checkbox"
                  {...register('is_active')}
                  data-testid="checkbox-active"
                  className="h-4 w-4 rounded border-input text-primary"
                />
                <span>Active</span>
              </label>
            )}
          </div>
        </section>

        {/* Section 6: Stock & Inventory */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Stock &amp; Inventory
            </h2>
            <p className="text-xs text-muted-foreground">
              {mode === 'create'
                ? 'Configure optional opening stock (recorded as an immutable receipt) and global stock thresholds.'
                : 'Configure global stock thresholds. On-hand stock can only be modified through Stock Actions (Receive, Issue, Return, Adjust).'}
            </p>
          </div>

          {mode === 'edit' && (
            <Alert type="info">
              Opening stock and on-hand quantity cannot be edited here. Use the Stock tab on
              Material Details to post audited Receive, Issue, Return, or Adjust transactions.
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {mode === 'create' && (
              <div className="space-y-1">
                <label
                  htmlFor="mat-opening-stock"
                  className="block text-xs font-medium text-foreground"
                >
                  Opening Stock Quantity
                </label>
                <input
                  id="mat-opening-stock"
                  type="text"
                  inputMode="decimal"
                  {...register('opening_stock_quantity')}
                  data-testid="input-opening-stock"
                  placeholder="0"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {errors.opening_stock_quantity && (
                  <p className="text-xs text-destructive">
                    {errors.opening_stock_quantity.message}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="mat-min-stock" className="block text-xs font-medium text-foreground">
                Minimum Stock
              </label>
              <input
                id="mat-min-stock"
                type="text"
                inputMode="decimal"
                {...register('minimum_quantity')}
                data-testid="input-min-stock"
                placeholder="Optional"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.minimum_quantity && (
                <p className="text-xs text-destructive">{errors.minimum_quantity.message}</p>
              )}
            </div>

            <div className="space-y-1">
              <label htmlFor="mat-max-stock" className="block text-xs font-medium text-foreground">
                Maximum Stock
              </label>
              <input
                id="mat-max-stock"
                type="text"
                inputMode="decimal"
                {...register('maximum_quantity')}
                data-testid="input-max-stock"
                placeholder="Optional"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.maximum_quantity && (
                <p className="text-xs text-destructive" data-testid="error-max-stock">
                  {errors.maximum_quantity.message}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mat-reorder-point"
                className="block text-xs font-medium text-foreground"
              >
                Reorder Point
              </label>
              <input
                id="mat-reorder-point"
                type="text"
                inputMode="decimal"
                {...register('reorder_point')}
                data-testid="input-reorder-point"
                placeholder="Optional"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.reorder_point && (
                <p className="text-xs text-destructive">{errors.reorder_point.message}</p>
              )}
            </div>

            <div className="space-y-1">
              <label
                htmlFor="mat-safety-stock"
                className="block text-xs font-medium text-foreground"
              >
                Safety Stock
              </label>
              <input
                id="mat-safety-stock"
                type="text"
                inputMode="decimal"
                {...register('safety_stock')}
                data-testid="input-safety-stock"
                placeholder="Optional"
                className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              {errors.safety_stock && (
                <p className="text-xs text-destructive">{errors.safety_stock.message}</p>
              )}
            </div>
          </div>
        </section>

        {/* Actions Footer */}
        <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
          <Button
            type="button"
            variant="outline"
            onClick={handleCancelClick}
            disabled={isSubmitting}
            data-testid="material-form-cancel-btn"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            isLoading={isSubmitting}
            leftIcon={<Save className="h-4 w-4" />}
            data-testid="material-form-submit-btn"
          >
            {mode === 'create' ? 'Create Material' : 'Save Changes'}
          </Button>
        </div>
      </form>

      <MaterialCategoryManagerModal
        isOpen={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        canManageCategories={canManageCategories}
        onCategoryCreated={(cat) => {
          if (cat.is_active) {
            setValue('category_id', cat.id, { shouldDirty: true, shouldValidate: true });
          }
        }}
      />

      <ConfirmDialog
        isOpen={discardDialogOpen}
        onClose={() => setDiscardDialogOpen(false)}
        onConfirm={() => {
          setDiscardDialogOpen(false);
          onCancel();
        }}
        variant="warning"
        title="Discard unsaved changes?"
        description="You have unsaved edits on this material form. Leaving now will discard them."
        confirmText="Discard Changes"
        data-testid="confirm-discard-material-dialog"
      />
    </>
  );
};
