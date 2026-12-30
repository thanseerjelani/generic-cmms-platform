import { type ComponentRef, useCallback, useMemo, useRef, useState } from 'react';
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

import { DrawerMenuButton } from '../../../src/components/navigation/SideDrawer';
import { Badge } from '../../../src/components/ui/Badge';
import { Button } from '../../../src/components/ui/Button';
import { Icon } from '../../../src/components/ui/Icon';
import { SearchInput } from '../../../src/components/ui/SearchInput';
import { THEME } from '../../../src/constants/theme';
import { CategoryBrowseGrid } from '../../../src/features/inventory/components/CategoryBrowseGrid';
import {
  ReportIssueModal,
  ReturnToolModal,
  StockRequestModal,
} from '../../../src/features/inventory/components/InventoryRequestModals';
import {
  type MyToolsFilter,
  MyToolsSection,
} from '../../../src/features/inventory/components/MyToolsSection';
import { PinnedPaginationBar } from '../../../src/features/inventory/components/PinnedPaginationBar';
import {
  useInventoryMutations,
  useMaterialCategoriesQuery,
  useMaterialsQuery,
  useStockRequestsQuery,
  useToolIssuesQuery,
} from '../../../src/features/inventory/hooks/useInventoryQueries';
import type {
  MaterialListItem,
  PhotoAttachmentInput,
  StockRequest,
} from '../../../src/features/inventory/types/inventory.types';
import {
  asQuantityNumber,
  extractInventoryError,
  formatQuantity,
  getStockStatusBadge,
} from '../../../src/features/inventory/utils/inventoryStatus';
import { useAuthStore } from '../../../src/store/auth.store';

type MainTabId = 'browse' | 'my-tools';

const PAGE_SIZE = 10;

