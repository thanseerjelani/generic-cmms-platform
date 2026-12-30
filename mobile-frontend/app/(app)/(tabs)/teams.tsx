import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DrawerMenuButton } from '../../../src/components/navigation/SideDrawer';
import { Badge } from '../../../src/components/ui/Badge';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { SearchInput } from '../../../src/components/ui/SearchInput';
import { STRINGS } from '../../../src/constants/strings';
import { THEME, useAppTheme } from '../../../src/constants/theme';
import { teamsApi } from '../../../src/features/teams/api/teams.api';
import type {
  Team,
  TeamDetail,
} from '../../../src/features/teams/types/team.types';

export default function TeamsTabScreen() {
  const theme = useAppTheme();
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
      <View
        style={[
          styles.card,
          { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => handleToggleExpand(item.id)}
          style={styles.cardHeader}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.nameWithCode}>
              <Text style={[styles.teamName, { color: theme.colors.textPrimary }]}>
                {item.name}
              </Text>
              <Badge label={item.team_code} tone="neutral" mono />
            </View>
            <View
              style={[
                styles.statusBadge,
                item.status === 'ACTIVE'
                  ? {
                      backgroundColor: theme.colors.successBg,
                      borderColor: theme.colors.successBorder,
                    }
                  : {
                      backgroundColor: theme.colors.neutralBadgeBg,
                      borderColor: theme.colors.neutralBadgeBorder,
                    },
              ]}
            >
              <View
                style={[
                  styles.statusDot,
                  {
                    backgroundColor:
                      item.status === 'ACTIVE' ? theme.colors.success : theme.colors.textMuted,
                  },
                ]}
              />
              <Text
                style={[
                  styles.statusText,
                  {
                    color:
                      item.status === 'ACTIVE' ? theme.colors.successText : theme.colors.textMuted,
                  },
                ]}
              >
                {item.status === 'ACTIVE' ? 'Active' : 'Inactive'}
              </Text>
            </View>
          </View>

          <View style={[styles.metaRow, { backgroundColor: theme.colors.cardBorderSubtle }]}>
            <View style={styles.metaColumn}>
              <Text style={[styles.metaLabel, { color: theme.colors.textMuted }]}>TEAM LEAD</Text>
              <Text style={[styles.metaValue, { color: theme.colors.textPrimary }]}>
                {item.team_lead_name || 'Unassigned'}
              </Text>
            </View>
            <View style={styles.metaColumn}>
              <Text style={[styles.metaLabel, { color: theme.colors.textMuted }]}>MEMBERS</Text>
              <Text style={[styles.metaValue, { color: theme.colors.textPrimary }]}>
                {STRINGS.team.membersCount(item.member_count)}
              </Text>
            </View>
            <View style={styles.chevronWrap}>
              <Icon
                name={isExpanded ? 'chevronLeft' : 'chevronRight'}
                size={18}
                color={theme.colors.textMuted}
              />
            </View>
          </View>
        </TouchableOpacity>

        {/* Expanded Member List */}
        {isExpanded && (
          <View
            style={[
              styles.membersContainer,
              {
                borderTopColor: theme.colors.cardBorder,
                backgroundColor: theme.colors.background,
              },
            ]}
          >
            <Text style={[styles.membersSectionTitle, { color: theme.colors.textMuted }]}>
              ASSIGNED ROSTER
            </Text>

            {isLoadingDetail ? (
              <View style={styles.detailLoadingRow}>
                <ActivityIndicator size="small" color={theme.colors.primary} />
                <Text style={[styles.detailLoadingText, { color: theme.colors.textMuted }]}>
                  {STRINGS.feedback.loadingGeneral}
                </Text>
              </View>
            ) : detail?.members && detail.members.length > 0 ? (
              detail.members.map((member) => (
                <View
                  key={member.user_id}
                  style={[
                    styles.memberRow,
                    { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder },
                  ]}
                >
                  <View
                    style={[
                      styles.memberAvatar,
                      {
                        backgroundColor: theme.colors.primaryLight,
                        borderColor: theme.colors.primaryBorder,
                      },
                    ]}
                  >
                    <Text style={[styles.avatarInitial, { color: theme.colors.primary }]}>
                      {member.full_name?.charAt(0) || 'M'}
                    </Text>
                  </View>
                  <View style={styles.memberInfo}>
                    <Text style={[styles.memberName, { color: theme.colors.textPrimary }]}>
                      {member.full_name}
                    </Text>
                    <Text style={[styles.memberCode, { color: theme.colors.textMuted }]}>
                      {member.user_code}
                    </Text>
                  </View>
                  <Badge
                    label={getRoleLabel(member.membership_role)}
                    tone={member.membership_role === 'LEAD' ? 'warning' : 'primary'}
                  />
                </View>
              ))
            ) : (
              <Text style={[styles.noMembersText, { color: theme.colors.textMuted }]}>
                No members found in this team.
              </Text>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <DrawerMenuButton />
          <View style={styles.headerTextCol}>
            <Text style={[styles.screenTitle, { color: theme.colors.textPrimary }]}>
              {STRINGS.team.title}
            </Text>
            <Text style={[styles.screenSubtitle, { color: theme.colors.textMuted }]}>
              Operational maintenance teams & personnel
            </Text>
          </View>
        </View>
      </View>

      {/* Search Bar */}
      <View style={styles.searchContainer}>
        <SearchInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder={STRINGS.team.searchPlaceholder}
          containerStyle={[
            styles.searchCardInput,
            { backgroundColor: theme.colors.card, borderColor: theme.colors.cardBorder },
          ]}
        />
      </View>

      {/* Content */}
      {isLoading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[styles.centerLoadingText, { color: theme.colors.textMuted }]}>
            {STRINGS.feedback.loadingTeams}
          </Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.centerContainer}>
          <Icon name="alert" size={32} color={theme.colors.danger} />
          <Text style={[styles.errorText, { color: theme.colors.dangerText }]}>
            {errorMessage}
          </Text>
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
              tintColor={theme.colors.primary}
            />
          }
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={[styles.emptyText, { color: theme.colors.textMuted }]}>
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  headerTextCol: {
    flex: 1,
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
  searchCardInput: {
    backgroundColor: THEME.colors.card,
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
