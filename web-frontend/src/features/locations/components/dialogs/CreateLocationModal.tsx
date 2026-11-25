/**
 * CreateLocationModal — popup card for creating a new location
 * without leaving the Locations & Sites explorer.
 */

import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuthStore } from '@/store/auth.store';
import { departmentsApi } from '@/lib/api/departments.api';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { useOrganizationSettingsQuery } from '@/features/locations/hooks/useOrganizationSettingsQuery';
import { useCreateLocationMutation } from '@/features/locations/hooks/useCreateLocationMutation';
import { LocationForm } from '@/features/locations/components/LocationForm';
import { toast } from '@/store/toast.store';
import type {
  LocationCreateRequest,
  LocationDetail,
} from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

export interface CreateLocationModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialParentLocation?: {
    id: string;
    name: string;
    location_code: string;
    type_code: string;
  } | null;
  onCreated?: (location: LocationDetail) => void;
}

export function CreateLocationModal({
  isOpen,
  onClose,
  initialParentLocation = null,
  onCreated,
}: CreateLocationModalProps) {
  const { hasPermission } = useAuthStore();
  const canChangeCode = hasPermission('locations.change_code');

  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentStatus, setDepartmentStatus] = useState<
    'IDLE' | 'LOADING' | 'SUCCESS' | 'FORBIDDEN' | 'ERROR'
  >('IDLE');
  const [departmentErrorMessage, setDepartmentErrorMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  const { data: locationTypes, isLoading: isLoadingTypes } = useLocationTypesQuery({
    enabled: isOpen,
  });

  const {
    data: orgSettings,
    isLoading: isSettingsLoading,
    isError: isSettingsError,
    error: settingsError,
    refetch: refetchSettings,
  } = useOrganizationSettingsQuery({ enabled: isOpen });

  const rawCodeMode = orgSettings?.settings_json?.['location.code_mode'];
  const codeMode: 'AUTO' | 'MANUAL' = rawCodeMode === 'MANUAL' ? 'MANUAL' : 'AUTO';

  const fetchDepartments = useCallback(() => {
    setDepartmentStatus('LOADING');
    setDepartmentErrorMessage(null);

    departmentsApi
      .listDepartments({ status: 'ACTIVE' })
      .then((data) => {
        setDepartments(data);
        setDepartmentStatus('SUCCESS');
      })
      .catch((err: unknown) => {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 403) {
          setDepartments([]);
          setDepartmentStatus('FORBIDDEN');
        } else {
          const msg =
            (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
            (err as { message?: string })?.message ||
            'Failed to load organizational departments.';
          setDepartments([]);
          setDepartmentStatus('ERROR');
          setDepartmentErrorMessage(msg);
        }
      });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setServerError(null);
    fetchDepartments();
  }, [isOpen, fetchDepartments]);

  const { mutateAsync: createLocation, isPending: isSubmitting } = useCreateLocationMutation({
    onSuccess: (created) => {
      toast.success('Location created successfully.');
      onCreated?.(created);
      onClose();
    },
    onError: (err: unknown) => {
      const errorObj = err as {
        response?: { data?: { message?: string; detail?: string | Array<{ msg: string }> } };
        message?: string;
      };
      const msg =
        errorObj.response?.data?.message ||
        (typeof errorObj.response?.data?.detail === 'string'
          ? errorObj.response.data.detail
          : Array.isArray(errorObj.response?.data?.detail)
            ? errorObj.response.data.detail.map((d) => d.msg).join(', ')
            : errorObj.message) ||
        'Failed to create location. Please check your inputs and try again.';
      setServerError(msg);
      toast.error(msg);
    },
  });

  const handleSubmit = async (data: LocationCreateRequest) => {
    setServerError(null);
    await createLocation(data);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className="max-w-3xl max-h-[90vh] overflow-y-auto"
      data-testid="create-location-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-bold text-foreground">
              Create New Location
            </h2>
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 font-mono text-[10px] text-primary border border-primary/20">
              <Plus className="h-3 w-3" />
              New Asset Node
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Define a plant, building, production line, or zone in the hierarchy.
          </p>
        </div>
        <button
          type="button"
          onClick={handleClose}
          disabled={isSubmitting}
          className="rounded p-1 text-muted-foreground hover:text-foreground shrink-0"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {isSettingsLoading ? (
        <div className="flex flex-col items-center justify-center py-12 text-center space-y-3">
          <RefreshCw className="h-6 w-6 animate-spin text-primary" />
          <p className="text-xs font-mono text-muted-foreground">
            Verifying organization code generation configuration...
          </p>
        </div>
      ) : isSettingsError ? (
        <div className="space-y-4">
          <Alert type="error" title="Configuration Error">
            <div className="space-y-1">
              <p>
                Failed to load organization settings. Location code generation mode cannot be
                verified.
              </p>
              <p className="text-xs text-muted-foreground font-mono">
                {(settingsError as { message?: string })?.message || 'Network communication error'}
              </p>
            </div>
          </Alert>
          <div className="flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={handleClose}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={() => void refetchSettings()}>
              Retry
            </Button>
          </div>
        </div>
      ) : (
        <LocationForm
          locationTypes={locationTypes}
          departments={departments}
          departmentStatus={departmentStatus}
          departmentErrorMessage={departmentErrorMessage}
          onRetryDepartments={fetchDepartments}
          isLoadingTypes={isLoadingTypes}
          isSubmitting={isSubmitting}
          canChangeCode={canChangeCode}
          codeMode={codeMode}
          initialParentLocation={initialParentLocation}
          onSubmit={handleSubmit}
          onCancel={handleClose}
          serverError={serverError}
        />
      )}
    </Modal>
  );
}
