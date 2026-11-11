import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, LogIn, Settings } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { EmailField, PasswordField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { authApi } from '@/lib/api/auth.api';
import { loginSchema, type LoginFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const setSession = useAuthStore((s) => s.setSession);

  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/';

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

      // Set in-memory access token so subsequent request sends Bearer token
      useAuthStore.getState().setAccessToken(response.access_token);

      // Fetch active user details with effective permissions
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

  return (
    <AuthLayout
      title="Sign in to your account"
      subtitle="Enter your authorized credentials to access your industrial workspace."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate autoComplete="off">
        {serverError && (
          <Alert type="error" title="Authentication Failed">
            {serverError}
          </Alert>
        )}

        <EmailField
          id="email"
          label="Email Address"
          required
          placeholder="admin@plant.acme.com"
          autoComplete="off"
          error={errors.email?.message}
          {...register('email')}
        />

        <PasswordField
          id="password"
          label="Password"
          required
          placeholder="••••••••"
          autoComplete="off"
          error={errors.password?.message}
          {...register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isLoading}
          leftIcon={<LogIn className="h-4 w-4" />}
          className="w-full !h-12 mt-2 rounded-md font-semibold dark:shadow-glow-md"
        >
          Sign in
        </Button>
      </form>

      <div className="mt-6 border-t border-border pt-6 space-y-4">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <Settings className="h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-foreground">Initial Deployment?</div>
              <div className="text-xs text-muted-foreground">Setup primary admin &amp; facility</div>
            </div>
          </div>
          <Link
            to="/register"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            Setup <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        <p className="text-center text-xs text-muted-foreground">
          Interrupted setup session?{' '}
          <Link
            to="/setup/resume"
            className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80 dark:text-accent"
          >
            Resume Organization Setup
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
