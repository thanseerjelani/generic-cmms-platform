/**
 * EditLocationModal Component.
 * Modal form for updating Location metadata with optimistic concurrency protection.
 * Features:
 * - React Hook Form + Zod validation
 * - Concurrency conflict (HTTP 409) handling with authoritative reload
 * - RBAC permission check for location code modification
 * - Department selection from active departments
 * - Timezone selection from common IANA timezones
 */

import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import axios from 'axios';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/feedback/Alert';
import { COMMON_TIMEZONES } from '@/features/locations/utils/location.constants';
import { departmentsApi } from '@/lib/api/departments.api';
import { useUpdateLocationMutation } from '@/features/locations/hooks/useUpdateLocationMutation';
import {
  locationUpdateSchema,
  type LocationUpdateFormData,
} from '@/features/locations/schemas/location.schema';
import type { LocationDetail } from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

export interface EditLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  location: LocationDetail;
  canChangeCode?: boolean;
  onReload: () => Promise<void> | void;
}

export const EditLocationModal: React.FC<EditLocationModalProps> = ({
  isOpen,
  onClose,
  location,
  canChangeCode = false,
  onReload,
}) => {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loadingDepts, setLoadingDepts] = useState(false);
  const [is409Conflict, setIs409Conflict] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isReloading, setIsReloading] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<LocationUpdateFormData>({
    resolver: zodResolver(locationUpdateSchema),
    defaultValues: {
      version: location.version,
      name: location.name,
      location_code: location.location_code,
      description: location.description || '',
      address: location.address || '',
      timezone: location.timezone || '',
      department_id: location.department_id || '',
      barcode_value: location.barcode_value || '',
      sort_order: location.sort_order,
    },
  });

  // Re-synchronize form values when location prop updates
  useEffect(() => {
    if (isOpen) {
      reset({
        version: location.version,
        name: location.name,
        location_code: location.location_code,
        description: location.description || '',
        address: location.address || '',
        timezone: location.timezone || '',
        department_id: location.department_id || '',
        barcode_value: location.barcode_value || '',
        sort_order: location.sort_order,
      });
      setIs409Conflict(false);
      setErrorMessage(null);
    }
  }, [isOpen, location, reset]);

  // Load active departments on open
  useEffect(() => {
    if (!isOpen) return;
    let isCancelled = false;

    const fetchDepts = async () => {
      setLoadingDepts(true);
      try {
        const data = await departmentsApi.listDepartments({ status: 'ACTIVE' });
        if (!isCancelled) {
          setDepartments(data);
        }
      } catch {
        // Soft fail; departments remain optional
      } finally {
        if (!isCancelled) {
          setLoadingDepts(false);
        }
      }
    };

    void fetchDepts();
    return () => {
      isCancelled = true;
    };
  }, [isOpen]);

  const updateMutation = useUpdateLocationMutation({
    onSuccess: () => {
      onClose();
    },
    onError: (err) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        setIs409Conflict(true);
        setErrorMessage(
          'Concurrency Conflict: This location has been modified by another process. Please reload the latest record before re-applying changes.',
        );
      } else {
        const msg =
          axios.isAxiosError(err) && err.response?.data?.message
            ? String(err.response.data.message)
            : err.message || 'Failed to update location';
        setErrorMessage(msg);
      }
    },
  });

  const onSubmit = (data: LocationUpdateFormData) => {
    setIs409Conflict(false);
    setErrorMessage(null);

    updateMutation.mutate({
      locationId: location.id,
      payload: {
        version: location.version, // Authoritative expected version
        name: data.name,
        location_code: canChangeCode ? (data.location_code || null) : undefined,
        description: data.description || null,
        address: data.address || null,
        timezone: data.timezone || null,
        department_id: data.department_id || null,
        barcode_value: data.barcode_value || null,
        sort_order: data.sort_order,
      },
    });
  };

  const handleReloadLatest = async () => {
    setIsReloading(true);
    try {
      await onReload();
      setIs409Conflict(false);
      setErrorMessage(null);
    } finally {
      setIsReloading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-2xl max-h-[90vh] flex flex-col"
      data-testid="edit-location-modal"
    >
      {/* Modal Header */}
      <div className="flex items-center justify-between border-b border-border pb-3 shrink-0">
        <div>
          <h2 className="font-display text-lg font-bold text-foreground">
            Edit Location Metadata
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Updating{' '}
            <span className="font-mono font-medium text-foreground">
              {location.location_code}
            </span>{' '}
            (Record Version: <span className="font-mono">v{location.version}</span>)
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Form Content */}
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="flex flex-col flex-1 overflow-hidden"
      >
        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1">
          {/* Concurrency Conflict Banner */}
          {is409Conflict && (
            <div className="rounded-md border border-destructive/30 bg-destructive/10 p-3 text-xs text-destructive flex items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Version Mismatch (HTTP 409)</p>
                  <p className="mt-0.5 text-destructive-foreground/80">
                    {errorMessage}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReloadLatest}
                isLoading={isReloading}
                className="shrink-0 text-xs border-destructive/40 text-destructive hover:bg-destructive/10"
                leftIcon={<RefreshCw className="h-3 w-3" />}
              >
                Reload Record
              </Button>
            </div>
          )}

          {/* General Error Banner */}
          {!is409Conflict && errorMessage && (
            <Alert type="error" title="Update Failed">
              {errorMessage}
            </Alert>
          )}

          {/* Name & Code */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-loc-name"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Location Name <span className="text-destructive">*</span>
              </label>
              <input
                id="edit-loc-name"
                type="text"
                {...register('name')}
                className={`w-full rounded-md border bg-background px-3 py-2 text-xs focus:outline-hidden focus:ring-2 focus:ring-primary ${
                  errors.name ? 'border-destructive' : 'border-border'
                }`}
                placeholder="e.g. Clean Room B"
              />
              {errors.name && (
                <p className="mt-1 text-[11px] text-destructive">
                  {errors.name.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="edit-loc-code"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Location Code{' '}
                {!canChangeCode && (
                  <span className="text-[10px] text-muted-foreground font-normal">
                    (Requires locations.change_code)
                  </span>
                )}
              </label>
              <input
                id="edit-loc-code"
                type="text"
                disabled={!canChangeCode}
                {...register('location_code')}
                className={`w-full rounded-md border bg-background px-3 py-2 font-mono text-xs focus:outline-hidden focus:ring-2 focus:ring-primary disabled:opacity-60 disabled:cursor-not-allowed ${
                  errors.location_code ? 'border-destructive' : 'border-border'
                }`}
              />
              {errors.location_code && (
                <p className="mt-1 text-[11px] text-destructive">
                  {errors.location_code.message}
                </p>
              )}
            </div>
          </div>

          {/* Department & Timezone */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-loc-dept"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Owning Department
              </label>
              <select
                id="edit-loc-dept"
                {...register('department_id')}
                disabled={loadingDepts}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
              >
                <option value="">No Department Assigned</option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name} ({dept.department_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="edit-loc-tz"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Timezone
              </label>
              <select
                id="edit-loc-tz"
                {...register('timezone')}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
              >
                <option value="">Inherit from Parent / Organization</option>
                {COMMON_TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Barcode & Sort Order */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="edit-loc-barcode"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Barcode / RFID Value
              </label>
              <input
                id="edit-loc-barcode"
                type="text"
                {...register('barcode_value')}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
                placeholder="Optional asset scan code"
              />
            </div>

            <div>
              <label
                htmlFor="edit-loc-sort"
                className="block text-xs font-semibold text-foreground mb-1"
              >
                Sort Order
              </label>
              <input
                id="edit-loc-sort"
                type="number"
                {...register('sort_order')}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          {/* Physical Address */}
          <div>
            <label
              htmlFor="edit-loc-address"
              className="block text-xs font-semibold text-foreground mb-1"
            >
              Physical Address
            </label>
            <textarea
              id="edit-loc-address"
              rows={2}
              {...register('address')}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
              placeholder="Floor, wing, street or building details"
            />
          </div>

          {/* Description */}
          <div>
            <label
              htmlFor="edit-loc-desc"
              className="block text-xs font-semibold text-foreground mb-1"
            >
              Description & Notes
            </label>
            <textarea
              id="edit-loc-desc"
              rows={3}
              {...register('description')}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs focus:outline-hidden focus:ring-2 focus:ring-primary"
              placeholder="Operational instructions, access protocols, or safety notices"
            />
          </div>
        </div>

        {/* Modal Actions */}
        <div className="flex items-center justify-end gap-2 border-t border-border pt-3 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting || updateMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting || updateMutation.isPending}
            disabled={is409Conflict}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </Modal>
  );
};
