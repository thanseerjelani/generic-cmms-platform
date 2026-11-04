import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, ShieldCheck, UserPlus } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { ConfirmPasswordField, EmailField, NameField, PasswordField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { setupApi } from '@/lib/api/setup.api';
import { registerAdminSchema, type RegisterAdminFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import type { SetupState } from '@/types/api';

export function RegisterPage() {
  const navigate = useNavigate();
  const setSetupToken = useAuthStore((s) => s.setSetupToken);

  const [setupState, setSetupState] = useState<SetupState | null>(null);
  const [isCheckingState, setIsCheckingState] = useState(true);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    async function checkInstallationStatus() {
      try {
        const res = await setupApi.getStatus();
        setSetupState(res.state);
      } catch {
        setServerError('Unable to connect to system setup service. Please verify server connectivity.');
      } finally {
        setIsCheckingState(false);
      }
    }
    checkInstallationStatus();
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterAdminFormData>({
    resolver: zodResolver(registerAdminSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      full_name: '',
      email: '',
      password: '',
      confirm_password: '',
    },
  });

  const onSubmit = async (data: RegisterAdminFormData) => {
    setServerError(null);
    setIsSubmitting(true);

    try {
      const response = await setupApi.registerAdmin({
        full_name: data.full_name.trim(),
        email: data.email.trim(),
        password: data.password,
        confirm_password: data.confirm_password,
      });

      // Save scoped setup token for organization finalization
      setSetupToken(response.setup_token);
      navigate('/setup/organization');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const message =
        errorObj.response?.data?.message ||
        'Registration failed. Please review your inputs or check setup state.';
      setServerError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isCheckingState) {
    return (
      <AuthLayout title="Initializing Installation Setup" subtitle="Checking setup status...">
        <div className="flex flex-col items-center justify-center py-12 text-sm text-muted-foreground">
          <div className="h-7 w-7 animate-spin rounded-full border-2 border-primary border-t-transparent mb-3" />
          <span className="font-mono text-xs">Verifying system installation invariants...</span>
        </div>
      </AuthLayout>
    );
  }

  // Branch 1: Installation already completed
  if (setupState === 'COMPLETED') {
    return (
      <AuthLayout
        title="Installation Completed"
        subtitle="This on-premises CMMS instance has already been initialized and configured."
      >
        <div className="space-y-6">
          <Alert type="info" title="Bootstrap Registration Closed">
            The initial system Administrator account and organizational parameters are fully provisioned.
            Further self-registration is closed for security compliance.
          </Alert>

          <Button
            variant="primary"
            size="lg"
            className="w-full rounded-xl shadow-glow-sm"
            rightIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() => navigate('/login')}
          >
            Proceed to Login
          </Button>
        </div>
      </AuthLayout>
    );
  }

  // Branch 2: Administrator already created, pending organization setup
  if (setupState === 'ADMIN_CREATED') {
    return (
      <AuthLayout
        title="Setup In Progress"
        subtitle="The primary administrator has already been registered for this instance."
      >
        <div className="space-y-6">
          <Alert type="warning" title="Organization Configuration Pending">
            Administrator credentials have been registered, but organization setup is incomplete.
            Please resume your setup session to finalize organization parameters.
          </Alert>

          <div className="flex flex-col gap-3">
            <Button
              variant="primary"
              size="lg"
              className="w-full rounded-xl shadow-glow-sm"
              rightIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => navigate('/setup/resume')}
            >
              Resume Setup Session
            </Button>
            <Button
              variant="secondary"
              size="md"
              className="w-full rounded-xl"
              onClick={() => navigate('/login')}
            >
              Return to Login
            </Button>
          </div>
        </div>
      </AuthLayout>
    );
  }

  // Branch 3: Fresh installation (NOT_STARTED)
  return (
    <AuthLayout
      title="Create your administrator account"
      subtitle="Configure the primary system governance account for this on-premises installation."
    >
      {/* Setup Step Progress Chip */}
      <div className="mb-5 flex items-center justify-between rounded-xl bg-muted/25 border border-border/60 px-3.5 py-2 font-mono text-xs">
        <span className="flex items-center gap-2 text-foreground font-semibold">
          <ShieldCheck className="h-3.5 w-3.5 text-primary" /> Step 1 of 2
        </span>
        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">
          Primary Admin Provisioning
        </span>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && (
          <Alert type="error" title="Setup Error">
            {serverError}
          </Alert>
        )}

        <NameField
          id="full_name"
          label="Full Name"
          required
          placeholder="e.g. Jane Doe"
          error={errors.full_name?.message}
          {...register('full_name')}
        />

        <EmailField
          id="email"
          label="Administrator Email"
          required
          placeholder="admin@plant.acme.com"
          hint="This address will receive system notifications and audit governance alerts."
          error={errors.email?.message}
          {...register('email')}
        />

        <PasswordField
          id="password"
          label="Password"
          required
          autoComplete="new-password"
          hint="8–128 characters, zero spaces. Unicode and symbols supported."
          error={errors.password?.message}
          {...register('password')}
        />

        <ConfirmPasswordField
          id="confirm_password"
          label="Confirm Password"
          required
          error={errors.confirm_password?.message}
          {...register('confirm_password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isSubmitting}
          leftIcon={<UserPlus className="h-4 w-4" />}
          className="w-full mt-3 rounded-xl shadow-glow-sm hover:shadow-glow-md transition-all font-semibold"
        >
          Create Administrator &amp; Continue
        </Button>
      </form>

      <div className="mt-8 border-t border-border/70 pt-4 text-center text-xs text-muted-foreground">
        Already have configured credentials?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline underline-offset-4">
          Sign In
        </Link>
      </div>
    </AuthLayout>
  );
}
