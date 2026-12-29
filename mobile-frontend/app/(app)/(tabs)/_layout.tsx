import { Tabs } from 'expo-router';
import { Platform } from 'react-native';

import { Icon } from '../../../src/components/ui/Icon';
import { STRINGS } from '../../../src/constants/strings';
import { THEME } from '../../../src/constants/theme';
import { useAuthStore } from '../../../src/store/auth.store';

export default function TabsLayout() {
  const permissions = useAuthStore((s) => s.permissions);
  const canViewTools = permissions.includes('inventory.materials.view');

  const tasksTitle = STRINGS.tabs?.tasks || 'My Tasks';
  const inventoryTitle = STRINGS.tabs?.inventory || 'Tools';
  const teamTitle = STRINGS.tabs?.team || 'Team';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: THEME.colors.primary,
        tabBarInactiveTintColor: THEME.colors.textMuted,
        tabBarStyle: {
          backgroundColor: THEME.colors.card,
          borderTopColor: THEME.colors.cardBorder,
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
        name="inventory"
        options={{
          title: inventoryTitle,
          href: canViewTools ? undefined : null,
          tabBarIcon: ({ color }) => (
            <Icon
              name="box"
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
