/**
 * Root application component.
 *
 * Composes AppProviders (global context) and AppRouter (page routing).
 * Keep this file thin — configuration and context belong in providers.tsx
 * and router.tsx respectively.
 */
import { GlobalConfirmDialog } from '@/components/feedback/GlobalConfirmDialog';
import { ToastHost } from '@/components/feedback/ToastHost';

import { AppProviders } from './providers';
import { AppRouter } from './router';

export function App() {
  return (
    <AppProviders>
      <AppRouter />
      <ToastHost />
      <GlobalConfirmDialog />
    </AppProviders>
  );
}
