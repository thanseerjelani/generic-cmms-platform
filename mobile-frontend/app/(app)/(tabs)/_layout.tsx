import { Tabs } from 'expo-router';

import { DrawerProvider } from '../../../src/components/navigation/SideDrawer';

export default function TabsLayout() {
  return (
    <DrawerProvider>
      <Tabs
        tabBar={() => null}
        screenOptions={{
          headerShown: false,
        }}
      >
        <Tabs.Screen name="index" />
        <Tabs.Screen name="inventory" />
        <Tabs.Screen name="schedule" />
        <Tabs.Screen name="documents" />
        <Tabs.Screen name="teams" />
      </Tabs>
    </DrawerProvider>
  );
}
