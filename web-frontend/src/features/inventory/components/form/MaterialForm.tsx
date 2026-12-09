/**
 * Reusable Create / Edit Material Form (Stage I-6).
 * Sections:
 * 1. Basic Information
 * 2. Physical Properties
 * 3. Technical Details (Technical Specifications + Compatible Assets)
 * 4. Properties (Critical, Repairable, Hazardous, Active)
 * 5. Stock & Inventory (Opening stock ONLY in create mode; thresholds editable; no Reserved/Available)
 *
 * Strictly excludes cost, SAP, ABC, site/location, vendor, and Work Order fields.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { FolderPlus, Info, Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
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
  const weightUoms = useMemo(() => uoms.filter((u) => u.unit_type === 'WEIGHT'), [uoms]);

  const defaultPcsId = useMemo(
    () => uoms.find((u) => u.code === 'PCS')?.id ?? uoms[0]?.id ?? '',
    [uoms]
  );
  const defaultKgId = useMemo(
    () => weightUoms.find((u) => u.code === 'KG')?.id ?? weightUoms[0]?.id ?? '',
    [weightUoms]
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
  const [assetSearchFailed, setAssetSearchFailed] = useState(false);
  const assetReqSeqRef = useRef(0);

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
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isDirty },
  } = useForm<MaterialFormValues>({
    resolver: zodResolver(mode === 'create' ? materialCreateFormSchema : materialEditFormSchema),
    defaultValues,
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

  // Debounced live search of active Assets (also loads the initial list on mount).
  const canPickAssets = canManageRelationships && canReadAssets;
  useEffect(() => {
    if (!canPickAssets) return;
    const term = assetSearch.trim();
    const seq = ++assetReqSeqRef.current;
    const timer = window.setTimeout(
      async () => {
        setIsSearchingAssets(true);
        try {
          const res = await assetsApi.listAssets({
            search: term || undefined,
            status: 'ACTIVE',
            is_archived: false,
            page: 1,
            page_size: 50,
          });
          if (seq !== assetReqSeqRef.current) return;
          setAssetResults(
            res.items.map((a) => ({
              id: a.id,
              asset_code: a.asset_code,
              name: a.name,
              status: a.status,
            }))
          );
          setAssetSearchFailed(false);
        } catch {
          if (seq !== assetReqSeqRef.current) return;
          setAssetResults([]);
          setAssetSearchFailed(true);
        } finally {
          if (seq === assetReqSeqRef.current) setIsSearchingAssets(false);
        }
      },
      term ? 300 : 0
    );
    return () => {
      window.clearTimeout(timer);
      assetReqSeqRef.current += 1;
    };
  }, [assetSearch, canPickAssets]);

  // Rows: while not searching, keep already-selected assets visible at the top.
  const visibleAssetOptions = useMemo(() => {
    if (assetSearch.trim()) return assetResults;
    const resultIds = new Set(assetResults.map((a) => a.id));
    const pinnedSelected = selectedAssets
      .filter((s) => !resultIds.has(s.asset_id))
      .map((s) => ({
        id: s.asset_id,
        asset_code: s.asset_code,
        name: s.asset_name,
        status: s.asset_status,
      }));
    return [...pinnedSelected, ...assetResults];
  }, [assetSearch, assetResults, selectedAssets]);

  const handleToggleAsset = (
    asset: { id: string; asset_code: string; name: string; status: string },
    checked: boolean
  ) => {
    setSelectedAssets((prev) => {
      if (!checked) return prev.filter((a) => a.asset_id !== asset.id);
      if (prev.some((a) => a.asset_id === asset.id)) return prev;
      return [
        ...prev,
        {
          asset_id: asset.id,
          asset_code: asset.asset_code,
          asset_name: asset.name,
          asset_status: asset.status,
          compatibility_note: '',
        },
      ];
    });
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
              You can enter your own Material Code below, or leave it blank to auto-generate one
              (e.g. <code className="font-mono font-semibold">MAT-000001</code>).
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
            {mode === 'create' && (
              <div className="space-y-1">
                <label htmlFor="mat-code" className="block text-xs font-medium text-foreground">
                  Material Code <span className="text-muted-foreground">(Optional)</span>
                </label>
                <input
                  id="mat-code"
                  type="text"
                  maxLength={40}
                  {...register('material_code')}
                  data-testid="input-material-code"
                  placeholder="Leave blank to auto-generate (e.g. MAT-000001)"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {errors.material_code && (
                  <p className="text-xs text-destructive" data-testid="error-material-code">
                    {errors.material_code.message}
                  </p>
                )}
              </div>
            )}

            <div className={`space-y-1 ${mode === 'create' ? '' : 'md:col-span-2'}`}>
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
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                {...register('weight')}
                data-testid="input-weight"
                placeholder="0"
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
                {weightUoms.map((u) => (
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

        {/* Section 3: Technical Details */}
        <section className="space-y-5 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Technical Details
            </h2>
            <p className="text-xs text-muted-foreground">
              Engineering specifications and compatible plant Assets.
            </p>
          </div>

          {/* Technical Specifications */}
          <div className="space-y-1.5">
            <label htmlFor="mat-tech-specs" className="block text-xs font-medium text-foreground">
              Technical Specifications
            </label>
            <textarea
              id="mat-tech-specs"
              rows={3}
              maxLength={5000}
              {...register('technical_specifications')}
              data-testid="input-tech-specs"
              placeholder="e.g., 20A, 240V, Type C"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            {errors.technical_specifications && (
              <p className="text-xs text-destructive">{errors.technical_specifications.message}</p>
            )}
          </div>

          {/* Compatible Assets Selector (Live Search + Checkbox Selection) */}
          {canManageRelationships && canReadAssets && (
            <div className="space-y-3 border-t border-border pt-4">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="mat-asset-search"
                  className="text-xs font-medium text-foreground"
                >
                  Compatible Assets
                </label>
                {selectedAssets.length > 0 && (
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {selectedAssets.length} selected
                  </span>
                )}
              </div>

              <input
                id="mat-asset-search"
                type="text"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
                placeholder="Search assets..."
                data-testid="form-asset-search-input"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />

              <div
                className="max-h-48 divide-y divide-border overflow-y-auto rounded-md border border-border bg-background"
                data-testid="form-compatible-assets-list"
              >
                {isSearchingAssets && visibleAssetOptions.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground">
                    Searching assets...
                  </div>
                ) : assetSearchFailed ? (
                  <div className="px-3 py-3 text-xs text-destructive">
                    Unable to load assets. Try refining your search.
                  </div>
                ) : visibleAssetOptions.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-muted-foreground">
                    {assetSearch.trim()
                      ? 'No matching active assets found.'
                      : 'No active assets available.'}
                  </div>
                ) : (
                  visibleAssetOptions.map((asset) => {
                    const checked = selectedAssets.some((a) => a.asset_id === asset.id);
                    return (
                      <label
                        key={asset.id}
                        className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-muted/40"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => handleToggleAsset(asset, e.target.checked)}
                          data-testid={`form-asset-checkbox-${asset.asset_code}`}
                          className="h-4 w-4 rounded border-input text-primary"
                        />
                        <span className="text-foreground">
                          {asset.name}{' '}
                          <span className="font-mono text-xs text-muted-foreground">
                            ({asset.asset_code})
                          </span>
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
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
