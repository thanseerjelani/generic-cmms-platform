import { Redirect, Stack } from 'expo-router';
import { hasTechnicianMobileAccess } from '../../src/features/auth/utils/roleGuard';
import { useAuthStore } from '../../src/store/auth.store';

export default function AuthenticatedLayout() {
  const { isAuthenticated, isLoading, roles } = useAuthStore();

  // If not authenticated or not a Technician, redirect to login
  if (!isLoading && (!isAuthenticated || !hasTechnicianMobileAccess(roles))) {
    return <Redirect href="/(auth)/login" />;
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
      }}
    />
  );
}