export default function TechnicianInventoryScreen() {
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const permissions = useAuthStore((s) => s.permissions);
  const canViewMaterials = permissions.includes('inventory.materials.view');
  const canRequest = permissions.includes('inventory.requests.create');

  const [activeTab, setActiveTab] = useState<MainTabId>('browse');
  const [myToolsFilter, setMyToolsFilter] = useState<MyToolsFilter>('ALL');
  const [searchText, setSearchText] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [showAllItems, setShowAllItems] = useState(false);
  const [page, setPage] = useState(1);

  const [requestTarget, setRequestTarget] = useState<MaterialListItem | null>(null);
  const [returnTarget, setReturnTarget] = useState<StockRequest | null>(null);
  const [issueTarget, setIssueTarget] = useState<StockRequest | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const isBrowsingItems =
    showAllItems || Boolean(selectedCategoryId) || searchText.trim().length > 0;

  const categoriesQuery = useMaterialCategoriesQuery(
    { page_size: 200, is_active: true },
    canViewMaterials
  );

  const catalogCountQuery = useMaterialsQuery(
    { page: 1, page_size: 1, is_active: true },
    canViewMaterials && activeTab === 'browse' && !isBrowsingItems
  );

  const materialsQuery = useMaterialsQuery(
    {
      page,
      page_size: PAGE_SIZE,
      is_active: true,
      search: searchText.trim() || undefined,
      category_id: selectedCategoryId || undefined,
    },
    canViewMaterials && activeTab === 'browse' && isBrowsingItems
  );

  const pendingRequestsQuery = useStockRequestsQuery(
    { status: 'PENDING', page_size: 200 },
    canRequest
  );

  const allRequestsQuery = useStockRequestsQuery(
    { page_size: 200 },
    canRequest
  );

  const toolIssuesQuery = useToolIssuesQuery(
    { page_size: 200 },
    canRequest
  );

  const {
    createStockRequestMutation,
    returnStockRequestMutation,
    reportToolIssueMutation,
  } = useInventoryMutations();

  const pendingMaterialIds = useMemo(
    () =>
      new Set((pendingRequestsQuery.data?.items ?? []).map((req) => req.material_id)),
    [pendingRequestsQuery.data]
  );

  const toReturnCount = useMemo(
    () =>
      (allRequestsQuery.data?.items ?? []).filter(
        (r) =>
          r.status === 'APPROVED' && asQuantityNumber(r.remaining_quantity) > 0
      ).length,
    [allRequestsQuery.data]
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      if (activeTab === 'browse') {
        await Promise.all([
          categoriesQuery.refetch(),
          pendingRequestsQuery.refetch(),
          isBrowsingItems
            ? materialsQuery.refetch()
            : catalogCountQuery.refetch(),
        ]);
      } else {
        await Promise.all([
          allRequestsQuery.refetch(),
          toolIssuesQuery.refetch(),
        ]);
      }
    } finally {
      setIsRefreshing(false);
    }
  }, [
    activeTab,
    isBrowsingItems,
    categoriesQuery,
    pendingRequestsQuery,
    materialsQuery,
    catalogCountQuery,
    allRequestsQuery,
    toolIssuesQuery,
  ]);

  const handleSubmitRequest = async (payload: {
    material_id: string;
    quantity: number;
    purpose_of_use?: string | null;
  }) => {
    try {
      setModalError(null);
      await createStockRequestMutation.mutateAsync(payload);
      setRequestTarget(null);
      Alert.alert(
        'Request Sent',
        'Tool request submitted for admin approval.'
      );
    } catch (error) {
      setModalError(
        extractInventoryError(error, 'Could not submit tool request.')
      );
    }
  };

  const handleSubmitReturn = async (payload: {
    requestId: string;
    quantity: number;
    remarks?: string | null;
  }) => {
    try {
      setModalError(null);
      await returnStockRequestMutation.mutateAsync(payload);
      setReturnTarget(null);
      setMyToolsFilter('RETURNED');
      Alert.alert(
        'Return Submitted',
        'Return submitted. Stock updates after admin collection.'
      );
    } catch (error) {
      setModalError(
        extractInventoryError(error, 'Could not record tool return.')
      );
    }
  };

  const handleSubmitIssue = async (payload: {
    requestId: string;
    quantity: number;
    category: string;
    custom_category?: string | null;
    description?: string | null;
    files?: PhotoAttachmentInput[];
  }) => {
    try {
      setModalError(null);
      await reportToolIssueMutation.mutateAsync(payload);
      setIssueTarget(null);
      setMyToolsFilter('ISSUES');
      Alert.alert('Issue Reported', 'Your tool issue report has been sent.');
    } catch (error) {
      setModalError(
        extractInventoryError(error, 'Could not submit tool issue.')
      );
    }
  };

  const categories = categoriesQuery.data?.items ?? [];
  const selectedCategoryName =
    categories.find((c) => c.id === selectedCategoryId)?.name ?? null;
  const materials = materialsQuery.data?.items ?? [];
  const totalMaterials = materialsQuery.data?.total ?? 0;
  const totalCatalogCount = catalogCountQuery.data?.total ?? totalMaterials;

  const handleBackToCategories = () => {
    setSelectedCategoryId('');
    setShowAllItems(false);
    setSearchText('');
    setPage(1);
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleRequestPageChange = (nextPage: number) => {
    setPage(nextPage);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const listHeading = searchText.trim()
    ? 'Search Results'
    : selectedCategoryName ?? 'All Tools & Parts';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <View style={styles.fixedHeader}>
        <View style={styles.headerTitleRow}>
          <DrawerMenuButton />
          <Text style={styles.headerTitle}>Tools & Parts</Text>
        </View>

        {canViewMaterials ? (
          <View style={styles.segmentWrap}>
            <TouchableOpacity
              onPress={() => setActiveTab('browse')}
              style={[
                styles.segmentBtn,
                activeTab === 'browse' && styles.segmentBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  activeTab === 'browse' && styles.segmentTextActive,
                ]}
              >
                Get Tools
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setActiveTab('my-tools')}
              style={[
                styles.segmentBtn,
                activeTab === 'my-tools' && styles.segmentBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segmentText,
                  activeTab === 'my-tools' && styles.segmentTextActive,
                ]}
              >
                {toReturnCount > 0 ? `My Tools (${toReturnCount})` : 'My Tools'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      {!canViewMaterials ? (
        <View style={styles.permissionBox}>
          <Text style={styles.emptyTitle}>No Access</Text>
          <Text style={styles.emptyText}>
            You do not have permission to view tools and inventory.
          </Text>
        </View>
      ) : activeTab === 'browse' ? (
        <View style={styles.flexBody}>
          <View style={styles.pinnedToolbar}>
            <SearchInput
              value={searchText}
              onChangeText={(text) => {
                setSearchText(text);
                setPage(1);
              }}
              placeholder="Search tool name, code, or size..."
            />

            {isBrowsingItems ? (
              <View style={styles.breadcrumbBar}>
                <TouchableOpacity
                  onPress={handleBackToCategories}
                  style={styles.backChip}
                >
                  <Icon
                    name="chevronLeft"
                    size={13}
                    color={THEME.colors.primary}
                  />
                  <Text style={styles.backChipText}>Categories</Text>
                </TouchableOpacity>
                <Text style={styles.breadcrumbTitle} numberOfLines={1}>
                  {listHeading}
                </Text>
              </View>
            ) : null}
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
                tintColor={THEME.colors.primary}
              />
            }
          >
            {!isBrowsingItems ? (
              categoriesQuery.isLoading && categories.length === 0 ? (
                <View style={styles.emptyBox}>
                  <ActivityIndicator
                    size="large"
                    color={THEME.colors.primary}
                  />
                  <Text style={styles.emptyText}>Loading categories...</Text>
                </View>
              ) : (
                <CategoryBrowseGrid
                  categories={categories}
                  totalItems={totalCatalogCount}
                  onSelectAll={() => {
                    setShowAllItems(true);
                    setSelectedCategoryId('');
                    setPage(1);
                  }}
                  onSelectCategory={(catId) => {
                    setSelectedCategoryId(catId);
                    setShowAllItems(false);
                    setPage(1);
                  }}
                />
              )
            ) : materialsQuery.isError ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>Could not load catalog</Text>
                <Text style={styles.emptyText}>
                  Check your connection and try again.
                </Text>
                <Button
                  title="Try Again"
                  variant="outline"
                  onPress={() => void materialsQuery.refetch()}
                />
              </View>
            ) : materialsQuery.isLoading && materials.length === 0 ? (
              <View style={styles.emptyBox}>
                <ActivityIndicator
                  size="large"
                  color={THEME.colors.primary}
                />
                <Text style={styles.emptyText}>Loading tools...</Text>
              </View>
            ) : materials.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyTitle}>No matching tools</Text>
                <Text style={styles.emptyText}>
                  Try a different search word or switch back to Categories.
                </Text>
              </View>
            ) : (
              <View
                style={[
                  styles.groupedList,
                  materialsQuery.isFetching && styles.groupedListLoading,
                ]}
              >
                {materials.map((item, index) => {
                  const stockBadge = getStockStatusBadge(item.stock_status);
                  const isPending = pendingMaterialIds.has(item.id);
                  const uom = item.unit_of_measure?.code ?? '';
                  const precision = item.unit_of_measure?.decimal_precision ?? 0;
                  const available = asQuantityNumber(item.on_hand_quantity);
                  const canRequestItem =
                    canRequest && available >= 1 && !isPending;

                  const subLine = [
                    item.material_code?.trim() || null,
                    item.dimensions?.trim()
                      ? `Size ${item.dimensions.trim()}`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ');

                  const qtyColor =
                    stockBadge.tone === 'success'
                      ? THEME.colors.successText
                      : stockBadge.tone === 'warning'
                        ? THEME.colors.warningText
                        : THEME.colors.dangerText;

                  return (
                    <TouchableOpacity
                      key={item.id}
                      activeOpacity={canRequestItem ? 0.65 : 1}
                      disabled={!canRequestItem}
                      onPress={() => {
                        setModalError(null);
                        setRequestTarget(item);
                      }}
                      style={[
                        styles.itemRow,
                        index > 0 && styles.itemRowBorder,
                      ]}
                    >
                      <View style={styles.itemLeft}>
                        <Text style={styles.itemTitle} numberOfLines={1}>
                          {item.material_name}
                        </Text>
                        {subLine ? (
                          <Text style={styles.itemCode} numberOfLines={1}>
                            {subLine}
                          </Text>
                        ) : null}
                      </View>

                      <View style={styles.itemRight}>
                        {isPending ? (
                          <Badge label="Pending" tone="warning" />
                        ) : available < 1 ? (
                          <Badge label="Out" tone="danger" />
                        ) : (
                          <>
                            <Text style={[styles.qtyValue, { color: qtyColor }]}>
                              {formatQuantity(available, precision)}
                              {uom ? ` ${uom}` : ''}
                            </Text>
                            {canRequest ? (
                              <Icon
                                name="chevronRight"
                                size={14}
                                color={THEME.colors.textMuted}
                              />
                            ) : null}
                          </>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {isBrowsingItems ? (
            <PinnedPaginationBar
              page={page}
              pageSize={PAGE_SIZE}
              total={totalMaterials}
              isFetching={materialsQuery.isFetching}
              onPageChange={handleRequestPageChange}
            />
          ) : null}
        </View>
      ) : (
        <MyToolsSection
          requests={allRequestsQuery.data?.items ?? []}
          issues={toolIssuesQuery.data?.items ?? []}
          isLoadingRequests={allRequestsQuery.isLoading}
          isLoadingIssues={toolIssuesQuery.isLoading}
          isRefreshing={isRefreshing}
          activeFilter={myToolsFilter}
          onFilterChange={setMyToolsFilter}
          onRefresh={() => void handleRefresh()}
          onReturnPress={(req) => {
            setModalError(null);
            setReturnTarget(req);
          }}
          onReportIssuePress={(req) => {
            setModalError(null);
            setIssueTarget(req);
          }}
        />
      )}

      <StockRequestModal
        visible={Boolean(requestTarget)}
        material={requestTarget}
        isSubmitting={createStockRequestMutation.isPending}
        errorMessage={modalError}
        onClose={() => {
          setRequestTarget(null);
          setModalError(null);
        }}
        onSubmit={handleSubmitRequest}
      />

      <ReturnToolModal
        visible={Boolean(returnTarget)}
        request={returnTarget}
        isSubmitting={returnStockRequestMutation.isPending}
        errorMessage={modalError}
        onClose={() => {
          setReturnTarget(null);
          setModalError(null);
        }}
        onSubmit={handleSubmitReturn}
      />

      <ReportIssueModal
        visible={Boolean(issueTarget)}
        request={issueTarget}
        isSubmitting={reportToolIssueMutation.isPending}
        errorMessage={modalError}
        onClose={() => {
          setIssueTarget(null);
          setModalError(null);
        }}
        onSubmit={handleSubmitIssue}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.background,
  },
  fixedHeader: {
    backgroundColor: THEME.colors.card,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.cardBorder,
    paddingHorizontal: THEME.spacing.lg,
    paddingTop: THEME.spacing.md,
    paddingBottom: THEME.spacing.sm,
    gap: THEME.spacing.sm,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  headerTitle: {
    fontSize: THEME.fontSize.xl,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.background,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.md,
    padding: 3,
    gap: 3,
  },
  segmentBtn: {
    flex: 1,
    height: 36,
    borderRadius: THEME.borderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentBtnActive: {
    backgroundColor: THEME.colors.primary,
  },
  segmentText: {
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textSecondary,
  },
  segmentTextActive: {
    color: THEME.colors.primaryText,
  },
  flexBody: {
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
  breadcrumbBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  backChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: THEME.spacing.sm,
    paddingVertical: 4,
    borderRadius: THEME.borderRadius.full,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
  },
  backChipText: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    color: THEME.colors.primary,
  },
  breadcrumbTitle: {
    flex: 1,
    fontSize: THEME.fontSize.sm,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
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
  groupedListLoading: {
    opacity: 0.55,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: 14,
    gap: THEME.spacing.md,
    minHeight: 60,
  },
  itemRowBorder: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.cardBorderSubtle,
  },
  itemLeft: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  itemCode: {
    fontSize: THEME.fontSize.xs,
    fontFamily: 'monospace',
    color: THEME.colors.textMuted,
  },
  itemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.sm,
  },
  qtyValue: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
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
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: THEME.spacing.xxl,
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
