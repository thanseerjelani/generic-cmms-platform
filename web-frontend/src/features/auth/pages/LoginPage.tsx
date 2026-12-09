import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, History } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { EmailField, PasswordField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { authApi } from '@/lib/api/auth.api';
import { setupApi } from '@/lib/api/setup.api';
import { loginSchema, type LoginFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';
import type { SetupState } from '@/types/api';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const setSession = useAuthStore((s) => s.setSession);

  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [setupState, setSetupState] = useState<SetupState | null>(null);

  const nextParam = searchParams.get('next');
  const safeNext =
    nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;
  const from =
    safeNext || (location.state as { from?: { pathname: string } })?.from?.pathname || '/';

  useEffect(() => {
    let cancelled = false;
    setupApi
      .getStatus()
      .then((res) => {
        if (!cancelled) setSetupState(res.state);
      })
      .catch(() => {
        if (!cancelled) setSetupState(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    setServerError(null);
    setIsLoading(true);

    try {
      const response = await authApi.login({
        email: data.email.trim(),
        password: data.password,
      });

      useAuthStore.getState().setAccessToken(response.access_token);
      const me = await authApi.getCurrentUser();
      setSession(me, response.access_token);
      navigate(from, { replace: true });
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const message =
        errorObj.response?.data?.message ||
        'Unable to sign in. Please verify your credentials or network connection.';
      setServerError(message);
    } finally {
      setIsLoading(false);
    }
  };

  // Resume only when admin was created but org setup was left incomplete.
  // If admin + org were finished in one go (COMPLETED), resume never appears.
  const showCreateAccount = setupState === 'NOT_STARTED' || setupState === null;
  const showResume = setupState === 'ADMIN_CREATED';

  return (
    <AuthLayout
      title="Sign in to workspace"
      subtitle="Use your assigned plant credentials to continue."
      shapeGrid
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate autoComplete="off">
        {serverError && (
          <Alert type="error" title="Authentication Failed">
            {serverError}
          </Alert>
        )}

        <EmailField
          id="email"
          label="Work Email"
          required
          placeholder="admin@maintops.io"
          autoComplete="off"
          error={errors.email?.message}
          {...register('email')}
        />

        <PasswordField
          id="password"
          label="Password"
          required
          placeholder="Enter password"
          autoComplete="off"
          error={errors.password?.message}
          {...register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isLoading}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="mt-2 w-full !h-12 rounded-md font-semibold tracking-wide uppercase"
        >
          Sign In
        </Button>
      </form>

      {(showCreateAccount || showResume) && (
        <div className="mt-6 space-y-4">
          {showCreateAccount && (
            <p className="text-center text-sm text-muted-foreground">
              New to MaintOps?{' '}
              <Link
                to="/register"
                className="font-semibold text-primary hover:underline underline-offset-4"
              >
                Create Admin Account
              </Link>
            </p>
          )}

          {showResume && (
            <div className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                <History className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-foreground">
                  Already started registration?
                </div>
                <div className="text-xs text-muted-foreground">
                  Admin is registered but organization setup is incomplete. Sign-in stays locked
                  until you finish setup.
                </div>
              </div>
              <Link
                to="/setup/resume"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-card px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
              >
                Resume setup <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
