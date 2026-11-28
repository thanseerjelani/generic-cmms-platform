import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { STRINGS } from '../../../src/constants/strings';
import { THEME } from '../../../src/constants/theme';
import { teamsApi } from '../../../src/features/teams/api/teams.api';
import type {
  Team,
  TeamDetail,
} from '../../../src/features/teams/types/team.types';

export default function TeamsTabScreen() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [expandedTeamId, setExpandedTeamId] = useState<string | null>(null);
  const [teamDetails, setTeamDetails] = useState<Record<string, TeamDetail>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fetchTeams = useCallback(async () => {
    try {
      setErrorMessage(null);
      const data = await teamsApi.listTeams();
      setTeams(data);
    } catch {
      setErrorMessage(STRINGS.feedback.errorTeams);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchTeams();
  }, [fetchTeams]);

  const onRefresh = () => {
    setIsRefreshing(true);
    fetchTeams();
  };

  const handleToggleExpand = async (teamId: string) => {
    if (expandedTeamId === teamId) {
      setExpandedTeamId(null);
      return;
    }

    setExpandedTeamId(teamId);

    if (!teamDetails[teamId]) {
      setLoadingDetailId(teamId);
      try {
        const detail = await teamsApi.getTeamDetail(teamId);
        setTeamDetails((prev) => ({ ...prev, [teamId]: detail }));
      } catch {
        // Fall back gracefully
      } finally {
        setLoadingDetailId(null);
      }
    }
  };

  const filteredTeams = teams.filter((t) => {
    const query = searchQuery.toLowerCase().trim();
    if (!query) return true;
    return (
      t.name.toLowerCase().includes(query) ||
      (t.team_lead_name && t.team_lead_name.toLowerCase().includes(query))
    );
  });

  const getRoleLabel = (role: string) => {
    if (role === 'LEAD') return 'Team Lead';
    if (role === 'SUPERVISOR') return 'Supervisor';
    return 'Technician';
  };

  const renderTeamItem = ({ item }: { item: Team }) => {
    const isExpanded = expandedTeamId === item.id;
    const detail = teamDetails[item.id];
    const isLoadingDetail = loadingDetailId === item.id;

    return (
      <View style={styles.card}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => handleToggleExpand(item.id)}
          style={styles.cardHeader}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.nameWithCode}>
              <Text style={styles.teamName}>{item.name}</Text>
              <View style={styles.codePill}>
                <Text style={styles.codeText}>{item.team_code}</Text>
              </View>
            </View>
            <View
              style={[
                styles.statusBadge,
                item.status === 'ACTIVE'
                  ? styles.statusActive
                  : styles.statusInactive,
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  item.status === 'ACTIVE'
                    ? styles.statusDotActive
                    : styles.statusDotInactive,
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  item.status === 'ACTIVE'
                    ? styles.statusTextActive
                    : styles.statusTextInactive,
                ]}
              >
                {item.status === 'ACTIVE' ? 'Active' : 'Inactive'}
              </Text>
            </View>
          </View>

          <View style={styles.metaRow}>
            <View style={styles.metaColumn}>
              <Text style={styles.metaLabel}>TEAM LEAD</Text>
              <Text style={styles.metaValue}>
                {item.team_lead_name || 'Unassigned'}
              </Text>
            </View>
            <View style={styles.metaColumn}>
              <Text style={styles.metaLabel}>MEMBERS</Text>
              <Text style={styles.metaValue}>
                {STRINGS.team.membersCount(item.member_count)}
              </Text>
            </View>
            <View style={styles.chevronWrap}>
              <Icon
                name={isExpanded ? 'chevronLeft' : 'chevronRight'}
                size={18}
                color={THEME.colors.textMuted}
              />
            </View>
          </View>
        </TouchableOpacity>

        {/* Expanded Member List */}
        {isExpanded && (
          <View style={styles.membersContainer}>
            <Text style={styles.membersSectionTitle}>ASSIGNED ROSTER</Text>

            {isLoadingDetail ? (
              <View style={styles.detailLoadingRow}>
                <ActivityIndicator size="small" color={THEME.colors.primary} />
                <Text style={styles.detailLoadingText}>
                  {STRINGS.feedback.loadingGeneral}
                </Text>
              </View>
            ) : detail?.members && detail.members.length > 0 ? (
              detail.members.map((member) => (
                <View key={member.user_id} style={styles.memberRow}>
                  <View style={styles.memberAvatar}>
                    <Text style={styles.avatarInitial}>
                      {member.full_name?.charAt(0) || 'M'}
                    </Text>
                  </View>
                  <View style={styles.memberInfo}>
                    <Text style={styles.memberName}>{member.full_name}</Text>
                    <Text style={styles.memberCode}>{member.user_code}</Text>
                  </View>
                  <View
                    style={[
                      styles.roleTag,
                      member.membership_role === 'LEAD'
                        ? styles.roleLead
                        : styles.roleMember,
                    ]}
                  >
                    <Text
                      style={[
                        styles.roleTagText,
                        member.membership_role === 'LEAD'
                          ? styles.roleLeadText
                          : styles.roleMemberText,
                      ]}
                    >
                      {getRoleLabel(member.membership_role)}
                    </Text>
                  </View>
                </View>
              ))
            ) : (
              <Text style={styles.noMembersText}>
                No members found in this team.
              </Text>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.screenTitle}>{STRINGS.team.title}</Text>
        <Text style={styles.screenSubtitle}>
          Operational maintenance teams & personnel
        </Text>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <TextInput
          style={styles.searchInput}
          placeholder={STRINGS.team.searchPlaceholder}
          placeholderTextColor={THEME.colors.textMuted}
          value={searchQuery}
          onChangeText={setSearchQuery}
          clearButtonMode="while-editing"
        />
      </View>

      {/* Content */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={THEME.colors.primary} />
          <Text style={styles.centerLoadingText}>
            {STRINGS.feedback.loadingTeams}
          </Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Icon name="alert" size={32} color={THEME.colors.danger} />
          <Text style={styles.errorText}>{errorMessage}</Text>
          <Button
            title={STRINGS.feedback.tryAgain}
            variant="primary"
            size="md"
            onPress={fetchTeams}
            style={styles.retryButton}
          />
        </View>
      ) : (
        <FlatList
          data={filteredTeams}
          keyExtractor={(item) => item.id}
          renderItem={renderTeamItem}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              tintColor={THEME.colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>
                {STRINGS.team.emptyDirectory}
              </Text>
            </View>
          }
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  header: {
    paddingHorizontal: THEME.spacing.lg,
    paddingTop: THEME.spacing.md,
    paddingBottom: THEME.spacing.sm,
  },
  screenTitle: {
    fontSize: THEME.fontSize.xl,
    fontWeight: '800',
    color: THEME.colors.textPrimary,
  },
  screenSubtitle: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
    marginTop: 2,
  },

  // Search
  searchContainer: {
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.sm,
  },
  searchInput: {
    minHeight: THEME.dimensions.inputHeight,
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.md,
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textPrimary,
    ...THEME.shadows.card,
  },

  listContent: {
    padding: THEME.spacing.lg,
    paddingBottom: THEME.spacing.xxxl * 2,
  },

  // Card
  card: {
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.lg,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    marginBottom: THEME.spacing.md,
    overflow: 'hidden',
    ...THEME.shadows.card,
  },
  cardHeader: {
    padding: THEME.spacing.lg,
    minHeight: THEME.dimensions.minTouchTarget,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: THEME.spacing.sm,
  },
  nameWithCode: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    flex: 1,
  },
  teamName: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  codePill: {
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderColor: THEME.colors.neutralBadgeBorder,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: THEME.borderRadius.xs,
  },
  codeText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
    fontFamily: 'monospace',
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.full,
  },
  statusActive: {
    backgroundColor: THEME.colors.successBg,
    borderColor: THEME.colors.successBorder,
    borderWidth: 1,
  },
  statusInactive: {
    backgroundColor: THEME.colors.neutralBadgeBg,
    borderColor: THEME.colors.neutralBadgeBorder,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 4,
  },
  statusDotActive: {
    backgroundColor: THEME.colors.success,
  },
  statusDotInactive: {
    backgroundColor: THEME.colors.textMuted,
  },
  statusText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
  },
  statusTextActive: {
    color: THEME.colors.successText,
  },
  statusTextInactive: {
    color: THEME.colors.textMuted,
  },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.colors.cardBorderSubtle,
    borderRadius: THEME.borderRadius.sm,
    padding: THEME.spacing.md,
    marginTop: THEME.spacing.xs,
  },
  metaColumn: {
    flex: 1,
  },
  metaLabel: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
  },
  metaValue: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
    marginTop: 2,
  },
  chevronWrap: {
    paddingLeft: THEME.spacing.sm,
  },

  // Expanded Members
  membersContainer: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
    padding: THEME.spacing.md,
  },
  membersSectionTitle: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textMuted,
    letterSpacing: 0.5,
    marginBottom: THEME.spacing.sm,
  },
  detailLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
    paddingVertical: THEME.spacing.sm,
  },
  detailLoadingText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.card,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    padding: THEME.spacing.sm,
    marginBottom: THEME.spacing.xs,
    minHeight: THEME.dimensions.minTouchTarget,
  },
  memberAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: THEME.spacing.sm,
  },
  avatarInitial: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '800',
    color: THEME.colors.primary,
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  memberCode: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
    fontFamily: 'monospace',
    marginTop: 1,
  },
  roleTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: THEME.borderRadius.xs,
  },
  roleLead: {
    backgroundColor: THEME.colors.warningBg,
    borderColor: THEME.colors.warningBorder,
    borderWidth: 1,
  },
  roleMember: {
    backgroundColor: THEME.colors.primaryLight,
    borderColor: THEME.colors.primaryBorder,
    borderWidth: 1,
  },
  roleTagText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
  },
  roleLeadText: {
    color: THEME.colors.warningText,
  },
  roleMemberText: {
    color: THEME.colors.primary,
  },
  noMembersText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textMuted,
    paddingVertical: THEME.spacing.sm,
  },

  // Feedback states
  centerContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.xl,
  },
  centerLoadingText: {
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textMuted,
    marginTop: THEME.spacing.md,
  },
  errorText: {
    fontSize: THEME.fontSize.base,
    color: THEME.colors.dangerText,
    textAlign: 'center',
    marginTop: THEME.spacing.sm,
    marginBottom: THEME.spacing.md,
  },
  retryButton: {
    minWidth: 140,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: THEME.spacing.xxxl,
  },
  emptyText: {
    fontSize: THEME.fontSize.base,
    color: THEME.colors.textMuted,
    textAlign: 'center',
  },
});
