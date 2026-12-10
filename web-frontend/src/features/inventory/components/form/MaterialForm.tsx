/**
 * Reusable Create / Edit Material Form (Stage I-6).
 * Sections:
 * 1. Basic Information
 * 2. Physical Properties (includes stock quantity)
 * 3. Technical Details (specs + Compatible Assets / Properties dropdowns)
 *
 * Strictly excludes cost, SAP, ABC, site/location, vendor, and Work Order fields.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronDown, FolderCog, Info, Plus, Save, X } from 'lucide-react';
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
  UNIT_OTHER_SENTINEL,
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

  const [categoryModalMode, setCategoryModalMode] = useState<'create' | 'manage' | null>(null);
  const [discardDialogOpen, setDiscardDialogOpen] = useState(false);

  // Compatible Assets picker state (dropdown)
  const [selectedAssets, setSelectedAssets] = useState<SelectedCompatibleAsset[]>(
    initialCompatibleAssets ?? []
  );
  const [assetsDirty, setAssetsDirty] = useState(false);
  const [assetsDropdownOpen, setAssetsDropdownOpen] = useState(false);
  const [propertiesDropdownOpen, setPropertiesDropdownOpen] = useState(false);
  const assetsDropdownRef = useRef<HTMLDivElement>(null);
  const propertiesDropdownRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    if (!assetsDropdownOpen && !propertiesDropdownOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setAssetsDropdownOpen(false);
        setPropertiesDropdownOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        assetsDropdownRef.current &&
        !assetsDropdownRef.current.contains(target)
      ) {
        setAssetsDropdownOpen(false);
      }
      if (
        propertiesDropdownRef.current &&
        !propertiesDropdownRef.current.contains(target)
      ) {
        setPropertiesDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [assetsDropdownOpen, propertiesDropdownOpen]);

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
  const currentMaterialType = watch('material_type');
  const isCritical = watch('is_critical');
  const isRepairable = watch('is_repairable');
  const isHazardous = watch('is_hazardous');
  const isActive = watch('is_active');
  const selectedPropertyLabels = [
    isCritical ? 'Critical' : null,
    isRepairable ? 'Repairable' : null,
    isHazardous ? 'Hazardous' : null,
    mode === 'create' ? (isActive ? 'Active' : 'Inactive') : null,
  ].filter(Boolean) as string[];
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
          <div className="rounded-lg border border-border bg-muted/40 px-4 py-3">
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

            {currentMaterialType === 'OTHER' && (
              <div className="space-y-1">
                <label
                  htmlFor="mat-type-other"
                  className="block text-xs font-medium text-foreground"
                >
                  Specify Other Type <span className="text-destructive">*</span>
                </label>
                <input
                  id="mat-type-other"
                  type="text"
                  maxLength={100}
                  {...register('material_type_other')}
                  data-testid="input-material-type-other"
                  placeholder="e.g. Fixture, Fixture kit…"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {errors.material_type_other && (
                  <p className="text-xs text-destructive">{errors.material_type_other.message}</p>
                )}
              </div>
            )}

            <div className={`space-y-1 ${currentMaterialType === 'OTHER' ? 'md:col-span-2' : 'md:col-span-2'}`}>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="mat-category" className="block text-xs font-medium text-foreground">
                  Category <span className="text-destructive">*</span>
                </label>
                {canManageCategories && (
                  <button
                    type="button"
                    onClick={() => setCategoryModalMode('manage')}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary hover:underline"
                    data-testid="form-manage-categories-btn"
                  >
                    <FolderCog className="h-3.5 w-3.5" />
                    Manage
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <select
                  id="mat-category"
                  {...register('category_id')}
                  data-testid="select-category"
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Select a category...</option>
                  {categoryOptions.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                {canManageCategories && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9 shrink-0"
                    aria-label="Add category"
                    title="Add category"
                    onClick={() => setCategoryModalMode('create')}
                    data-testid="form-add-category-btn"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                )}
              </div>
              {errors.category_id && (
                <p className="text-xs text-destructive" data-testid="error-category">
                  {errors.category_id.message}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section 2: Physical Properties (+ stock quantity) */}
        <section className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card">
          <div className="border-b border-border pb-2.5">
            <h2 className="font-display text-base font-semibold text-foreground">
              Physical Properties
            </h2>
            <p className="text-xs text-muted-foreground">
              Measurement unit, stock quantity, weight, and physical dimensions.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                <option value={UNIT_OTHER_SENTINEL}>Other</option>
              </select>
            </div>

            {currentUomId === UNIT_OTHER_SENTINEL && (
              <div className="space-y-1">
                <label htmlFor="mat-unit-other" className="block text-xs font-medium text-foreground">
                  Specify Other Unit <span className="text-destructive">*</span>
                </label>
                <input
                  id="mat-unit-other"
                  type="text"
                  maxLength={40}
                  {...register('unit_other')}
                  data-testid="input-unit-other"
                  placeholder="e.g. PAIR, CARTON…"
                  className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm uppercase text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {errors.unit_other && (
                  <p className="text-xs text-destructive">{errors.unit_other.message}</p>
                )}
              </div>
            )}

            {mode === 'create' ? (
              <div className="space-y-1">
                <label
                  htmlFor="mat-opening-stock"
                  className="block text-xs font-medium text-foreground"
                >
                  Stock Quantity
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
            ) : (
              initialMaterial && (
                <div className="space-y-1">
                  <div className="block text-xs font-medium text-muted-foreground">
                    On-Hand Stock
                  </div>
                  <div
                    className="flex h-9 items-center rounded-md border border-border bg-muted/40 px-3 font-mono text-sm font-semibold tabular-nums text-foreground"
                    data-testid="physical-on-hand-stock"
                  >
                    {formatQuantity(
                      initialMaterial.on_hand_quantity,
                      initialMaterial.unit_of_measure.decimal_precision
                    )}{' '}
                    <span className="ml-1 font-normal text-muted-foreground">
                      {initialMaterial.unit_of_measure.code}
                    </span>
                  </div>
                </div>
              )
            )}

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

            <div className="space-y-1 sm:col-span-2">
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
              Engineering specifications, compatible assets, and material properties.
            </p>
          </div>

          {/* Assets + Properties dropdowns side by side (above specs) */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {canManageRelationships && canReadAssets && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">Compatible Assets</div>
                <div ref={assetsDropdownRef} className="relative">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 w-full justify-between px-3 font-normal"
                    onClick={() => {
                      setPropertiesDropdownOpen(false);
                      setAssetsDropdownOpen((prev) => !prev);
                    }}
                    aria-expanded={assetsDropdownOpen}
                    aria-haspopup="listbox"
                    data-testid="form-assets-dropdown-btn"
                    rightIcon={
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${assetsDropdownOpen ? 'rotate-180' : ''}`}
                      />
                    }
                  >
                    <span className="truncate text-left">
                      {selectedAssets.length === 0
                        ? 'Select assets…'
                        : `${selectedAssets.length} asset${selectedAssets.length === 1 ? '' : 's'} selected`}
                    </span>
                  </Button>

                  {assetsDropdownOpen && (
                    <div
                      role="listbox"
                      aria-label="Compatible assets"
                      data-testid="form-compatible-assets-list"
                      className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-lg border border-border bg-popover shadow-card-elevated"
                    >
                      <div className="border-b border-border p-2">
                        <input
                          id="mat-asset-search"
                          type="text"
                          value={assetSearch}
                          onChange={(e) => setAssetSearch(e.target.value)}
                          placeholder="Search assets…"
                          data-testid="form-asset-search-input"
                          className="h-8 w-full rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          autoFocus
                        />
                      </div>
                      <div className="max-h-48 divide-y divide-border overflow-y-auto">
                        {isSearchingAssets && visibleAssetOptions.length === 0 ? (
                          <div className="px-3 py-3 text-xs text-muted-foreground">
                            Searching assets…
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
                                <span className="min-w-0 truncate text-foreground">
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
                </div>

                {selectedAssets.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" data-testid="form-selected-assets-chips">
                    {selectedAssets.map((asset) => (
                      <span
                        key={asset.asset_id}
                        className="inline-flex max-w-full items-center gap-1 rounded-md border border-border bg-muted/40 py-0.5 pl-2 pr-1 text-xs text-foreground"
                      >
                        <span className="truncate">
                          {asset.asset_name}{' '}
                          <span className="font-mono text-muted-foreground">
                            ({asset.asset_code})
                          </span>
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${asset.asset_code}`}
                          className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          onClick={() =>
                            handleToggleAsset(
                              {
                                id: asset.asset_id,
                                asset_code: asset.asset_code,
                                name: asset.asset_name,
                                status: asset.asset_status,
                              },
                              false
                            )
                          }
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div
              className={`space-y-2 ${canManageRelationships && canReadAssets ? '' : 'sm:col-span-2'}`}
            >
              <div className="text-xs font-medium text-foreground">Properties</div>
              <div ref={propertiesDropdownRef} className="relative">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 w-full justify-between px-3 font-normal"
                  onClick={() => {
                    setAssetsDropdownOpen(false);
                    setPropertiesDropdownOpen((prev) => !prev);
                  }}
                  aria-expanded={propertiesDropdownOpen}
                  aria-haspopup="listbox"
                  data-testid="form-properties-dropdown-btn"
                  rightIcon={
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform ${propertiesDropdownOpen ? 'rotate-180' : ''}`}
                    />
                  }
                >
                  <span className="truncate text-left">
                    {selectedPropertyLabels.length === 0
                      ? 'Select properties…'
                      : selectedPropertyLabels.join(', ')}
                  </span>
                </Button>

                {propertiesDropdownOpen && (
                  <div
                    role="listbox"
                    aria-label="Material properties"
                    data-testid="form-properties-list"
                    className="absolute left-0 right-0 z-30 mt-1.5 overflow-hidden rounded-lg border border-border bg-popover p-1 shadow-card-elevated"
                  >
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-muted/40">
                      <input
                        type="checkbox"
                        {...register('is_critical')}
                        data-testid="checkbox-critical"
                        className="h-4 w-4 rounded border-input text-primary"
                      />
                      <span>Critical</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-muted/40">
                      <input
                        type="checkbox"
                        {...register('is_repairable')}
                        data-testid="checkbox-repairable"
                        className="h-4 w-4 rounded border-input text-primary"
                      />
                      <span>Repairable</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-muted/40">
                      <input
                        type="checkbox"
                        {...register('is_hazardous')}
                        data-testid="checkbox-hazardous"
                        className="h-4 w-4 rounded border-input text-primary"
                      />
                      <span>Hazardous</span>
                    </label>
                    {mode === 'create' && (
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 text-sm hover:bg-muted/40">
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
                )}
              </div>
            </div>
          </div>

          {/* Technical Specifications */}
          <div className="space-y-1.5 border-t border-border pt-4">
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
        isOpen={categoryModalMode !== null}
        mode={categoryModalMode ?? 'manage'}
        onClose={() => setCategoryModalMode(null)}
        canManageCategories={canManageCategories}
        onCategoryCreated={(cat) => {
          if (cat.is_active) {
            setValue('category_id', cat.id, { shouldDirty: true, shouldValidate: true });
          }
          setCategoryModalMode(null);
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
