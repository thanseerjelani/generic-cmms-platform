import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { DialogModal } from '../../../components/ui/DialogModal';
import { STRINGS } from '../../../constants/strings';
import { THEME } from '../../../constants/theme';
import type { UserProfile, UserRole } from '../../../store/auth.store';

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
  const primaryRole = roles[0]?.name || 'Technician';
  const statusLabel = user?.status === 'ACTIVE' ? 'Active' : user?.status || 'Active';

  return (
    <DialogModal visible={visible} onClose={onClose} cardStyle={styles.card}>
      <View style={styles.profileRow}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initials}</Text>
        </View>
        <View style={styles.identityCol}>
          <Text style={styles.name}>{displayName}</Text>
          <Text style={styles.email}>{user?.email || 'technician@maintops.io'}</Text>
          <View style={styles.badgesRow}>
            <Badge label={primaryRole.toUpperCase()} tone="primary" style={styles.badgeRadius} />
            <Badge label={statusLabel} tone="success" style={styles.badgeRadius} />
          </View>
        </View>
      </View>

      <View style={styles.detailsBox}>
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>User ID</Text>
          <Text style={styles.detailValueMono}>{user?.user_code || '-'}</Text>
        </View>

        {user?.employee_id ? (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Employee ID</Text>
            <Text style={styles.detailValueMono}>{user.employee_id}</Text>
          </View>
        ) : null}

        {user?.mobile_number ? (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Mobile</Text>
            <Text style={styles.detailValueMono}>{user.mobile_number}</Text>
          </View>
        ) : null}

        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Email</Text>
          <Text style={styles.detailValue} numberOfLines={1}>
            {user?.email || '-'}
          </Text>
        </View>
      </View>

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
  actions: {
    gap: THEME.spacing.sm,
  },
});
