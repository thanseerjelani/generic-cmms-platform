import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { UserCheck } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { ConfirmPasswordField, PasswordField, TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { usersApi } from '@/lib/api/users.api';
import { acceptInvitationSchema, type AcceptInvitationFormData } from '@/lib/validation';

export function AcceptInvitationPage() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') || '';

  const [serverError, setServerError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<AcceptInvitationFormData>({
    resolver: zodResolver(acceptInvitationSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      token: tokenFromUrl,
      password: '',
      confirm_password: '',
    },
  });

  const onSubmit = async (data: AcceptInvitationFormData) => {
    setServerError(null);
    setIsSubmitting(true);

    try {
      await usersApi.acceptInvitation({
        token: data.token.trim(),
        password: data.password,
        confirm_password: data.confirm_password,
      });

      setIsSuccess(true);
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const message =
        errorObj.response?.data?.message ||
        'Unable to accept invitation. The invitation token may be expired or already consumed.';
      setServerError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSuccess) {
    return (
      <AuthLayout
        title="Account Activated"
        subtitle="Your invitation has been accepted and your password is set."
      >
        <div className="space-y-6">
          <Alert type="success" title="Ready to Sign In">
            Your user credentials are confirmed and your account status is active.
          </Alert>

          <Button variant="primary" size="lg" className="w-full rounded-md dark:shadow-glow-md" asChild>
            <Link to="/login">Sign In with Your Credentials</Link>
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Accept invitation & activate account"
      subtitle="Complete your profile configuration to access your organization's maintenance platform."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {serverError && (
          <Alert type="error" title="Activation Error">
            {serverError}
          </Alert>
        )}

        <TextField
          id="token"
          label="Invitation Token"
          required
          placeholder="Enter Invitation Token"
          hint="Supplied via your organizational invitation dispatch."
          error={errors.token?.message}
          {...register('token')}
        />

        <PasswordField
          id="password"
          label="Create Password"
          required
          placeholder="Enter Password"
          autoComplete="new-password"
          hint="8–128 characters, zero spaces."
          error={errors.password?.message}
          {...register('password')}
        />

        <ConfirmPasswordField
          id="confirm_password"
          label="Confirm Password"
          required
          placeholder="Confirm Password"
          error={errors.confirm_password?.message}
          {...register('confirm_password')}
        />

        <Button
          type="submit"
          variant="primary"
          size="lg"
          isLoading={isSubmitting}
          leftIcon={<UserCheck className="h-4 w-4" />}
          className="w-full mt-3 rounded-md dark:shadow-glow-md font-semibold"
        >
          Activate Account &amp; Proceed
        </Button>
      </form>

      <div className="mt-8 border-t border-border/70 pt-4 text-center text-xs text-muted-foreground">
        Already activated?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline underline-offset-4">
          Sign In
        </Link>
      </div>
    </AuthLayout>
  );
}
