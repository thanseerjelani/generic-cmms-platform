import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Alert,
  Animated,
  Dimensions,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePathname, useRouter } from 'expo-router';

import { MaintOpsLogo } from '../branding/MaintOpsLogo';
import { STRINGS } from '../../constants/strings';
import { useAppTheme } from '../../constants/theme';
import { queryClient } from '../../lib/query/queryClient';
import { useAuthStore } from '../../store/auth.store';
import { Icon, type IconName } from '../ui/Icon';

interface DrawerContextValue {
  openDrawer: () => void;
  closeDrawer: () => void;
}

const DrawerContext = createContext<DrawerContextValue>({
  openDrawer: () => {},
  closeDrawer: () => {},
});

export function useDrawer() {
  return useContext(DrawerContext);
}

const DRAWER_WIDTH = Math.min(288, Math.round(Dimensions.get('window').width * 0.78));

interface NavEntry {
  key: string;
  label: string;
  icon: IconName;
  route: string;
  matchPaths: string[];
  visible: boolean;
}

export function DrawerMenuButton() {
  const theme = useAppTheme();
  const { openDrawer } = useDrawer();

  return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={openDrawer}
      style={[
        styles.menuBtn,
        {
          backgroundColor: theme.colors.background,
          borderColor: theme.colors.cardBorder,
        },
      ]}
      accessibilityRole="button"
      accessibilityLabel="Open navigation menu"
    >
      <Icon name="menu" size={20} color={theme.colors.textPrimary} />
    </TouchableOpacity>
  );
}

