import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';

import { useAppTheme } from '../src/constants/theme';
import { queryClient } from '../src/lib/query/queryClient';
import { useThemeStore } from '../src/store/theme.store';

export default function RootLayout() {
  const hydrateTheme = useThemeStore((state) => state.hydrateTheme);
  const theme = useAppTheme();

  useEffect(() => {
    void hydrateTheme();
  }, [hydrateTheme]);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style={theme.isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.background },
        }}
      />
    </QueryClientProvider>
  );
}
