import React from 'react';
import { StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { STRINGS } from '../../../constants/strings';
import { THEME, useAppTheme } from '../../../constants/theme';
import type { UserProfile, UserRole } from '../../../store/auth.store';
import { useThemeStore } from '../../../store/theme.store';

interface TechnicianProfileModalProps {
  visible: boolean;
  user: UserProfile | null;
  roles: UserRole[];
  initials: string;
  displayName: string;
  onClose: () => void;
  onSignOut: () => void;
}

export const TechnicianProfileModal: React.FC<TechnicianProfileModalProps> = ({
  visible,
  user,
  roles,
  initials,
  displayName,
  onClose,
  onSignOut,
}) => {
  const theme = useAppTheme();
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const primaryRole = roles[0]?.name || 'Technician';
  const statusLabel = user?.status === 'ACTIVE' ? 'Active' : user?.status || 'Active';

  return (
    <DialogModal visible={visible} onClose={onClose} cardStyle={styles.card}>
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
          <Text style={[styles.avatarText, { color: theme.colors.primary }]}>{initials}</Text>
        </View>
        <View style={styles.identityCol}>
          <Text style={[styles.name, { color: theme.colors.textPrimary }]}>{displayName}</Text>
          <Text style={[styles.email, { color: theme.colors.textMuted }]}>
            {user?.email || 'technician@maintops.io'}
          </Text>
          <View style={styles.badgesRow}>
            <Badge label={primaryRole.toUpperCase()} tone="primary" style={styles.badgeRadius} />
            <Badge label={statusLabel} tone="success" style={styles.badgeRadius} />
          </View>
        </View>
      </View>

      <View
        style={[
          styles.detailsBox,
          {
            backgroundColor: theme.colors.background,
            borderColor: theme.colors.cardBorder,
          },
        ]}
      >
        <View style={styles.detailRow}>
          <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>User ID</Text>
          <Text style={[styles.detailValueMono, { color: theme.colors.textPrimary }]}>
            {user?.user_code || '-'}
          </Text>
        </View>

        {user?.employee_id ? (
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>Employee ID</Text>
            <Text style={[styles.detailValueMono, { color: theme.colors.textPrimary }]}>
              {user.employee_id}
            </Text>
          </View>
        ) : null}

        {user?.mobile_number ? (
          <View style={styles.detailRow}>
            <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>Mobile</Text>
            <Text style={[styles.detailValueMono, { color: theme.colors.textPrimary }]}>
              {user.mobile_number}
            </Text>
          </View>
        ) : null}

        <View style={styles.detailRow}>
          <Text style={[styles.detailLabel, { color: theme.colors.textMuted }]}>Email</Text>
          <Text style={[styles.detailValue, { color: theme.colors.textPrimary }]} numberOfLines={1}>
            {user?.email || '-'}
          </Text>
        </View>
      </View>

      <TouchableOpacity
        activeOpacity={0.8}
        onPress={toggleTheme}
        accessibilityRole="switch"
        accessibilityState={{ checked: theme.isDark }}
        accessibilityLabel="Toggle dark mode"
        style={[
          styles.themeRow,
          {
            backgroundColor: theme.colors.background,
            borderColor: theme.colors.cardBorder,
          },
        ]}
      >
        <View style={styles.themeTextCol}>
          <Text style={[styles.themeTitle, { color: theme.colors.textPrimary }]}>Dark Mode</Text>
          <Text style={[styles.themeSubtitle, { color: theme.colors.textMuted }]}>
            {theme.isDark ? 'Low-light plant floor theme' : 'Daylight high-contrast theme'}
          </Text>
        </View>
        <Switch
          value={theme.isDark}
          onValueChange={toggleTheme}
          trackColor={{
            false: theme.colors.textMuted,
            true: theme.colors.primary,
          }}
          thumbColor="#FFFFFF"
        />
      </TouchableOpacity>

      <View style={styles.actions}>
        <Button
          title={STRINGS.actions.signOut}
          variant="destructive"
          size="md"
          onPress={() => {
            onClose();
            onSignOut();
          }}
        />
        <Button title={STRINGS.actions.close} variant="secondary" size="md" onPress={onClose} />
      </View>
    </DialogModal>
  );
};

const styles = StyleSheet.create({
  card: {
    gap: THEME.spacing.lg,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: THEME.spacing.md,
  },
  avatarText: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  identityCol: {
    flex: 1,
  },
  name: {
    fontSize: THEME.fontSize.md,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  email: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: THEME.spacing.xs,
    marginTop: THEME.spacing.sm,
  },
  badgeRadius: {
    borderRadius: THEME.borderRadius.sm,
  },
  detailsBox: {
    backgroundColor: THEME.colors.background,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.md,
    gap: THEME.spacing.sm,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
  },
  detailLabel: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.textMuted,
  },
  detailValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  detailValueMono: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    fontFamily: 'monospace',
  },
  themeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: THEME.spacing.md,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.sm,
  },
  themeTextCol: {
    flex: 1,
  },
  themeTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
  },
  themeSubtitle: {
    fontSize: 11,
    marginTop: 2,
  },
  actions: {
    gap: THEME.spacing.sm,
  },
});
