import { type ComponentRef, useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Icon } from '../../../components/ui/Icon';
import { SearchInput } from '../../../components/ui/SearchInput';
import { useAppTheme } from '../../../constants/theme';
import { useWorkOrderSubmissionsQuery } from '../../work-orders/hooks/useWorkOrderQueries';
import { PinnedPaginationBar } from '../../inventory/components/PinnedPaginationBar';

const PAGE_SIZE = 15;

interface SubmissionHistorySectionProps {
  onOpenWorkOrder: (workOrderId: string) => void;
}

function getMonthRange(anchor: Date): { fromIso: string; toIso: string; label: string } {
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  const from = new Date(year, month, 1, 0, 0, 0, 0);
  const to = new Date(year, month + 1, 0, 23, 59, 59, 999);
  const label = anchor.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric',
  });
  return { fromIso: from.toISOString(), toIso: to.toISOString(), label };
}

function formatSubmittedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getStatusTone(status: string) {
  switch (status) {
    case 'VERIFIED':
    case 'CLOSED':
      return 'success' as const;
    case 'COMPLETED':
      return 'primary' as const;
    case 'REJECTED':
      return 'danger' as const;
    default:
      return 'neutral' as const;
  }
}

export function SubmissionHistorySection({
  onOpenWorkOrder,
}: SubmissionHistorySectionProps) {
  const theme = useAppTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);

  const [anchorMonth, setAnchorMonth] = useState<Date>(() => new Date());
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const monthWindow = useMemo(() => getMonthRange(anchorMonth), [anchorMonth]);

  const submissionsQuery = useWorkOrderSubmissionsQuery({
    search: searchText.trim() || undefined,
    submitted_from: monthWindow.fromIso,
    submitted_to: monthWindow.toIso,
    page,
    page_size: PAGE_SIZE,
  });

  const items = submissionsQuery.data?.items ?? [];
  const total = submissionsQuery.data?.total ?? 0;

  const shiftMonth = (delta: number) => {
    const next = new Date(anchorMonth);
    next.setDate(1);
    next.setMonth(next.getMonth() + delta);
    setAnchorMonth(next);
    setPage(1);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await submissionsQuery.refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [submissionsQuery]);

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.pinnedToolbar,
          {
            backgroundColor: theme.colors.card,
            borderBottomColor: theme.colors.cardBorder,
          },
        ]}
      >
        <View style={styles.monthRow}>
          <TouchableOpacity
            onPress={() => shiftMonth(-1)}
            style={[
              styles.arrowBtn,
              {
                backgroundColor: theme.colors.primaryLight,
                borderColor: theme.colors.primaryBorder,
              },
            ]}
            accessibilityLabel="Previous month"
          >
            <Icon name="chevronLeft" size={15} color={theme.colors.primary} />
          </TouchableOpacity>
          <Text style={[styles.monthText, { color: theme.colors.textPrimary }]}>
            {monthWindow.label}
          </Text>
          <TouchableOpacity
            onPress={() => shiftMonth(1)}
            style={[
              styles.arrowBtn,
              {
                backgroundColor: theme.colors.primaryLight,
                borderColor: theme.colors.primaryBorder,
              },
            ]}
            accessibilityLabel="Next month"
          >
            <Icon name="chevronRight" size={15} color={theme.colors.primary} />
          </TouchableOpacity>
        </View>

        <SearchInput
          value={searchText}
          onChangeText={(text) => {
            setSearchText(text);
            setPage(1);
          }}
          placeholder="Search machine, checklist, WO #..."
        />
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void handleRefresh()}
            tintColor={theme.colors.primary}
          />
        }
      >
        {submissionsQuery.isError ? (
          <View
            style={[
              styles.emptyBox,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.dangerBorder,
              },
            ]}
          >
            <Text style={[styles.emptyTitle, { color: theme.colors.dangerText }]}>
              Could not load submissions
            </Text>
            <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
              Check your connection and try again.
            </Text>
            <Button
              title="Try Again"
              variant="outline"
              onPress={() => void submissionsQuery.refetch()}
            />
          </View>
        ) : submissionsQuery.isLoading && items.length === 0 ? (
          <View
            style={[
              styles.emptyBox,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <ActivityIndicator size="large" color={theme.colors.primary} />
            <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
              Loading submission history...
            </Text>
          </View>
        ) : items.length === 0 ? (
          <View
            style={[
              styles.emptyBox,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
              },
            ]}
          >
            <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
              No submissions this month
            </Text>
            <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
              Switch months above or complete a PM checklist to see it here.
            </Text>
          </View>
        ) : (
          <View
            style={[
              styles.groupedList,
              {
                backgroundColor: theme.colors.card,
                borderColor: theme.colors.cardBorder,
                ...theme.shadows.card,
              },
              submissionsQuery.isFetching && styles.listFetching,
            ]}
          >
            {items.map((sub, index) => {
              const metaParts = [
                sub.asset_code || null,
                `${sub.required_answered}/${sub.required_checkpoints} req`,
                sub.evidence_count > 0
                  ? `${sub.evidence_count} photo${sub.evidence_count === 1 ? '' : 's'}`
                  : null,
                formatSubmittedAt(sub.submitted_at),
              ].filter(Boolean);

              return (
                <TouchableOpacity
                  key={sub.work_order_id}
                  activeOpacity={0.7}
                  onPress={() => onOpenWorkOrder(sub.work_order_id)}
                  style={[
                    styles.row,
                    index > 0 && {
                      borderTopWidth: 1,
                      borderTopColor: theme.colors.cardBorderSubtle,
                    },
                  ]}
                >
                  <View style={styles.rowLeft}>
                    <View style={styles.badgeRow}>
                      <Badge label={sub.work_order_number} tone="neutral" mono />
                      <Badge
                        label={sub.status.replace(/_/g, ' ')}
                        tone={getStatusTone(sub.status)}
                      />
                      {sub.is_conforming === false ? (
                        <Badge label="Issue Found" tone="warning" />
                      ) : null}
                    </View>

                    <Text
                      style={[styles.machineTitle, { color: theme.colors.textPrimary }]}
                      numberOfLines={2}
                    >
                      {sub.asset_name || sub.asset_code || 'Machine'}
                    </Text>

                    <Text
                      style={[styles.subTitle, { color: theme.colors.textSecondary }]}
                      numberOfLines={1}
                    >
                      {sub.title}
                    </Text>

                    <Text
                      style={[styles.metaLine, { color: theme.colors.textMuted }]}
                      numberOfLines={1}
                    >
                      {metaParts.join(' · ')}
                    </Text>
                  </View>

                  <Icon
                    name="chevronRight"
                    size={15}
                    color={theme.colors.textMuted}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      <PinnedPaginationBar
        page={page}
        pageSize={PAGE_SIZE}
        total={total}
        isFetching={submissionsQuery.isFetching}
        onPageChange={handlePageChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  pinnedToolbar: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  arrowBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthText: {
    fontSize: 15,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  groupedList: {
    borderWidth: 1,
    borderRadius: 14,
    overflow: 'hidden',
  },
  listFetching: {
    opacity: 0.55,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  rowLeft: {
    flex: 1,
    gap: 3,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  machineTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  subTitle: {
    fontSize: 13,
    fontWeight: '500',
  },
  metaLine: {
    fontSize: 12,
    marginTop: 1,
  },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13,
    textAlign: 'center',
  },
});
