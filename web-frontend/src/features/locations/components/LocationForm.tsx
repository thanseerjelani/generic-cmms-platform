/**
 * LocationForm Component.
 * Form orchestration using React Hook Form + Zod for Location creation.
 * Features:
 * - Dynamic Location Type selection
 * - Dynamic eligible parent derivation based on backend transition matrix
 * - Accessible LocationPicker integration
 * - Automatic clearing of incompatible parent when type changes
 * - Department selection from active organizational departments
 * - Common IANA timezones and barcode handling
 * - AUTO/MANUAL code entry support with RBAC permissions
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { FolderTree, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { LocationTypeSelect } from './LocationTypeSelect';
import { LocationPicker } from './LocationPicker';
import {
  locationCreateSchema,
  type LocationCreateFormData,
} from '@/features/locations/schemas/location.schema';
import { COMMON_TIMEZONES } from '@/features/locations/utils/location.constants';
import type {
  LocationCreateRequest,
  LocationType,
} from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

export interface LocationFormProps {
  locationTypes: LocationType[] | undefined;
  departments?: Department[];
  departmentStatus?: 'IDLE' | 'LOADING' | 'SUCCESS' | 'FORBIDDEN' | 'ERROR';
  departmentErrorMessage?: string | null;
  onRetryDepartments?: () => void;
  isLoadingTypes?: boolean;
  isSubmitting?: boolean;
  canChangeCode?: boolean;
  codeMode?: 'AUTO' | 'MANUAL';
  initialParentLocation?: {
    id: string;
    name: string;
    location_code: string;
    type_code: string;
  } | null;
  onSubmit: (data: LocationCreateRequest) => Promise<void>;
  onCancel: () => void;
  serverError?: string | null;
}

export const LocationForm: React.FC<LocationFormProps> = ({
  locationTypes,
  departments = [],
  departmentStatus = 'SUCCESS',
  departmentErrorMessage,
  onRetryDepartments,
  isLoadingTypes,
  isSubmitting,
  canChangeCode = false,
  codeMode = 'AUTO',
  initialParentLocation = null,
  onSubmit,
  onCancel,
  serverError,
}) => {
  const [selectedParentDisplay, setSelectedParentDisplay] = useState(
    initialParentLocation,
  );
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [transitionWarning, setTransitionWarning] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    setError,
    clearErrors,
    control,
    formState: { errors },
  } = useForm<LocationCreateFormData>({
    resolver: zodResolver(locationCreateSchema),
    defaultValues: {
      name: '',
      location_type_id: '',
      parent_location_id: initialParentLocation?.id || '',
      location_code: '',
      description: '',
      address: '',
      timezone: '',
      department_id: '',
      barcode_value: '',
      sort_order: 0,
    },
  });

  const selectedTypeId = watch('location_type_id');
  const selectedParentId = watch('parent_location_id');

  // Find currently selected location type object
  const currentType = useMemo(
    () => locationTypes?.find((t) => t.id === selectedTypeId),
    [locationTypes, selectedTypeId],
  );

  // Derived allowed parent type IDs for the currently selected location type:
  // A parent type is allowed if its allowed_child_type_ids includes selectedTypeId.
  const allowedParentTypeIds = useMemo(() => {
    if (!selectedTypeId || !locationTypes) return null;
    return locationTypes
      .filter((t) => t.allowed_child_type_ids.includes(selectedTypeId))
      .map((t) => t.id);
  }, [locationTypes, selectedTypeId]);

  // Whether the current type can exist without a parent (is_root_type)
  const isRootAllowed = currentType?.is_root_type ?? false;

  // Whenever selected location type changes, verify if existing parent remains compatible
  useEffect(() => {
    if (!selectedTypeId) {
      setTransitionWarning(null);
      return;
    }

    if (isRootAllowed) {
      clearErrors('parent_location_id');
    }

    if (selectedParentDisplay && allowedParentTypeIds) {
      const parentTypeObj = locationTypes?.find(
        (t) => t.code === selectedParentDisplay.type_code,
      );
      if (parentTypeObj && !allowedParentTypeIds.includes(parentTypeObj.id)) {
        // Parent is no longer permitted for this type
        setValue('parent_location_id', '');
        setSelectedParentDisplay(null);
        setTransitionWarning(
          `Previous parent '${selectedParentDisplay.name}' was cleared because '${parentTypeObj.name}' cannot have child of type '${currentType?.name}'.`,
        );
      } else {
        setTransitionWarning(null);
      }
    }
  }, [selectedTypeId, allowedParentTypeIds, selectedParentDisplay, locationTypes, currentType, isRootAllowed, setValue, clearErrors]);

  const handleParentSelect = (
    loc: { id: string; name: string; location_code: string; type_code: string } | null,
  ) => {
    if (loc) {
      setValue('parent_location_id', loc.id, { shouldValidate: true });
      setSelectedParentDisplay(loc);
      clearErrors('parent_location_id');
    } else {
      setValue('parent_location_id', '', { shouldValidate: true });
      setSelectedParentDisplay(null);
    }
    setTransitionWarning(null);
  };

  const handleClearParent = () => {
    setValue('parent_location_id', '', { shouldValidate: true });
    setSelectedParentDisplay(null);
    setTransitionWarning(null);
  };

  const onFormSubmit = async (data: LocationCreateFormData) => {
    // When codeMode is MANUAL, code is strictly required for creation
    if (codeMode === 'MANUAL' && !data.location_code?.trim()) {
      setError('location_code', {
        type: 'manual',
        message: 'Location code is required when organization is configured for MANUAL code entry',
      });
      return;
    }

    // Client-side parent required validation for non-root-capable location types
    if (selectedTypeId && !isRootAllowed && !data.parent_location_id?.trim()) {
      setError('parent_location_id', {
        type: 'manual',
        message: currentType?.name
          ? `Parent location is required for ${currentType.name}.`
          : 'Parent location is required for this location type.',
      });
      return;
    }

    // Normalize empty strings to null for backend optional fields
    const payload: LocationCreateRequest = {
      name: data.name.trim(),
      location_type_id: data.location_type_id,
      parent_location_id: data.parent_location_id?.trim() || null,
      location_code: data.location_code?.trim() || null,
      description: data.description?.trim() || null,
      address: data.address?.trim() || null,
      timezone: data.timezone?.trim() || null,
      department_id: data.department_id?.trim() || null,
      barcode_value: data.barcode_value?.trim() || null,
      sort_order: data.sort_order || 0,
    };

    await onSubmit(payload);
  };

  return (
    <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-6">
      {serverError && (
        <Alert type="error" title="Location creation failed">
          {serverError}
        </Alert>
      )}

      {transitionWarning && (
        <Alert type="warning" title="Hierarchy adjustment">
          {transitionWarning}
        </Alert>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Location Name */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="name" className="text-xs font-semibold text-foreground flex items-center gap-1">
            <span>Location Name</span>
            <span className="text-destructive">*</span>
          </label>
          <input
            id="name"
            type="text"
            placeholder="e.g. Building B - Compressor Room"
            maxLength={160}
            {...register('name')}
            className={`h-9 w-full rounded-md border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${errors.name ? 'border-destructive' : 'border-border'
              }`}
          />
          {errors.name && (
            <p className="text-[11px] text-destructive">{errors.name.message}</p>
          )}
        </div>

        {/* Location Type */}
        <div className="space-y-1.5">
          <Controller
            name="location_type_id"
            control={control}
            render={({ field }) => (
              <LocationTypeSelect
                value={field.value}
                onChange={field.onChange}
                locationTypes={locationTypes}
                isLoading={isLoadingTypes}
                error={errors.location_type_id?.message}
              />
            )}
          />
        </div>

        {/* Parent Location Picker */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span className="flex items-center gap-1">
              <span>Parent Location</span>
              {!isRootAllowed && <span className="text-destructive">*</span>}
            </span>
            {isRootAllowed && (
              <span className="font-mono text-[10px] text-muted-foreground">
                Optional for Root Types
              </span>
            )}
          </label>

          <div className="flex gap-2">
            <div
              onClick={() => setIsPickerOpen(true)}
              className={`flex-1 flex items-center justify-between h-9 rounded-md border px-3 text-xs cursor-pointer transition-colors ${
                errors.parent_location_id
                  ? 'border-destructive bg-background'
                  : selectedParentDisplay
                    ? 'border-border bg-card text-foreground font-medium'
                    : 'border-dashed border-border bg-muted/40 text-muted-foreground'
              }`}
            >
              <div className="flex items-center gap-1.5 truncate">
                <FolderTree className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="truncate">
                  {selectedParentDisplay
                    ? `${selectedParentDisplay.name} (${selectedParentDisplay.location_code})`
                    : isRootAllowed
                      ? 'No Parent (Root Location)'
                      : 'Select Parent Location...'}
                </span>
              </div>
            </div>

            {selectedParentDisplay && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearParent}
                title="Clear parent selection"
                className="h-9 px-2.5"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            )}

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsPickerOpen(true)}
              className="h-9 text-xs"
            >
              Browse
            </Button>
          </div>

          {errors.parent_location_id ? (
            <p className="text-[11px] text-destructive">{errors.parent_location_id.message}</p>
          ) : !isRootAllowed && !selectedParentId ? (
            <p className="text-[11px] text-muted-foreground">
              This location type requires a parent location.
            </p>
          ) : null}
        </div>

        {/* Location Code (AUTO / MANUAL) */}
        <div className="space-y-1.5">
          {codeMode === 'MANUAL' ? (
            <label htmlFor="location_code" className="text-xs font-semibold text-foreground flex items-center justify-between">
              <span className="flex items-center gap-1">
                <span>Location Code</span>
                <span className="text-destructive">*</span>
              </span>
              <span className="font-mono text-[10px] text-primary font-semibold">
                Manual Code Required
              </span>
            </label>
          ) : (
            <label htmlFor="location_code" className="text-xs font-semibold text-foreground flex items-center justify-between">
              <span>Location Code</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                {canChangeCode ? 'AUTO generated if blank' : 'System Auto-Generated'}
              </span>
            </label>
          )}

          <div className="relative">
            <input
              id="location_code"
              type="text"
              placeholder={
                codeMode === 'MANUAL'
                  ? 'Enter unique location code (e.g. LOC-000042)'
                  : canChangeCode
                    ? 'Leave blank for AUTO (e.g. LOC-000042)'
                    : 'Generated automatically'
              }
              maxLength={40}
              disabled={codeMode === 'AUTO' && !canChangeCode}
              {...register('location_code')}
              className={`h-9 w-full rounded-md border bg-background px-3 text-xs font-mono text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 disabled:cursor-not-allowed ${errors.location_code ? 'border-destructive' : 'border-border'
                }`}
            />
            {codeMode === 'AUTO' && !canChangeCode && (
              <span className="absolute right-2.5 top-2.5 text-muted-foreground" title="Requires locations.change_code for manual code specification">
                <Sparkles className="h-4 w-4" />
              </span>
            )}
          </div>
          {errors.location_code && (
            <p className="text-[11px] text-destructive">{errors.location_code.message}</p>
          )}
        </div>

        {/* Timezone */}
        <div className="space-y-1.5">
          <label htmlFor="timezone" className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span>Timezone</span>
            <span className="font-mono text-[10px] text-muted-foreground">
              Inherits from parent location or organization settings if blank
            </span>
          </label>
          <select
            id="timezone"
            {...register('timezone')}
            className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">— Inherit from parent / organization default —</option>
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>

        {/* Department */}
        <div className="space-y-1.5">
          <label htmlFor="department_id" className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span>Owning Department</span>
            <span className="font-mono text-[10px] text-muted-foreground">Optional</span>
          </label>
          {departmentStatus === 'FORBIDDEN' ? (
            <div>
              <select
                id="department_id"
                disabled
                className="h-9 w-full rounded-md border border-border bg-muted/40 px-3 text-xs text-muted-foreground cursor-not-allowed"
              >
                <option value="">— Department Assignment Unavailable —</option>
              </select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Department selection is unavailable because your account lacks the &apos;departments.read&apos; permission. You can still create this location without an assigned department.
              </p>
            </div>
          ) : departmentStatus === 'ERROR' ? (
            <div className="space-y-1.5">
              <select
                id="department_id"
                disabled
                className="h-9 w-full rounded-md border border-border bg-muted/40 px-3 text-xs text-muted-foreground cursor-not-allowed"
              >
                <option value="">— Unable to Load Departments —</option>
              </select>
              <div className="flex items-center justify-between rounded-md bg-destructive/10 border border-destructive/20 px-2.5 py-1.5 text-xs text-destructive">
                <span>{departmentErrorMessage || 'Failed to load organizational departments.'}</span>
                {onRetryDepartments && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={onRetryDepartments}
                    className="h-6 px-2 text-[11px] bg-background hover:bg-background/90"
                  >
                    Retry
                  </Button>
                )}
              </div>
            </div>
          ) : departmentStatus === 'LOADING' ? (
            <select
              id="department_id"
              disabled
              className="h-9 w-full rounded-md border border-border bg-muted/40 px-3 text-xs text-muted-foreground cursor-not-allowed"
            >
              <option value="">Loading departments...</option>
            </select>
          ) : (
            <select
              id="department_id"
              {...register('department_id')}
              className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="">— No Department Assigned —</option>
              {departments
                .filter((d) => d.status === 'ACTIVE')
                .map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name} ({dept.department_code})
                  </option>
                ))}
            </select>
          )}
        </div>

        {/* Barcode Value */}
        <div className="space-y-1.5">
          <label htmlFor="barcode_value" className="text-xs font-semibold text-foreground flex items-center justify-between">
            <span>Barcode / RFID Value</span>
            <span className="font-mono text-[10px] text-muted-foreground">Optional</span>
          </label>
          <input
            id="barcode_value"
            type="text"
            placeholder="Scan or enter identifier"
            maxLength={160}
            {...register('barcode_value')}
            className={`h-9 w-full rounded-md border bg-background px-3 text-xs font-mono text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${errors.barcode_value ? 'border-destructive' : 'border-border'
              }`}
          />
          {errors.barcode_value && (
            <p className="text-[11px] text-destructive">{errors.barcode_value.message}</p>
          )}
        </div>

        {/* Description */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="description" className="text-xs font-semibold text-foreground">
            Description
          </label>
          <textarea
            id="description"
            rows={3}
            placeholder="Operational notes, function, or equipment housed..."
            maxLength={1000}
            {...register('description')}
            className="w-full rounded-md border border-border bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {/* Physical Address */}
        <div className="space-y-1.5 md:col-span-2">
          <label htmlFor="address" className="text-xs font-semibold text-foreground">
            Physical Address
          </label>
          <input
            id="address"
            type="text"
            placeholder="Building number, street, or facility campus coordinates..."
            maxLength={500}
            {...register('address')}
            className="h-9 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>
      </div>

      {/* Form Submission Actions */}
      <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
        <Button
          type="button"
          variant="outline"
          size="md"
          onClick={onCancel}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          size="md"
          isLoading={isSubmitting}
        >
          Create Location
        </Button>
      </div>

      {/* LocationPicker Modal */}
      <LocationPicker
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        onSelect={handleParentSelect}
        selectedParentId={selectedParentId}
        allowedParentTypeIds={allowedParentTypeIds}
        allowRootSelection={isRootAllowed}
        title={`Select Parent for ${currentType?.name || 'New Location'}`}
      />
    </form>
  );
};
