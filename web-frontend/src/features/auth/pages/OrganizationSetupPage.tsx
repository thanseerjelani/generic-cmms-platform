import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Building2, ChevronDown, Sparkles } from 'lucide-react';

import { MaintOpsLogo } from '@/components/branding';
import { Alert } from '@/components/feedback/Alert';
import { FloatingLabelsProvider, SelectField, TextField, TextareaField } from '@/components/forms';
import { WorkingDaysSelector } from '@/components/forms/WorkingDaysSelector';
import { Button } from '@/components/ui/Button';
import { SETUP_FLOW_STEPS, SetupStepper } from '@/components/ui/SetupStepper';
import ShapeGrid from '@/components/ui/ShapeGrid';
import { authApi } from '@/lib/api/auth.api';
import { setupApi } from '@/lib/api/setup.api';
import { orgSetupSchema, type OrgSetupFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';

type AccordionSection = 1 | 2;

export function OrganizationSetupPage() {
  const navigate = useNavigate();
  const { setupToken, setSession } = useAuthStore();

  const [serverError, setServerError] = useState<string | null>(null);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [section, setSection] = useState<AccordionSection>(1);
  const [section1Done, setSection1Done] = useState(false);

  const isDevPreview = import.meta.env.DEV && !setupToken;
  const canSubmit = Boolean(setupToken) || isDevPreview;

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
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
      estimated_team_size_range: '1-10',
      website: '',
      address: '',
      default_work_order_priority: 'MEDIUM',
      require_work_order_approval: true,
      working_days: [1, 2, 3, 4, 5],
    },
  });

  const workingDays = watch('working_days');

  const goToAdditionalDetails = async () => {
    const valid = await trigger(['name', 'industry', 'country_code']);
    if (!valid) return;
    setSection1Done(true);
    setSection(2);
  };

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
        working_days: data.working_days,
      });

      useAuthStore.getState().setAccessToken(response.access_token);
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
    <div className="relative min-h-screen w-full overflow-hidden bg-background">
      <div className="pointer-events-none absolute inset-0 opacity-70">
        <ShapeGrid
          shape="square"
          direction="diagonal"
          lineColor="#cbd5e1"
          hoverColor="#3B82F6"
          hoverFillColor="#EFF6FF"
          fillOpacity={0.2}
          cellSize={44}
          speed={0.35}
          lineWidth={1}
          radius={1.5}
          trail={1.2}
          fade={0.45}
          glow={0.25}
          clickCascade={false}
          intro
          opacity={0.9}
          backgroundColor="transparent"
        />
      </div>

      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 py-8 sm:px-6 lg:py-12">
        <div className="mb-8 flex flex-col items-center text-center">
          <MaintOpsLogo variant="compact" size="md" onDark={false} />
          <h1 className="mt-5 font-display text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Organization Setup
          </h1>
          <div className="mt-2 h-1 w-16 rounded-full bg-gradient-to-r from-primary to-primary/40" />
          <p className="mt-3 max-w-lg text-sm text-muted-foreground">
            Complete your organization setup to access the full CMMS platform.
          </p>
        </div>

        <SetupStepper steps={SETUP_FLOW_STEPS} currentStep={2} className="mb-6" />

        {isDevPreview && (
          <Alert type="info" title="Dev preview mode" className="mb-4">
            Register skipped for UI review. Form is unlocked; finalize will not call the API.
          </Alert>
        )}

        {!setupToken && !isDevPreview && (
          <Alert type="warning" title="Setup Session Required" className="mb-4">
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
          <Alert type="info" title="Preview submit" className="mb-4">
            {previewNotice}
          </Alert>
        )}

        {serverError && (
          <Alert type="error" title="Setup Finalization Error" className="mb-4">
            {serverError}
          </Alert>
        )}

        <div className="rounded-2xl border border-border bg-card p-5 shadow-lg sm:p-7">
          <div className="mb-5">
            <h2 className="font-display text-xl font-bold text-foreground">Organization Details</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Tell us about your organization to customize your experience
            </p>
          </div>

          <FloatingLabelsProvider>
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-3" noValidate>
              {/* ── Accordion section 1 ───────────────────────────────────── */}
              <div className="overflow-hidden rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setSection(1)}
                  className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                    section === 1 ? 'bg-muted/60' : 'bg-muted/30 hover:bg-muted/50'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      section1Done && section !== 1
                        ? 'bg-emerald-500/15 text-emerald-600'
                        : 'bg-primary/15 text-primary'
                    }`}
                  >
                    {section1Done && section !== 1 ? (
                      <Building2 className="h-3.5 w-3.5" />
                    ) : (
                      '1'
                    )}
                  </span>
                  <span className="flex-1 text-sm font-semibold text-foreground">
                    Organization Information
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-muted-foreground transition-transform ${
                      section === 1 ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {section === 1 && (
                  <div className="space-y-4 border-t border-border bg-card px-4 py-5">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <TextField
                        id="name"
                        label="Organization Name"
                        required
                        placeholder="Enter your organization name"
                        error={errors.name?.message}
                        {...register('name')}
                      />
                      <TextField
                        id="industry"
                        label="Industry"
                        required
                        placeholder="e.g., Manufacturing, Healthcare, Energy"
                        error={errors.industry?.message}
                        {...register('industry')}
                      />
                      <TextField
                        id="country_code"
                        label="Country Code"
                        required
                        placeholder="IN"
                        maxLength={2}
                        error={errors.country_code?.message}
                        {...register('country_code')}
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
                      label="Website"
                      placeholder="https://your-company.com"
                      error={errors.website?.message}
                      {...register('website')}
                    />
                  </div>
                )}
              </div>

              {/* ── Accordion section 2 ───────────────────────────────────── */}
              <div className="overflow-hidden rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => {
                    if (section1Done || section === 2) setSection(2);
                    else void goToAdditionalDetails();
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors ${
                    section === 2 ? 'bg-muted/60' : 'bg-muted/30 hover:bg-muted/50'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                      section === 2
                        ? 'bg-primary/15 text-primary'
                        : 'border border-muted-foreground/30 text-muted-foreground'
                    }`}
                  >
                    2
                  </span>
                  <span
                    className={`flex-1 text-sm font-semibold ${
                      section === 2 ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    Additional Details
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 text-muted-foreground transition-transform ${
                      section === 2 ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {section === 2 && (
                  <div className="space-y-4 border-t border-border bg-card px-4 py-5">
                    <div className="flex gap-3 rounded-lg border border-primary/20 bg-primary/5 px-3.5 py-3">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        These details help personalize onboarding. You can update them later in
                        Organization Settings.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <TextareaField
                        id="address"
                        label="Address"
                        placeholder="Enter your address"
                        error={errors.address?.message}
                        {...register('address')}
                      />
                      <TextField
                        id="timezone"
                        label="Timezone"
                        required
                        placeholder="Asia/Kolkata"
                        hint="IANA format"
                        error={errors.timezone?.message}
                        {...register('timezone')}
                      />
                      <TextField
                        id="currency_code"
                        label="Currency"
                        required
                        placeholder="INR"
                        maxLength={3}
                        error={errors.currency_code?.message}
                        {...register('currency_code')}
                      />
                      <SelectField
                        id="estimated_team_size_range"
                        label="Estimated Team Size"
                        options={[
                          { value: '1-10', label: '1 - 10' },
                          { value: '11-50', label: '11 - 50' },
                          { value: '51-200', label: '51 - 200' },
                          { value: '201-500', label: '201 - 500' },
                          { value: '500+', label: '500+' },
                        ]}
                        error={errors.estimated_team_size_range?.message}
                        {...register('estimated_team_size_range')}
                      />
                    </div>

                    <WorkingDaysSelector
                      variant="inline"
                      value={workingDays}
                      onChange={(days) => setValue('working_days', days, { shouldDirty: true })}
                    />
                  </div>
                )}
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  className="min-w-[7.5rem] rounded-md"
                  onClick={() => {
                    if (section === 2) setSection(1);
                    else navigate('/register');
                  }}
                >
                  Back
                </Button>

                {section === 1 ? (
                  <Button
                    type="button"
                    variant="primary"
                    size="lg"
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                    className="flex-1 rounded-md font-semibold"
                    onClick={() => void goToAdditionalDetails()}
                  >
                    Next Step
                  </Button>
                ) : (
                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    isLoading={isSubmitting}
                    disabled={!canSubmit}
                    rightIcon={<ArrowRight className="h-4 w-4" />}
                    className="flex-1 rounded-md font-semibold"
                  >
                    Create Organization
                  </Button>
                )}
              </div>
            </form>
          </FloatingLabelsProvider>
        </div>
      </div>
    </div>
  );
}
