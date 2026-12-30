import { type ComponentRef, useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import { useAppTheme } from '../../../src/constants/theme';
import { DocumentDetailModal } from '../../../src/features/documents/components/DocumentDetailModal';
import { useDocumentsQuery } from '../../../src/features/documents/hooks/useDocumentsQuery';
import type { DocumentItem } from '../../../src/features/documents/types/document.types';
import {
  formatDocumentDate,
  formatFileSize,
  getDocumentTypeBadgeTone,
} from '../../../src/features/documents/utils/documentUtils';
import { PinnedPaginationBar } from '../../../src/features/inventory/components/PinnedPaginationBar';
import { useAuthStore } from '../../../src/store/auth.store';

const PAGE_SIZE = 15;

export default function DocumentsScreen() {
  const theme = useAppTheme();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const canReadDocuments = permissions.includes('documents.read');

  const [searchText, setSearchText] = useState('');
  const [page, setPage] = useState(1);
  const [selectedDoc, setSelectedDoc] = useState<DocumentItem | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const documentsQuery = useDocumentsQuery(
    {
      search: searchText.trim() || undefined,
      assigned_user_id: user?.id,
      page,
      page_size: PAGE_SIZE,
    },
    canReadDocuments && Boolean(user?.id)
  );

  const documents = documentsQuery.data?.items ?? [];
  const total = documentsQuery.data?.total ?? 0;

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await documentsQuery.refetch();
    } finally {
      setIsRefreshing(false);
    }
  }, [documentsQuery]);

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  return (
    <SafeAreaView
      style={[styles.safeArea, { backgroundColor: theme.colors.background }]}
      edges={['top']}
    >
      <View
        style={[
          styles.fixedHeader,
          {
            backgroundColor: theme.colors.card,
            borderBottomColor: theme.colors.cardBorder,
          },
        ]}
      >
        <View style={styles.headerTitleRow}>
          <DrawerMenuButton />
          <Text style={[styles.headerTitle, { color: theme.colors.textPrimary }]}>
            Documents
          </Text>
        </View>
      </View>

      {!canReadDocuments ? (
        <View style={styles.permissionBox}>
          <Text style={[styles.emptyTitle, { color: theme.colors.textPrimary }]}>
            No Access
          </Text>
          <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
            You do not have permission to view documents.
          </Text>
        </View>
      ) : (
        <View style={styles.flexBody}>
          <View
            style={[
              styles.pinnedToolbar,
              {
                backgroundColor: theme.colors.card,
                borderBottomColor: theme.colors.cardBorder,
              },
            ]}
          >
            <SearchInput
              value={searchText}
              onChangeText={(text) => {
                setSearchText(text);
                setPage(1);
              }}
              placeholder="Search manuals, SOPs, files..."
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
            {documentsQuery.isError ? (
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
                  Could not load documents
                </Text>
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                  Check your connection and try again.
                </Text>
                <Button
                  title="Try Again"
                  variant="outline"
                  onPress={() => void documentsQuery.refetch()}
                />
              </View>
            ) : documentsQuery.isLoading && documents.length === 0 ? (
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
                  Loading documents...
                </Text>
              </View>
            ) : documents.length === 0 ? (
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
                  No documents found
                </Text>
                <Text style={[styles.emptyText, { color: theme.colors.textSecondary }]}>
                  Documents assigned to you will appear here.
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
                  documentsQuery.isFetching && styles.listFetching,
                ]}
              >
                {documents.map((doc, index) => {
                  const tone = getDocumentTypeBadgeTone(doc.document_type);
                  const metaParts = [
                    formatFileSize(doc.file_size_bytes),
                    doc.category || null,
                    formatDocumentDate(doc.created_at),
                  ].filter(Boolean);

                  return (
                    <TouchableOpacity
                      key={doc.id}
                      activeOpacity={0.7}
                      onPress={() => setSelectedDoc(doc)}
                      style={[
                        styles.docRow,
                        index > 0 && {
                          borderTopWidth: 1,
                          borderTopColor: theme.colors.cardBorderSubtle,
                        },
                      ]}
                    >
                      <View style={styles.docLeft}>
                        <View style={styles.docTopLine}>
                          <Text
                            style={[
                              styles.docTitle,
                              { color: theme.colors.textPrimary },
                            ]}
                            numberOfLines={2}
                          >
                            {doc.title}
                          </Text>
                          <Badge
                            label={doc.document_type || 'FILE'}
                            tone={tone}
                            mono
                          />
                        </View>

                        <Text
                          style={[
                            styles.docMeta,
                            { color: theme.colors.textSecondary },
                          ]}
                          numberOfLines={1}
                        >
                          {metaParts.join(' · ')}
                        </Text>

                        {doc.related_assets.length > 0 ? (
                          <Text
                            style={[
                              styles.assetLine,
                              { color: theme.colors.primary },
                            ]}
                            numberOfLines={1}
                          >
                            {doc.related_assets.map((a) => a.name).join(', ')}
                          </Text>
                        ) : null}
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
            isFetching={documentsQuery.isFetching}
            onPageChange={handlePageChange}
          />
        </View>
      )}

      <DocumentDetailModal
        visible={Boolean(selectedDoc)}
        document={selectedDoc}
        onClose={() => setSelectedDoc(null)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  fixedHeader: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '700',
  },
  flexBody: {
    flex: 1,
  },
  pinnedToolbar: {
    borderBottomWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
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
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  docLeft: {
    flex: 1,
    gap: 3,
  },
  docTopLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  docTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
  },
  docMeta: {
    fontSize: 12,
  },
  assetLine: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyBox: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  permissionBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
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