export function DrawerProvider({ children }: { children: ReactNode }) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  const user = useAuthStore((s) => s.user);
  const roles = useAuthStore((s) => s.roles);
  const permissions = useAuthStore((s) => s.permissions);
  const clearSession = useAuthStore((s) => s.clearSession);

  const [mounted, setMounted] = useState(false);
  const slideAnim = useRef(new Animated.Value(-DRAWER_WIDTH)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const openDrawer = useCallback(() => {
    setMounted(true);
  }, []);

  const closeDrawer = useCallback(() => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: -DRAWER_WIDTH,
        duration: 190,
        useNativeDriver: true,
      }),
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [slideAnim, fadeAnim]);

  useEffect(() => {
    if (!mounted) return;
    slideAnim.setValue(-DRAWER_WIDTH);
    fadeAnim.setValue(0);
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 220,
        useNativeDriver: true,
      }),
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 200,
        useNativeDriver: true,
      }),
    ]).start();
  }, [mounted, slideAnim, fadeAnim]);

  const canViewTools = permissions.includes('inventory.materials.view');
  const canViewSchedule =
    permissions.includes('pm.assignments.view') ||
    permissions.includes('pm.occurrences.view');
  const canViewDocuments = permissions.includes('documents.read');

  const navItems = useMemo<NavEntry[]>(
    () => [
      {
        key: 'tasks',
        label: 'Tasks',
        icon: 'clipboard',
        route: '/(app)/(tabs)',
        matchPaths: ['/', '/index'],
        visible: true,
      },
      {
        key: 'inventory',
        label: 'Tools & Parts',
        icon: 'box',
        route: '/(app)/(tabs)/inventory',
        matchPaths: ['/inventory'],
        visible: canViewTools,
      },
      {
        key: 'schedule',
        label: 'PM Schedule',
        icon: 'calendar',
        route: '/(app)/(tabs)/schedule',
        matchPaths: ['/schedule'],
        visible: canViewSchedule,
      },
      {
        key: 'documents',
        label: 'Documents',
        icon: 'file',
        route: '/(app)/(tabs)/documents',
        matchPaths: ['/documents'],
        visible: canViewDocuments,
      },
      {
        key: 'teams',
        label: 'Team & Members',
        icon: 'users',
        route: '/(app)/(tabs)/teams',
        matchPaths: ['/teams'],
        visible: true,
      },
    ],
    [canViewTools, canViewSchedule, canViewDocuments]
  );

  const displayName =
    user?.full_name ||
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    'Technician';

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((w: string) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'T';

  const roleLabel = roles[0]?.name || 'Technician';

  const handleNavigate = (route: string) => {
    closeDrawer();
    router.navigate(route as never);
  };

  const handleSignOut = () => {
    closeDrawer();
    Alert.alert(STRINGS.actions.signOutTitle, STRINGS.actions.signOutMessage, [
      { text: STRINGS.actions.cancel, style: 'cancel' },
      {
        text: STRINGS.actions.confirm,
        style: 'destructive',
        onPress: async () => {
          queryClient.clear();
          await clearSession();
          router.replace('/(auth)/login');
        },
      },
    ]);
  };

  const contextValue = useMemo(
    () => ({ openDrawer, closeDrawer }),
    [openDrawer, closeDrawer]
  );

  return (
    <DrawerContext.Provider value={contextValue}>
      {children}

      <Modal
        visible={mounted}
        transparent
        animationType="none"
        statusBarTranslucent
        onRequestClose={closeDrawer}
      >
        <View style={styles.overlayRoot}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              styles.backdrop,
              { opacity: fadeAnim },
            ]}
          >
            <Pressable style={StyleSheet.absoluteFill} onPress={closeDrawer} />
          </Animated.View>

          <Animated.View
            style={[
              styles.drawerPanel,
              {
                width: DRAWER_WIDTH,
                paddingTop: Math.max(insets.top, 16),
                paddingBottom: Math.max(insets.bottom, 16),
                backgroundColor: theme.colors.card,
                borderRightColor: theme.colors.cardBorder,
                transform: [{ translateX: slideAnim }],
              },
            ]}
          >
            <View
              style={[
                styles.drawerHeader,
                { borderBottomColor: theme.colors.cardBorder },
              ]}
            >
              <MaintOpsLogo size="sm" showDescriptor={false} />

              <View style={styles.profileRow}>
                <View
                  style={[
                    styles.avatar,
                    {
                      backgroundColor: theme.colors.primaryLight,
                      borderColor: theme.colors.primaryBorder,
                    },
                  ]}
                >
                  <Text style={[styles.avatarText, { color: theme.colors.primary }]}>
                    {initials}
                  </Text>
                </View>
                <View style={styles.profileInfo}>
                  <Text
                    style={[styles.profileName, { color: theme.colors.textPrimary }]}
                    numberOfLines={1}
                  >
                    {displayName}
                  </Text>
                  <Text
                    style={[styles.profileRole, { color: theme.colors.textMuted }]}
                    numberOfLines={1}
                  >
                    {roleLabel}
                  </Text>
                </View>
              </View>
            </View>

            <ScrollView
              style={styles.navScroll}
              contentContainerStyle={styles.navContent}
            >
              {navItems
                .filter((item) => item.visible)
                .map((item) => {
                  const isActive = item.matchPaths.includes(pathname);
                  return (
                    <TouchableOpacity
                      key={item.key}
                      activeOpacity={0.7}
                      onPress={() => handleNavigate(item.route)}
                      style={[
                        styles.navItem,
                        isActive && {
                          backgroundColor: theme.colors.primaryLight,
                          borderColor: theme.colors.primaryBorder,
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Icon
                        name={item.icon}
                        size={20}
                        color={
                          isActive
                            ? theme.colors.primary
                            : theme.colors.textSecondary
                        }
                      />
                      <Text
                        style={[
                          styles.navLabel,
                          {
                            color: isActive
                              ? theme.colors.primary
                              : theme.colors.textPrimary,
                            fontWeight: isActive ? '700' : '600',
                          },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>

            <View
              style={[
                styles.footer,
                { borderTopColor: theme.colors.cardBorder },
              ]}
            >
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleSignOut}
                style={[
                  styles.signOutBtn,
                  {
                    backgroundColor: theme.colors.dangerBg,
                    borderColor: theme.colors.dangerBorder,
                  },
                ]}
              >
                <Text
                  style={[styles.signOutText, { color: theme.colors.dangerText }]}
                >
                  {STRINGS.actions.signOut}
                </Text>
              </TouchableOpacity>
            </View>
          </Animated.View>
        </View>
      </Modal>
    </DrawerContext.Provider>
  );
}

const styles = StyleSheet.create({
  menuBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  overlayRoot: {
    flex: 1,
    flexDirection: 'row',
  },
  backdrop: {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  drawerPanel: {
    height: '100%',
    borderRightWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 4, height: 0 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 12,
  },
  drawerHeader: {
    paddingHorizontal: 18,
    paddingBottom: 16,
    borderBottomWidth: 1,
    gap: 14,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 14,
    fontWeight: '800',
  },
  profileInfo: {
    flex: 1,
    gap: 1,
  },
  profileName: {
    fontSize: 15,
    fontWeight: '700',
  },
  profileRole: {
    fontSize: 12,
    fontWeight: '500',
  },
  navScroll: {
    flex: 1,
  },
  navContent: {
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  navLabel: {
    fontSize: 15,
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  signOutBtn: {
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
