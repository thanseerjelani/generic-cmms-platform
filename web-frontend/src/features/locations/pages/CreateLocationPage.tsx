/**
 * CreateLocationPage Component.
 * Dedicated orchestrator page for creating a new Location.
 * Routed to /locations/create and protected by locations.create permission.
 * Integrates:
 * - Organization settings for AUTO vs MANUAL location code generation
 * - Resilient department query with 403 (FORBIDDEN) and network error states
 * - Dynamic location types transition validation
 */

import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Plus, RefreshCw } from 'lucide-react';
import { SubPageContainer } from '@/components/layout/SubPageContainer';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/store/auth.store';
import { departmentsApi } from '@/lib/api/departments.api';
import { useLocationTypesQuery } from '@/features/locations/hooks/useLocationTypesQuery';
import { useOrganizationSettingsQuery } from '@/features/locations/hooks/useOrganizationSettingsQuery';
import { useCreateLocationMutation } from '@/features/locations/hooks/useCreateLocationMutation';
import { LocationForm } from '@/features/locations/components/LocationForm';
import type { LocationCreateRequest } from '@/features/locations/types/location.types';
import type { Department } from '@/types/api';

export function CreateLocationPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasPermission } = useAuthStore();
  const canChangeCode = hasPermission('locations.change_code');

  // Initial parent location passed via navigation state if user initiated creation from a parent
  const initialParent = (location.state as {
    initialParent?: { id: string; name: string; location_code: string; type_code: string };
  })?.initialParent || null;

  const [departments, setDepartments] = useState<Department[]>([]);
  const [departmentStatus, setDepartmentStatus] = useState<
    'IDLE' | 'LOADING' | 'SUCCESS' | 'FORBIDDEN' | 'ERROR'
  >('IDLE');
  const [departmentErrorMessage, setDepartmentErrorMessage] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);

  // Fetch Location Types catalogue
  const { data: locationTypes, isLoading: isLoadingTypes } = useLocationTypesQuery();

  // Fetch Organization Settings to inspect location.code_mode
  const {
    data: orgSettings,
    isLoading: isSettingsLoading,
    isError: isSettingsError,
    error: settingsError,
    refetch: refetchSettings,
  } = useOrganizationSettingsQuery();

  // Derive code mode (AUTO vs MANUAL)
  const rawCodeMode = orgSettings?.settings_json?.['location.code_mode'];
  const codeMode: 'AUTO' | 'MANUAL' = rawCodeMode === 'MANUAL' ? 'MANUAL' : 'AUTO';

  // Fetch departments with explicit permission (403) and network error handling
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
          // Caller lacks departments.read; location can still be created without an assigned department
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
    fetchDepartments();
  }, [fetchDepartments]);

  // Location Creation Mutation
  const { mutateAsync: createLocation, isPending: isSubmitting } =
    useCreateLocationMutation({
      onSuccess: () => {
        // Return to locations explorer without full page reload
        navigate('/locations', { replace: true });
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
      },
    });

  const handleSubmit = async (data: LocationCreateRequest) => {
    setServerError(null);
    await createLocation(data);
  };

  const handleCancel = () => {
    navigate('/locations');
  };

  return (
    <SubPageContainer
      header={{
        backTo: '/locations',
        backLabel: 'Back to Locations',
        title: (
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-foreground font-display">
              Create New Location
            </h1>
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary border border-primary/20">
              <Plus className="h-3 w-3" />
              New Asset Node
            </span>
          </div>
        ),
        subtitle:
          'Define a physical plant, building, production line, or storage zone in the organizational hierarchy.',
      }}
    >
      <div className="rounded-lg border border-border bg-card p-6 shadow-card max-w-4xl">
        {isSettingsLoading ? (
          <div className="flex flex-col items-center justify-center p-12 text-center space-y-3">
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
                  Failed to load organization settings. Location code generation mode cannot be verified.
                </p>
                <p className="text-xs text-muted-foreground font-mono">
                  {(settingsError as { message?: string })?.message || 'Network communication error'}
                </p>
              </div>
            </Alert>
            <div className="flex justify-end gap-3 pt-2">
              <Button type="button" variant="outline" onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => refetchSettings()}
              >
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
            initialParentLocation={initialParent}
            onSubmit={handleSubmit}
            onCancel={handleCancel}
            serverError={serverError}
          />
        )}
      </div>
    </SubPageContainer>
  );
}
