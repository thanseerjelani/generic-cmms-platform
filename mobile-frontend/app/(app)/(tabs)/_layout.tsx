import { Tabs } from 'expo-router';
import { Platform } from 'react-native';

import { Icon } from '../../../src/components/ui/Icon';
import { STRINGS } from '../../../src/constants/strings';
import { THEME, useAppTheme } from '../../../src/constants/theme';

export default function TabsLayout() {
  const theme = useAppTheme();
  const tasksTitle = STRINGS.tabs?.tasks || 'My Tasks';
  const teamTitle = STRINGS.tabs?.team || 'Team';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarStyle: {
          backgroundColor: theme.colors.card,
          borderTopColor: theme.colors.cardBorder,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 84 : 62,
          paddingBottom: Platform.OS === 'ios' ? 22 : 6,
          paddingTop: 6,
          ...THEME.shadows.card,
        },
        tabBarLabelStyle: {
          fontSize: THEME.fontSize.xs,
          fontWeight: '700',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: tasksTitle,
          tabBarIcon: ({ color }) => (
            <Icon
              name="clipboard"
              size={22}
              color={typeof color === 'string' ? color : THEME.colors.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="teams"
        options={{
          title: teamTitle,
          tabBarIcon: ({ color }) => (
            <Icon
              name="users"
              size={22}
              color={typeof color === 'string' ? color : THEME.colors.primary}
            />
          ),
        }}
      />
    </Tabs>
  );
}
