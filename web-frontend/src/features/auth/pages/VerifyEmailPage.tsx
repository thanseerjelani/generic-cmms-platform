import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Mail, Sparkles } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { AuthLayout } from '@/layouts/AuthLayout';
import { usersApi } from '@/lib/api/users.api';

export function VerifyEmailPage() {
  const [searchParams] = useSearchParams();
  const tokenFromUrl = searchParams.get('token') || '';

  const [isLoading, setIsLoading] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleVerify = async (tokenToVerify: string) => {
    if (!tokenToVerify.trim()) {
      setErrorMessage('No verification token provided. Please check your email verification link.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await usersApi.verifyEmailChange(tokenToVerify.trim());
      setIsSuccess(true);
      setSuccessMessage(res.message || 'Your email address has been successfully verified.');
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      setErrorMessage(
        errorObj.response?.data?.message ||
          'Email verification failed. The link may have expired, already been used, or been invalidated.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (tokenFromUrl) {
      void handleVerify(tokenFromUrl);
    }
  }, [tokenFromUrl]);

  return (
    <AuthLayout
      title="Email Verification"
      subtitle="Confirming your updated login credentials"
    >
      <div className="space-y-6">
        {isLoading && (
          <div className="flex flex-col items-center justify-center p-8 space-y-4 text-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
            <p className="text-sm font-medium text-muted-foreground">
              Verifying your email token with server...
            </p>
          </div>
        )}

        {isSuccess && (
          <div className="space-y-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
              <CheckCircle2 className="h-8 w-8" />
            </div>

            <div className="space-y-2">
              <h3 className="font-display text-lg font-bold text-foreground">
                Email Address Verified
              </h3>
              <p className="text-sm text-muted-foreground">
                {successMessage}
              </p>
              <p className="text-xs text-muted-foreground/80 mt-1">
                Your login identity has been updated. Please sign in with your new email address.
              </p>
            </div>

            <div className="pt-2">
              <Link to="/login">
                <Button className="w-full flex items-center justify-center gap-2">
                  <Sparkles className="h-4 w-4" />
                  Continue to Sign In
                </Button>
              </Link>
            </div>
          </div>
        )}

        {!isLoading && !isSuccess && (
          <div className="space-y-5">
            {errorMessage ? (
              <Alert type="error" title="Verification Unsuccessful">
                {errorMessage}
              </Alert>
            ) : (
              <div className="text-center p-4">
                <Mail className="h-10 w-10 text-muted-foreground mx-auto mb-2" />
                <p className="text-sm text-muted-foreground">
                  Ready to verify your new email address.
                </p>
              </div>
            )}

            <div className="pt-2 space-y-3">
              {tokenFromUrl && (
                <Button
                  onClick={() => handleVerify(tokenFromUrl)}
                  className="w-full"
                  disabled={isLoading}
                >
                  Retry Verification
                </Button>
              )}

              <Link to="/login" className="block text-center">
                <Button variant="outline" className="w-full">
                  Back to Sign In
                </Button>
              </Link>
            </div>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
