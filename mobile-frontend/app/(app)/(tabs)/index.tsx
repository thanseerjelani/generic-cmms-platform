import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';

import { MaintOpsLogo } from '../../../src/components/branding/MaintOpsLogo';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { STRINGS } from '../../../src/constants/strings';
import { THEME } from '../../../src/constants/theme';
import { teamsApi } from '../../../src/features/teams/api/teams.api';
import type { Team } from '../../../src/features/teams/types/team.types';
import { useAuthStore } from '../../../src/store/auth.store';

export default function TechnicianOverviewScreen() {
  const router = useRouter();
  const { user, roles, clearSession } = useAuthStore();
  const [assignedTeam, setAssignedTeam] = useState<Team | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadData = async () => {
    if (!user?.id) {
      setIsLoading(false);
      return;
    }

    try {
      const myTeams = await teamsApi.listTeams({ user_id: user.id });
      if (myTeams && myTeams.length > 0) {
        setAssignedTeam(myTeams[0]);
      } else {
        const allTeams = await teamsApi.listTeams();
        if (allTeams && allTeams.length > 0) {
          setAssignedTeam(allTeams[0]);
        } else {
          setAssignedTeam(null);
        }
      }
    } catch {
      setAssignedTeam(null);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [user?.id]);

  const onRefresh = () => {
    setIsRefreshing(true);
    loadData();
  };

  const handleReportProblem = () => {
    Alert.alert(
      STRINGS.reportProblem.noticeTitle,
      STRINGS.reportProblem.noticeMessage,
      [{ text: STRINGS.actions.close, style: 'default' }]
    );
  };

  const handleViewWorkOrders = () => {
    Alert.alert(
      STRINGS.workOrders.cardTitle,
      STRINGS.workOrders.comingSoonNotice,
      [{ text: STRINGS.actions.close, style: 'default' }]
    );
  };

  const handleScanMachine = () => {
    Alert.alert(
      STRINGS.quickTools.scanMachine,
      STRINGS.quickTools.scanNotice,
      [{ text: STRINGS.actions.close, style: 'default' }]
    );
  };

  const handleSignOut = () => {
    Alert.alert(
      STRINGS.actions.signOutTitle,
      STRINGS.actions.signOutMessage,
      [
        { text: STRINGS.actions.cancel, style: 'cancel' },
        {
          text: STRINGS.actions.confirm,
          style: 'destructive',
          onPress: async () => {
            await clearSession();
            router.replace('/(auth)/login');
          },
        },
      ]
    );
  };

  const displayName =
    (user as any)?.full_name ||
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') ||
    user?.email?.split('@')[0] ||
    'Technician';

  const primaryRole = roles[0]?.name || 'Technician';

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .map((w: string) => w[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'TE';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={THEME.colors.primary}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {/* Top Header: Logo + Plant Status */}
        <View style={styles.topHeader}>
          <MaintOpsLogo size="sm" showDescriptor={false} />
          <View style={styles.plantStatusBadge}>
            <View style={styles.statusDot} />
            <Text style={styles.plantStatusText}>PLANT ONLINE</Text>
          </View>
        </View>

        {/* Technician Profile Card */}
        <View style={styles.profileCard}>
          <View style={styles.profileRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials}</Text>
            </View>
            <View style={styles.identityCol}>
              <Text style={styles.technicianName}>{displayName}</Text>
              <Text style={styles.emailText}>{user?.email || 'technician@maintops.io'}</Text>
              <View style={styles.pillGroup}>
                <View style={styles.userCodeBadge}>
                  <Text style={styles.userCodeText}>{user?.user_code || 'USR-000003'}</Text>
                </View>
                <View style={styles.roleBadge}>
                  <Text style={styles.roleBadgeText}>{primaryRole.toUpperCase()}</Text>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* Primary Action Button: Report a Problem */}
        <View style={styles.primaryActionContainer}>
          <Button
            title={STRINGS.reportProblem.buttonText}
            variant="primary"
            size="lg"
            leftIcon={<Icon name="alert" size={22} color={THEME.colors.primaryText} />}
            onPress={handleReportProblem}
            style={styles.primaryActionButton}
          />
        </View>

        {/* Section: Assigned Work Orders */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <View style={styles.iconBox}>
              <Icon name="clipboard" size={22} color={THEME.colors.primary} />
            </View>
            <View style={styles.cardTitleWrap}>
              <Text style={styles.cardMainTitle}>
                {STRINGS.workOrders.cardTitle}
              </Text>
              <Text style={styles.cardSubtitle}>
                Personal execution queue for maintenance tasks
              </Text>
            </View>
          </View>

          <View style={styles.workOrdersStatusRow}>
            <View style={styles.statusPill}>
              <Text style={styles.statusPillText}>
                {STRINGS.workOrders.comingSoon}
              </Text>
            </View>
            <Text style={styles.statusDescription}>
              No active jobs assigned right now
            </Text>
          </View>

          <Button
            title={STRINGS.workOrders.viewButton}
            variant="secondary"
            size="md"
            onPress={handleViewWorkOrders}
            style={styles.cardButton}
          />
        </View>

        {/* Section: Assigned Maintenance Team */}
        <View style={styles.card}>
          <View style={styles.teamHeaderRow}>
            <Text style={styles.sectionLabel}>ASSIGNED MAINTENANCE TEAM</Text>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => router.push('/(app)/(tabs)/teams' as any)}
            >
              <Text style={styles.directoryLink}>Directory →</Text>
            </TouchableOpacity>
          </View>

          {isLoading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="small" color={THEME.colors.primary} />
              <Text style={styles.loadingText}>
                {STRINGS.feedback.loadingTeams}
              </Text>
            </View>
          ) : assignedTeam ? (
            <View>
              <View style={styles.teamNameRow}>
                <Text style={styles.teamName}>{assignedTeam.name}</Text>
                <View style={styles.teamCodePill}>
                  <Text style={styles.teamCodeText}>
                    {assignedTeam.team_code || 'TEAM-01'}
                  </Text>
                </View>
              </View>

              <View style={styles.teamMetaGrid}>
                <View style={styles.teamMetaCol}>
                  <Text style={styles.metaLabel}>TEAM LEAD</Text>
                  <Text style={styles.metaValue}>
                    {assignedTeam.team_lead_name || 'Kumar'}
                  </Text>
                </View>
                <View style={styles.teamMetaCol}>
                  <Text style={styles.metaLabel}>TOTAL ROSTER</Text>
                  <Text style={styles.metaValue}>
                    {STRINGS.team.membersCount(assignedTeam.member_count)}
                  </Text>
                </View>
              </View>

              <Button
                title="View All Teams & Rosters"
                variant="secondary"
                size="md"
                onPress={() => router.push('/(app)/(tabs)/teams' as any)}
                style={styles.cardButton}
              />
            </View>
          ) : (
            <View>
              <Text style={styles.noTeamText}>
                {STRINGS.team.noTeamAssigned}
              </Text>
              <Button
                title={STRINGS.team.viewDirectoryButton}
                variant="secondary"
                size="md"
                onPress={() => router.push('/(app)/(tabs)/teams' as any)}
                style={styles.cardButton}
              />
            </View>
          )}
        </View>

        {/* Quick Tools & Sign Out */}
        <View style={styles.toolsRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleScanMachine}
            style={styles.toolCard}
          >
            <View style={styles.toolIconBox}>
              <Icon name="qr" size={22} color={THEME.colors.primary} />
            </View>
            <View style={styles.toolTextCol}>
              <Text style={styles.toolTitle}>Scan Machine</Text>
              <Text style={styles.toolSubtitle}>Scan QR code</Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.8}
            onPress={handleSignOut}
            style={styles.signOutCard}
          >
            <Text style={styles.signOutText}>Sign Out</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  scrollContent: {
    padding: THEME.spacing.lg,
    paddingBottom: THEME.spacing.xxxl * 2,
  },

  // Top Header
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.lg,
  },
  plantStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.successBg,
    borderColor: THEME.colors.successBorder,
    borderWidth: 1,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 5,
    borderRadius: THEME.borderRadius.full,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: THEME.colors.success,
    marginRight: 6,
  },
  plantStatusText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.successText,
    letterSpacing: 0.5,
  },

  // Profile Card
  profileCard: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.lg,
    marginBottom: THEME.spacing.lg,
    ...THEME.shadows.card,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1.5,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: THEME.spacing.md,
  },
  avatarText: {
    fontSize: THEME.fontSize.md,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  identityCol: {
    flex: 1,
  },
  technicianName: {
    fontSize: THEME.fontSize.md,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  emailText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },
  pillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.sm,
  },
  userCodeBadge: {
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderColor: THEME.colors.neutralBadgeBorder,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.sm,
  },
  userCodeText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
    fontFamily: 'monospace',
  },
  roleBadge: {
    backgroundColor: THEME.colors.primaryLight,
    borderColor: THEME.colors.primaryBorder,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: THEME.borderRadius.sm,
  },
  roleBadgeText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '800',
    color: THEME.colors.primary,
    letterSpacing: 0.5,
  },

  // Primary Action Button
  primaryActionContainer: {
    marginBottom: THEME.spacing.lg,
  },
  primaryActionButton: {
    height: THEME.dimensions.buttonHeight,
  },

  // Card Structure
  card: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.lg,
    marginBottom: THEME.spacing.lg,
    ...THEME.shadows.card,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: THEME.spacing.md,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: THEME.spacing.md,
  },
  cardTitleWrap: {
    flex: 1,
  },
  cardMainTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  cardSubtitle: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
    marginTop: 2,
    flexShrink: 1,
  },
  workOrdersStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.cardBorderSubtle,
    borderRadius: THEME.borderRadius.sm,
    padding: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  statusPill: {
    backgroundColor: THEME.colors.card,
    borderColor: THEME.colors.cardBorder,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.sm,
    marginRight: THEME.spacing.sm,
  },
  statusPillText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  statusDescription: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
    flex: 1,
  },
  cardButton: {
    marginTop: THEME.spacing.xs,
  },

  // Team Section
  teamHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.sm,
  },
  sectionLabel: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
  },
  directoryLink: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  teamNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: THEME.spacing.md,
  },
  teamName: {
    fontSize: THEME.fontSize.lg,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
  },
  teamCodePill: {
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderColor: THEME.colors.neutralBadgeBorder,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.sm,
  },
  teamCodeText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
    fontFamily: 'monospace',
  },
  teamMetaGrid: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.cardBorderSubtle,
    borderRadius: THEME.borderRadius.sm,
    padding: THEME.spacing.md,
    marginBottom: THEME.spacing.md,
  },
  teamMetaCol: {
    flex: 1,
  },
  metaLabel: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  metaValue: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  noTeamText: {
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textMuted,
    marginBottom: THEME.spacing.md,
  },
  loadingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.md,
  },
  loadingText: {
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textMuted,
  },

  // Tools Row
  toolsRow: {
    flexDirection: 'row',
    gap: THEME.spacing.md,
    marginBottom: THEME.spacing.xl,
  },
  toolCard: {
    flex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.md,
    minHeight: THEME.dimensions.minTouchTarget,
    ...THEME.shadows.card,
  },
  toolIconBox: {
    width: 36,
    height: 36,
    borderRadius: THEME.borderRadius.sm,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: THEME.spacing.sm,
  },
  toolTextCol: {
    flex: 1,
  },
  toolTitle: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  toolSubtitle: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
  },
  signOutCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.dangerBorder,
    minHeight: THEME.dimensions.minTouchTarget,
    paddingHorizontal: THEME.spacing.md,
  },
  signOutText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.danger,
  },
});
