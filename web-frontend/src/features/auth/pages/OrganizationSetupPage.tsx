import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Rocket } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { SelectField, TextField, TextareaField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { SETUP_FLOW_STEPS, SetupStepper } from '@/components/ui/SetupStepper';
import { AuthLayout } from '@/layouts/AuthLayout';
import { authApi } from '@/lib/api/auth.api';
import { setupApi } from '@/lib/api/setup.api';
import { orgSetupSchema, type OrgSetupFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';

export function OrganizationSetupPage() {
  const navigate = useNavigate();
  const { setupToken, setSession } = useAuthStore();

  const [serverError, setServerError] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Dev-only: unlock UI without register/resume so layout can be reviewed.
  const isDevPreview = import.meta.env.DEV && !setupToken;
  const canSubmit = Boolean(setupToken) || isDevPreview;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<OrgSetupFormData>({
    resolver: zodResolver(orgSetupSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      name: '',
      industry: 'Manufacturing',
      country_code: 'IN',
      timezone: 'Asia/Kolkata',
      currency_code: 'INR',
      estimated_team_size_range: '51-200',
      website: '',
      address: '',
      default_work_order_priority: 'MEDIUM',
      require_work_order_approval: true,
    },
  });

  const onSubmit = async (data: OrgSetupFormData) => {
    setServerError(null);
    setPreviewNotice(null);

    if (isDevPreview) {
      setPreviewNotice(
        'Dev preview only — organization was not created. Complete register/resume for a real setup session.',
      );
      return;
    }

    if (!setupToken) {
      setServerError('No active setup token found. Please resume your setup session.');
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await setupApi.finalizeOrganization({
        name: data.name.trim(),
        industry: data.industry.trim(),
        country_code: data.country_code.toUpperCase(),
        timezone: data.timezone,
        currency_code: data.currency_code.toUpperCase(),
        estimated_team_size_range: data.estimated_team_size_range || null,
        website: data.website || null,
        address: data.address || null,
        default_work_order_priority: data.default_work_order_priority,
        require_work_order_approval: data.require_work_order_approval,
        mandatory_site_for_assets: true,
        only_allow_leaf_locations: true,
        allow_unassigned_members_to_contribute_to_work_order: false,
        working_days: [1, 2, 3, 4, 5],
      });

      // Update in-memory auth state with access token
      useAuthStore.getState().setAccessToken(response.access_token);

      // Load active user profile and effective permissions
      const me = await authApi.getCurrentUser();
      setSession(me, response.access_token);

      navigate('/', { replace: true });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const message =
        errorObj.response?.data?.message ||
        'Failed to finalize organization setup. Please check input parameters.';
      setServerError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Set up your organization"
      subtitle="Establish operating enterprise identity, timezones, and maintenance policies."
    >
      <SetupStepper steps={SETUP_FLOW_STEPS} currentStep={2} className="mb-5" />

      {isDevPreview && (
        <Alert type="info" title="Dev preview mode" className="mb-6">
          Register skipped for UI review. Form is unlocked; finalize will not call the API.
        </Alert>
      )}

      {!setupToken && !isDevPreview && (
        <Alert type="warning" title="Setup Session Required" className="mb-6">
          You must possess an active setup authorization token from the bootstrap step.{' '}
          <button
            type="button"
            onClick={() => navigate('/setup/resume')}
            className="font-semibold underline hover:text-foreground"
          >
            Click here to resume setup with your admin credentials.
          </button>
        </Alert>
      )}

      {previewNotice && (
        <Alert type="info" title="Preview submit" className="mb-6">
          {previewNotice}
        </Alert>
      )}

      {serverError && (
        <Alert type="error" title="Setup Finalization Error" className="mb-6">
          {serverError}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        <TextField
          id="name"
          label="Organization / Plant Name"
          required
          placeholder="Enter Organization Name"
          error={errors.name?.message}
          {...register('name')}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            id="industry"
            label="Industry Sector"
            required
            placeholder="e.g. Manufacturing, Energy"
            error={errors.industry?.message}
            {...register('industry')}
          />

          <TextField
            id="country_code"
            label="Country Code (ISO 2-letter)"
            required
            placeholder="Enter Country Code"
            maxLength={2}
            error={errors.country_code?.message}
            {...register('country_code')}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            id="timezone"
            label="Operating Timezone"
            required
            placeholder="Enter Timezone"
            hint="IANA format (e.g. UTC, Asia/Kolkata)"
            error={errors.timezone?.message}
            {...register('timezone')}
          />

          <TextField
            id="currency_code"
            label="Currency Code (3-letter)"
            required
            placeholder="Enter Currency Code"
            maxLength={3}
            error={errors.currency_code?.message}
            {...register('currency_code')}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <SelectField
            id="estimated_team_size_range"
            label="Estimated Team Size"
            options={[
              { value: '1-10', label: '1 - 10 technicians' },
              { value: '11-50', label: '11 - 50 technicians' },
              { value: '51-200', label: '51 - 200 technicians' },
              { value: '201-500', label: '201 - 500 technicians' },
              { value: '500+', label: '500+ technicians' },
            ]}
            error={errors.estimated_team_size_range?.message}
            {...register('estimated_team_size_range')}
          />

          <SelectField
            id="default_work_order_priority"
            label="Default Work Order Priority"
            options={[
              { value: 'LOW', label: 'Low' },
              { value: 'MEDIUM', label: 'Medium' },
              { value: 'HIGH', label: 'High' },
              { value: 'CRITICAL', label: 'Critical' },
            ]}
            error={errors.default_work_order_priority?.message}
            {...register('default_work_order_priority')}
          />
        </div>

        <TextField
          id="website"
          label="Corporate Website"
          placeholder="Enter Website URL"
          error={errors.website?.message}
          {...register('website')}
        />

        <TextareaField
          id="address"
          label="Plant / Facility Address"
          placeholder="Enter Address"
          error={errors.address?.message}
          {...register('address')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isSubmitting}
          disabled={!canSubmit}
          leftIcon={<Rocket className="h-4 w-4" />}
          className="w-full mt-4 rounded-md dark:shadow-glow-md font-semibold"
        >
          Finalize Setup &amp; Launch Cockpit
        </Button>
      </form>
    </AuthLayout>
  );
}
