import { Tabs } from 'expo-router';
import { Platform } from 'react-native';

import { Icon } from '../../../src/components/ui/Icon';
import { STRINGS } from '../../../src/constants/strings';
import { useAppTheme } from '../../../src/constants/theme';
import { useAuthStore } from '../../../src/store/auth.store';

export default function TabsLayout() {
  const theme = useAppTheme();
  const permissions = useAuthStore((s) => s.permissions);
  const canViewTools = permissions.includes('inventory.materials.view');
  const canViewSchedule =
    permissions.includes('pm.assignments.view') ||
    permissions.includes('pm.occurrences.view');

  const tasksTitle = STRINGS.tabs?.tasks || 'My Tasks';
  const inventoryTitle = STRINGS.tabs?.inventory || 'Tools';
  const scheduleTitle = STRINGS.tabs?.schedule || 'Schedule';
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
          ...theme.shadows.card,
        },
        tabBarLabelStyle: {
          fontSize: theme.fontSize.xs,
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
              color={typeof color === 'string' ? color : theme.colors.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="inventory"
        options={{
          title: inventoryTitle,
          href: canViewTools ? undefined : null,
          tabBarIcon: ({ color }) => (
            <Icon
              name="box"
              size={22}
              color={typeof color === 'string' ? color : theme.colors.primary}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="schedule"
        options={{
          title: scheduleTitle,
          href: canViewSchedule ? undefined : null,
          tabBarIcon: ({ color }) => (
            <Icon
              name="calendar"
              size={22}
              color={typeof color === 'string' ? color : theme.colors.primary}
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
              color={typeof color === 'string' ? color : theme.colors.primary}
            />
          ),
        }}
      />
    </Tabs>
  );
}
