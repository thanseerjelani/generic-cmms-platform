import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, RotateCcw } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { EmailField, PasswordField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { setupApi } from '@/lib/api/setup.api';
import { setupResumeSchema, type SetupResumeFormData } from '@/lib/validation';
import { useAuthStore } from '@/store/auth.store';

export function SetupResumePage() {
  const navigate = useNavigate();
  const setSetupToken = useAuthStore((s) => s.setSetupToken);

  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<SetupResumeFormData>({
    resolver: zodResolver(setupResumeSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: SetupResumeFormData) => {
    setServerError(null);
    setIsSubmitting(true);

    try {
      const response = await setupApi.resume({
        email: data.email.trim(),
        password: data.password,
      });

      setSetupToken(response.setup_token);
      navigate('/setup/organization');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const message =
        errorObj.response?.data?.message ||
        'Unable to resume setup session. Please verify your administrator credentials or check setup state.';
      setServerError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Resume setup session"
      subtitle="Re-authenticate as the initial Administrator to continue organization configuration."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate autoComplete="off">
        {serverError && (
          <Alert type="error" title="Resume Failed">
            {serverError}
          </Alert>
        )}

        <EmailField
          id="email"
          label="Administrator Email"
          required
          placeholder="admin@plant.acme.com"
          error={errors.email?.message}
          {...register('email')}
        />

        <PasswordField
          id="password"
          label="Administrator Password"
          required
          placeholder="••••••••"
          error={errors.password?.message}
          {...register('password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isSubmitting}
          leftIcon={<RotateCcw className="h-4 w-4" />}
          rightIcon={<ArrowRight className="h-4 w-4" />}
          className="w-full mt-3 rounded-xl shadow-glow-sm hover:shadow-glow-md transition-all font-semibold"
        >
          Resume &amp; Continue Setup
        </Button>
      </form>

      <div className="mt-8 border-t border-border/70 pt-4 text-center text-xs text-muted-foreground space-y-2">
        <div>
          Installation already completed?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline underline-offset-4">
            Go to Sign In
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
}
