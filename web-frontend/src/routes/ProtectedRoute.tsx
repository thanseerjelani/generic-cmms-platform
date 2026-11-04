import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { AccessDeniedPage } from '@/features/foundation/pages/AccessDeniedPage';
import { authApi } from '@/lib/api/auth.api';
import { useAuthStore } from '@/store/auth.store';

interface ProtectedRouteProps {
  requiredPermission?: string;
  requiredRole?: string;
}

export function ProtectedRoute({ requiredPermission, requiredRole }: ProtectedRouteProps) {
  const location = useLocation();
  const {
    isAuthenticated,
    isInitialized,
    hasPermission,
    hasAnyRole,
    setSession,
    clearSession,
    setInitialized,
  } = useAuthStore();

  const [isVerifying, setIsVerifying] = useState(!isInitialized);

  useEffect(() => {
    async function restoreSession() {
      if (isInitialized) {
        setIsVerifying(false);
        return;
      }

      try {
        // Attempt silent session restoration using httpOnly refresh cookie
        const refreshRes = await authApi.refresh();
        useAuthStore.getState().setAccessToken(refreshRes.access_token);
        const me = await authApi.getCurrentUser();
        setSession(me, refreshRes.access_token);
      } catch {
        clearSession();
      } finally {
        setInitialized(true);
        setIsVerifying(false);
      }
    }

    restoreSession();
  }, [isInitialized, setSession, clearSession, setInitialized]);

  if (isVerifying) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="font-mono text-xs tracking-wider text-muted-foreground uppercase">
            Restoring session...
          </span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return <AccessDeniedPage />;
  }

  if (requiredRole && !hasAnyRole([requiredRole])) {
    return <AccessDeniedPage />;
  }

  return <Outlet />;
}
