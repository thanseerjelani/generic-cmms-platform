import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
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
import { SearchInput } from '../../../components/ui/SearchInput';
import { THEME } from '../../../constants/theme';
import type { StockRequest, ToolIssue } from '../types/inventory.types';
import {
  asQuantityNumber,
  formatInventoryDate,
  formatQuantity,
  getIssueStatusBadge,
  getRequestStatusBadge,
} from '../utils/inventoryStatus';
import { PinnedPaginationBar } from './PinnedPaginationBar';

export type MyToolsFilter =
  | 'ALL'
  | 'TO_RETURN'
  | 'PENDING'
  | 'RETURNED'
  | 'ISSUES';

const PAGE_SIZE = 10;

interface MyToolsSectionProps {
  requests: StockRequest[];
  issues: ToolIssue[];
  isLoadingRequests: boolean;
  isLoadingIssues: boolean;
  isRefreshing: boolean;
  activeFilter: MyToolsFilter;
  onFilterChange: (filter: MyToolsFilter) => void;
  onRefresh: () => void;
  onReturnPress: (request: StockRequest) => void;
  onReportIssuePress: (request: StockRequest) => void;
}

const FILTER_OPTIONS: Array<{ value: MyToolsFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'TO_RETURN', label: 'To Return' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'RETURNED', label: 'Returned' },
  { value: 'ISSUES', label: 'Issues' },
];

