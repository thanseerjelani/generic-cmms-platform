/**
 * Single-page scrollable Create / Edit Asset Form (AM-4B).
 * Hosts all six V1.1 specification cards and embedded pickers/modals while preserving
 * unsaved form state across Category Manager and picker modal interactions.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { AssetCategoryManagerModal } from '@/features/assets/components/dialogs/AssetCategoryManagerModal';
import { ParentAssetPickerModal } from '@/features/assets/components/dialogs/ParentAssetPickerModal';
import { AssetDocumentsCard } from '@/features/assets/components/form/AssetDocumentsCard';
import { BasicInfoCard } from '@/features/assets/components/form/BasicInfoCard';
import { DatesTimelineCard } from '@/features/assets/components/form/DatesTimelineCard';
import { EquipmentDetailsCard } from '@/features/assets/components/form/EquipmentDetailsCard';
import { MaintenanceInfoCard } from '@/features/assets/components/form/MaintenanceInfoCard';
import { PerformanceMetricsCard } from '@/features/assets/components/form/PerformanceMetricsCard';
import { useAssetCategoriesQuery } from '@/features/assets/hooks/useAssetCategories';
import {
  assetFormSchema,
  getCreateAssetDefaultValues,
  mapAssetDetailToFormValues,
  type AssetFormValues,
} from '@/features/assets/schemas/asset-form.schema';
import { LocationPicker } from '@/features/locations/components/LocationPicker';
import { useOrganizationSettingsQuery } from '@/features/locations/hooks/useOrganizationSettingsQuery';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';
import type {
  AssetDetail,
  AssetLocationSummary,
  AssetParentSummary,
  StagedDocument,
} from '@/features/assets/types/asset.types';

export interface AssetFormProps {
  mode: 'create' | 'edit';
  initialAsset?: AssetDetail;
  disallowedParentIds?: Set<string>;
  isSubmitting: boolean;
  submitError: string | null;
  onSubmitForm: (values: AssetFormValues, stagedDocs?: StagedDocument[]) => Promise<void> | void;
  onCancel: () => void;
}

export const AssetForm: React.FC<AssetFormProps> = ({
  mode,
  initialAsset,
  disallowedParentIds,
  isSubmitting,
  submitError,
  onSubmitForm,
  onCancel,
}) => {
  const { hasPermission } = useAuthStore();
  const canCreateCategory = hasPermission('assets.create');
  const canUpdateCategory = hasPermission('assets.update');
  const canManageCategories = canCreateCategory || canUpdateCategory;
  const canReadLocations = hasPermission('locations.read');
  const canReadOrgSettings = hasPermission('organization.settings.manage');

  const categoriesQuery = useAssetCategoriesQuery();
  const orgSettingsQuery = useOrganizationSettingsQuery({ enabled: canReadOrgSettings });

  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const [parentPickerOpen, setParentPickerOpen] = useState(false);

  const [selectedLocation, setSelectedLocation] = useState<AssetLocationSummary | null>(
    initialAsset?.location ?? null
  );
  const [selectedParent, setSelectedParent] = useState<AssetParentSummary | null>(
    initialAsset?.parent ?? null
  );
  const [stagedDocs, setStagedDocs] = useState<StagedDocument[]>([]);

  const handleAddStagedDoc = (doc: StagedDocument) => {
    setStagedDocs((prev) => [...prev, doc]);
  };

  const handleRemoveStagedDoc = (id: string) => {
    setStagedDocs((prev) => prev.filter((d) => d.id !== id));
  };

  const handleUpdateStagedDoc = (
    id: string,
    updates: { category?: string; caption?: string }
  ) => {
    setStagedDocs((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...updates } : d))
    );
  };

  const defaultValues = useMemo(
    () => (initialAsset ? mapAssetDetailToFormValues(initialAsset) : getCreateAssetDefaultValues()),
    // Recompute only when loaded entity ID or updated timestamp changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initialAsset?.id, initialAsset?.updated_at]
  );

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    getValues,
    setError,
    clearErrors,
    reset,
    formState: { errors },
  } = useForm<AssetFormValues>({
    resolver: zodResolver(assetFormSchema),
    defaultValues,
  });

  // Synchronize edit form when a different asset loads or server refresh completes
  useEffect(() => {
    if (mode === 'edit' && initialAsset) {
      reset(mapAssetDetailToFormValues(initialAsset));
      setSelectedLocation(initialAsset.location ?? null);
      setSelectedParent(initialAsset.parent ?? null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, initialAsset?.id, initialAsset?.updated_at, reset]);

  const watchedName = watch('name');
  const watchedStatus = watch('status');
  const watchedCategoryId = watch('category_id');
  const watchedDesignCapacity = watch('design_capacity');

  const handleSelectLocation = (
    loc: { id: string; name: string; location_code: string } | null
  ) => {
    if (!loc) {
      setSelectedLocation(null);
      setValue('location_id', null, { shouldDirty: true, shouldValidate: true });
      return;
    }
    setSelectedLocation({
      id: loc.id,
      name: loc.name,
      location_code: loc.location_code,
    });
    setValue('location_id', loc.id, { shouldDirty: true, shouldValidate: true });
    clearErrors('location_id');
  };

  const handleClearLocation = () => {
    setSelectedLocation(null);
    setValue('location_id', null, { shouldDirty: true, shouldValidate: true });
  };

  const handleSelectParent = (parent: AssetParentSummary | null) => {
    setSelectedParent(parent);
    setValue('parent_asset_id', parent?.id ?? null, { shouldDirty: true, shouldValidate: true });
  };

  const handleClearParent = () => {
    setSelectedParent(null);
    setValue('parent_asset_id', null, { shouldDirty: true, shouldValidate: true });
  };

  const handleCategoryArchived = (archivedCategoryId: string) => {
    if (getValues('category_id') === archivedCategoryId) {
      if (mode === 'create' || initialAsset?.category?.id !== archivedCategoryId) {
        setValue('category_id', '', { shouldDirty: true });
      }
    }
  };

  return (
    <>
      <form
        onSubmit={handleSubmit((values) => {
          if (orgSettingsQuery.data?.mandatory_site_for_assets && !values.location_id) {
            setError('location_id', {
              type: 'manual',
              message: 'Location assignment is mandatory for assets by organization policy.',
            });
            toast.error('Location assignment is mandatory for assets by organization policy.');
            return;
          }
          return onSubmitForm(values, stagedDocs);
        })}
        noValidate
        className="space-y-5"
        data-testid="asset-form"
      >
        {submitError && (
          <Alert type="error" title="Could not save asset" data-testid="asset-form-submit-error">
            {submitError}
          </Alert>
        )}

        {/* Card 1: Basic Information */}
        <BasicInfoCard
          mode={mode}
          assetCode={initialAsset?.asset_code}
          register={register}
          errors={errors}
          nameValue={watchedName ?? ''}
          statusValue={watchedStatus}
          originalStatus={initialAsset?.status}
          categoryIdValue={watchedCategoryId ?? ''}
          categories={categoriesQuery.data ?? []}
          originalCategory={initialAsset?.category ?? null}
          canManageCategories={canManageCategories}
          onOpenCategoryManager={() => setCategoryModalOpen(true)}
          selectedLocation={selectedLocation}
          canReadLocations={canReadLocations}
          onOpenLocationPicker={() => setLocationPickerOpen(true)}
          onClearLocation={handleClearLocation}
          organizationSettings={orgSettingsQuery.data}
          selectedParent={selectedParent}
          onOpenParentPicker={() => setParentPickerOpen(true)}
          onClearParent={handleClearParent}
        />

        {/* Card 2: Equipment Details */}
        <EquipmentDetailsCard register={register} errors={errors} />

        {/* Card 3: Dates and Timeline */}
        <DatesTimelineCard register={register} errors={errors} />

        {/* Card 4: Maintenance Information */}
        <MaintenanceInfoCard existingMaintenanceType={initialAsset?.maintenance_type} />

        {/* Card 5: Performance Metrics */}
        <PerformanceMetricsCard
          register={register}
          errors={errors}
          designCapacityValue={watchedDesignCapacity ?? ''}
        />

        {/* Card 6: Asset Documents */}
        <AssetDocumentsCard
          mode={mode}
          assetId={initialAsset?.id}
          assetName={initialAsset?.name}
          stagedDocs={stagedDocs}
          onAddStagedDoc={handleAddStagedDoc}
          onRemoveStagedDoc={handleRemoveStagedDoc}
          onUpdateStagedDoc={handleUpdateStagedDoc}
        />

        {/* Sticky/Bottom Form Action Bar */}
        <div className="flex flex-col-reverse gap-3 rounded-lg border border-border bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={onCancel}
            disabled={isSubmitting}
            data-testid="asset-form-cancel-btn"
            className="w-full sm:w-auto sm:min-w-[160px]"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            isLoading={isSubmitting}
            leftIcon={<Save className="h-4 w-4" />}
            data-testid="asset-form-submit-btn"
            className="w-full sm:w-auto sm:min-w-[200px]"
          >
            {mode === 'create' ? 'Create Asset' : 'Save Changes'}
          </Button>
        </div>
      </form>

      {/* Modals rendered outside <form> submission flow while preserving hook state */}
      <AssetCategoryManagerModal
        isOpen={categoryModalOpen}
        onClose={() => setCategoryModalOpen(false)}
        canCreateCategory={canCreateCategory}
        canUpdateCategory={canUpdateCategory}
        selectedCategoryId={watchedCategoryId ?? ''}
        onCategoryArchived={handleCategoryArchived}
      />

      {canReadLocations && (
        <LocationPicker
          isOpen={locationPickerOpen}
          onClose={() => setLocationPickerOpen(false)}
          onSelect={handleSelectLocation}
          selectedParentId={selectedLocation?.id ?? null}
          allowRootSelection={false}
          allowedStatuses={['ACTIVE']}
          leafOnly
          title="Select Asset Location"
        />
      )}

      <ParentAssetPickerModal
        isOpen={parentPickerOpen}
        onClose={() => setParentPickerOpen(false)}
        selectedParent={selectedParent}
        onSelect={handleSelectParent}
        disallowedAssetIds={disallowedParentIds}
      />
    </>
  );
};
