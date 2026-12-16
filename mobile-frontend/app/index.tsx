import React, { useEffect } from 'react';
import { useRouter } from 'expo-router';

import { LoadingScreen } from '../src/components/feedback/LoadingScreen';
import { getAccessToken, clearAuthTokens } from '../src/lib/storage/secure-store';
import { getMeApi } from '../src/features/auth/api/auth.api';
import { useAuthStore } from '../src/store/auth.store';

export default function IndexBootstrapRoute() {
  const router = useRouter();
  const setSession = useAuthStore((state) => state.setSession);

  useEffect(() => {
    let isMounted = true;

    async function checkAuthSession() {
      // Small delay so the user experiences a smooth, polished entrance animation
      const minDisplayPromise = new Promise((resolve) => setTimeout(resolve, 800));

      try {
        const token = await getAccessToken();
        await minDisplayPromise;

        if (!token) {
          if (isMounted) router.replace('/(auth)/login');
          return;
        }

        // Verify token with backend
        const meResp = await getMeApi(token);

        const isTechnician =
          meResp.roles?.some(
            (r) =>
              r.code === 'TECHNICIAN' ||
              r.code === 'OPERATOR_TECHNICIAN' ||
              r.code === 'OPERATOR'
          ) ||
          meResp.effective_permissions?.includes('work_orders.execute') ||
          meResp.effective_permissions?.includes('work_orders.read');

        if (isTechnician && meResp.user.status === 'ACTIVE') {
          setSession(token, meResp.user, meResp.roles, meResp.effective_permissions);
          if (isMounted) router.replace('/(app)/(tabs)');
        } else {
          await clearAuthTokens();
          if (isMounted) router.replace('/(auth)/login');
        }
      } catch {
        await clearAuthTokens();
        if (isMounted) router.replace('/(auth)/login');
      }
    }

    checkAuthSession();

    return () => {
      isMounted = false;
    };
  }, [router, setSession]);

  return (
    <LoadingScreen
      message="INITIALIZING FIELD WORKSTATION..."
      subMessage="Connecting to plant telemetry core"
    />
  );
}