export function MyToolsSection({
  requests,
  issues,
  isLoadingRequests,
  isLoadingIssues,
  isRefreshing,
  activeFilter,
  onFilterChange,
  onRefresh,
  onReturnPress,
  onReportIssuePress,
}: MyToolsSectionProps) {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);

  const summary = useMemo(() => {
    const toReturn = requests
      .filter(
        (r) => r.status === 'APPROVED' && asQuantityNumber(r.remaining_quantity) > 0
      )
      .reduce((sum, r) => sum + asQuantityNumber(r.remaining_quantity), 0);
    const pending = requests.filter((r) => r.status === 'PENDING').length;
    const pickup = requests.reduce(
      (sum, r) => sum + asQuantityNumber(r.pending_return_quantity),
      0
    );
    return {
      toReturn,
      pending,
      pickup,
      issues: issues.length,
    };
  }, [requests, issues]);

  const filteredRequests = useMemo(() => {
    if (activeFilter === 'ISSUES') return [];
    const q = searchText.trim().toLowerCase();
    return requests.filter((req) => {
      if (activeFilter === 'TO_RETURN') {
        if (
          req.status !== 'APPROVED' ||
          asQuantityNumber(req.remaining_quantity) <= 0
        ) {
          return false;
        }
      } else if (activeFilter === 'PENDING') {
        if (req.status !== 'PENDING') return false;
      } else if (activeFilter === 'RETURNED') {
        if (
          asQuantityNumber(req.returned_quantity) <= 0 &&
          req.status !== 'RETURNED'
        ) {
          return false;
        }
      }
      if (!q) return true;
      return (
        req.material_name.toLowerCase().includes(q) ||
        req.material_code.toLowerCase().includes(q) ||
        (req.purpose_of_use?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [requests, searchText, activeFilter]);

  const filteredIssues = useMemo(() => {
    if (activeFilter !== 'ISSUES') return [];
    const q = searchText.trim().toLowerCase();
    return [...issues]
      .filter((issue) => {
        if (!q) return true;
        return (
          issue.material_name.toLowerCase().includes(q) ||
          issue.material_code.toLowerCase().includes(q) ||
          issue.category_label.toLowerCase().includes(q) ||
          (issue.description?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [issues, searchText, activeFilter]);

  useEffect(() => {
    setPage(1);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [searchText, activeFilter]);

  const totalCount =
    activeFilter === 'ISSUES' ? filteredIssues.length : filteredRequests.length;
  const pageRequests =
    activeFilter === 'ISSUES'
      ? []
      : filteredRequests.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const pageIssues =
    activeFilter === 'ISSUES'
      ? filteredIssues.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
      : [];

  const isLoading =
    activeFilter === 'ISSUES' ? isLoadingIssues : isLoadingRequests;

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <View style={styles.root}>
      <View style={styles.pinnedToolbar}>
        <View style={styles.kpiStrip}>
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiValue, { color: THEME.colors.primary }]}>
              {formatQuantity(summary.toReturn)}
            </Text>
            <Text style={styles.kpiLabel}>To Return</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiValue, { color: THEME.colors.warning }]}>
              {summary.pending}
            </Text>
            <Text style={styles.kpiLabel}>Pending</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCell}>
            <Text style={[styles.kpiValue, { color: THEME.colors.success }]}>
              {formatQuantity(summary.pickup)}
            </Text>
            <Text style={styles.kpiLabel}>Pickup</Text>
          </View>
          <View style={styles.kpiDivider} />
          <View style={styles.kpiCell}>
            <Text style={styles.kpiValue}>{summary.issues}</Text>
            <Text style={styles.kpiLabel}>Issues</Text>
          </View>
        </View>

        <SearchInput
          value={searchText}
          onChangeText={setSearchText}
          placeholder={
            activeFilter === 'ISSUES'
              ? 'Search issue or tool name...'
              : 'Search your tools...'
          }
        />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTER_OPTIONS.map((option) => {
            const active = activeFilter === option.value;
            return (
              <TouchableOpacity
                key={option.value}
                onPress={() => onFilterChange(option.value)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    active && styles.filterPillTextActive,
                  ]}
                >
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={onRefresh}
            tintColor={THEME.colors.primary}
          />
        }
      >
        {isLoading && totalCount === 0 ? (
          <View style={styles.emptyBox}>
            <ActivityIndicator size="large" color={THEME.colors.primary} />
            <Text style={styles.emptyText}>Loading your tools...</Text>
          </View>
        ) : totalCount === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Nothing here yet</Text>
            <Text style={styles.emptyText}>
              {activeFilter === 'ISSUES'
                ? 'Tool issues you report will appear here.'
                : 'Tools you request from Get Tools will appear here.'}
            </Text>
          </View>
        ) : activeFilter === 'ISSUES' ? (
          <View style={styles.groupedList}>
            {pageIssues.map((issue, index) => {
              const badge = getIssueStatusBadge(issue.status);
              const categoryLabel =
                issue.category_label || issue.custom_category || issue.category;
              const meta = [
                issue.material_code?.trim() || null,
                categoryLabel,
                `Qty ${formatQuantity(issue.quantity)}`,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <View
                  key={issue.id}
                  style={[styles.row, index > 0 && styles.rowBorder]}
                >
                  <View style={styles.rowTop}>
                    <Text style={styles.rowTitle} numberOfLines={2}>
                      {issue.material_name}
                    </Text>
                    <Badge label={badge.label} tone={badge.tone} />
                  </View>
                  <Text style={styles.rowMeta}>{meta}</Text>
                  {issue.description?.trim() ? (
                    <Text style={styles.rowNote} numberOfLines={2}>
                      {issue.description.trim()}
                    </Text>
                  ) : null}
                  {issue.review_note?.trim() ? (
                    <Text style={styles.rowNote} numberOfLines={2}>
                      Review: {issue.review_note.trim()}
                    </Text>
                  ) : null}
                  <Text style={styles.rowDate}>
                    {formatInventoryDate(issue.created_at)}
                    {issue.attachments.length > 0
                      ? ` · ${issue.attachments.length} photo${issue.attachments.length === 1 ? '' : 's'}`
                      : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={styles.groupedList}>
            {pageRequests.map((req, index) => {
              const remaining = asQuantityNumber(req.remaining_quantity);
              const pendingCollect = asQuantityNumber(req.pending_return_quantity);
              const canAct = req.status === 'APPROVED' && remaining > 0;
              const isReturnedView =
                activeFilter === 'RETURNED' || req.status === 'RETURNED';
              const statusBadge =
                isReturnedView && pendingCollect > 0
                  ? { label: 'Pickup Pending', tone: 'warning' as const }
                  : isReturnedView && asQuantityNumber(req.returned_quantity) > 0
                    ? { label: 'Collected', tone: 'success' as const }
                    : getRequestStatusBadge(req.status);

              const metaParts = [
                req.material_code?.trim() || null,
                canAct
                  ? `${formatQuantity(remaining)} to return`
                  : isReturnedView
                    ? `Returned ${formatQuantity(req.returned_quantity)}`
                    : `Qty ${formatQuantity(req.quantity)}`,
                formatInventoryDate(
                  isReturnedView ? req.returned_at || req.created_at : req.created_at
                ),
              ].filter(Boolean);

              const noteText =
                isReturnedView && req.return_note
                  ? req.return_note
                  : req.review_note;

              return (
                <View
                  key={req.id}
                  style={[styles.row, index > 0 && styles.rowBorder]}
                >
                  <View style={styles.rowTop}>
                    <Text style={styles.rowTitle} numberOfLines={2}>
                      {req.material_name}
                    </Text>
                    <Badge label={statusBadge.label} tone={statusBadge.tone} />
                  </View>

                  <Text style={styles.rowMeta}>{metaParts.join(' · ')}</Text>

                  {isReturnedView && req.collected_at ? (
                    <Text style={styles.rowDate}>
                      Collected {formatInventoryDate(req.collected_at)}
                      {req.collected_by_name ? ` by ${req.collected_by_name}` : ''}
                    </Text>
                  ) : null}

                  {noteText ? (
                    <Text style={styles.rowNote} numberOfLines={2}>
                      Note: {noteText}
                    </Text>
                  ) : null}

                  {canAct ? (
                    <View style={styles.rowActions}>
                      <TouchableOpacity
                        onPress={() => onReturnPress(req)}
                        style={styles.returnBtn}
                      >
                        <Text style={styles.returnBtnText}>Return</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => onReportIssuePress(req)}
                        style={styles.issueBtn}
                      >
                        <Text style={styles.issueBtnText}>Report Issue</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>

      <PinnedPaginationBar
        page={page}
        pageSize={PAGE_SIZE}
        total={totalCount}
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
    backgroundColor: THEME.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  kpiStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    paddingVertical: 7,
  },
  kpiCell: {
    flex: 1,
    alignItems: 'center',
  },
  kpiDivider: {
    width: 1,
    height: 22,
    backgroundColor: THEME.colors.cardBorder,
  },
  kpiValue: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  kpiLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  filterRow: {
    gap: THEME.spacing.xs,
  },
  filterPill: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: 6,
    borderRadius: THEME.borderRadius.full,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
  },
  filterPillActive: {
    borderColor: THEME.colors.primary,
    backgroundColor: THEME.colors.primary,
  },
  filterPillText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '600',
    color: THEME.colors.textSecondary,
  },
  filterPillTextActive: {
    color: THEME.colors.primaryText,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: THEME.spacing.lg,
    paddingBottom: THEME.spacing.xl,
  },
  groupedList: {
    backgroundColor: THEME.colors.card,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.lg,
    overflow: 'hidden',
    ...THEME.shadows.card,
  },
  row: {
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
    gap: 3,
  },
  rowBorder: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorderSubtle,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  rowTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  rowMeta: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
  },
  rowNote: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textMuted,
  },
  rowDate: {
    fontSize: 11,
    color: THEME.colors.textMuted,
  },
  rowActions: {
    flexDirection: 'row',
    gap: THEME.spacing.sm,
    marginTop: THEME.spacing.xs,
  },
  returnBtn: {
    flex: 1,
    height: 36,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    backgroundColor: THEME.colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  returnBtnText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  issueBtn: {
    flex: 1,
    height: 36,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    backgroundColor: THEME.colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issueBtnText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  emptyBox: {
    backgroundColor: THEME.colors.card,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.lg,
    padding: THEME.spacing.xxl,
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  emptyTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  emptyText: {
    fontSize: THEME.fontSize.sm,
    color: THEME.colors.textSecondary,
    textAlign: 'center',
  },
});
