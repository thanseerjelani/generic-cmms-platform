import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, LogIn, Sparkles } from 'lucide-react';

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
          className="w-full mt-3 rounded-xl shadow-glow-sm hover:shadow-glow-md transition-all font-semibold"
        >
          Sign in
        </Button>
      </form>

      <div className="mt-8 border-t border-border/70 pt-5 text-center text-xs text-muted-foreground space-y-3">
        <div className="flex items-center justify-between p-3 rounded-xl bg-muted/20 border border-border/50 text-left">
          <div>
            <div className="font-semibold text-foreground text-xs flex items-center gap-1.5">
              <Sparkles className="h-3 w-3 text-primary" /> Initial Deployment?
            </div>
            <div className="text-[11px] text-muted-foreground">Setup primary admin &amp; facility</div>
          </div>
          <Link
            to="/register"
            className="inline-flex items-center gap-1 rounded-lg bg-primary/10 border border-primary/20 px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors"
          >
            Setup <ArrowRight className="h-3 w-3" />
          </Link>
        </div>

        <div className="text-[11px]">
          Interrupted setup session?{' '}
          <Link to="/setup/resume" className="text-muted-foreground hover:text-foreground font-medium underline underline-offset-4">
            Resume Organization Setup
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
