import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { Icon } from '../../../components/ui/Icon';
import { THEME } from '../../../constants/theme';
import type { MaterialCategory } from '../types/inventory.types';

interface CategoryBrowseGridProps {
  categories: MaterialCategory[];
  totalItems: number;
  onSelectAll: () => void;
  onSelectCategory: (categoryId: string) => void;
}

function getCategoryInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase() || 'CT';
}

const ACCENT_STYLES = [
  { bg: THEME.colors.primaryLight, border: THEME.colors.primaryBorder, text: THEME.colors.primary },
  { bg: THEME.colors.successBg, border: THEME.colors.successBorder, text: THEME.colors.successText },
  { bg: THEME.colors.warningBg, border: THEME.colors.warningBorder, text: THEME.colors.warningText },
  { bg: THEME.colors.neutralBadgeBg, border: THEME.colors.neutralBadgeBorder, text: THEME.colors.neutralBadgeText },
] as const;

export function CategoryBrowseGrid({
  categories,
  totalItems,
  onSelectAll,
  onSelectCategory,
}: CategoryBrowseGridProps) {
  return (
    <View style={styles.container}>
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={onSelectAll}
        style={styles.allToolsCard}
      >
        <View style={styles.allToolsIconBox}>
          <Icon name="box" size={20} color={THEME.colors.primary} />
        </View>
        <View style={styles.allToolsBody}>
          <Text style={styles.allToolsTitle}>All Tools & Parts</Text>
          {totalItems > 0 ? (
            <Text style={styles.allToolsSub}>{totalItems} items available</Text>
          ) : null}
        </View>
        <Icon name="chevronRight" size={16} color={THEME.colors.primary} />
      </TouchableOpacity>

      {categories.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Categories</Text>
          <View style={styles.grid}>
            {categories.map((cat, idx) => {
              const accent = ACCENT_STYLES[idx % ACCENT_STYLES.length];
              return (
                <TouchableOpacity
                  key={cat.id}
                  activeOpacity={0.78}
                  onPress={() => onSelectCategory(cat.id)}
                  style={styles.catCard}
                >
                  <View
                    style={[
                      styles.monogramBox,
                      {
                        backgroundColor: accent.bg,
                        borderColor: accent.border,
                      },
                    ]}
                  >
                    <Text style={[styles.monogramText, { color: accent.text }]}>
                      {getCategoryInitials(cat.name)}
                    </Text>
                  </View>
                  <Text style={styles.catName} numberOfLines={2}>
                    {cat.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: THEME.spacing.lg,
  },
  allToolsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: THEME.spacing.md,
    backgroundColor: THEME.colors.card,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    borderRadius: THEME.borderRadius.lg,
    paddingHorizontal: THEME.spacing.lg,
    paddingVertical: THEME.spacing.md,
    ...THEME.shadows.card,
  },
  allToolsIconBox: {
    width: 40,
    height: 40,
    borderRadius: THEME.borderRadius.md,
    backgroundColor: THEME.colors.primaryLight,
    borderWidth: 1,
    borderColor: THEME.colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allToolsBody: {
    flex: 1,
    gap: 1,
  },
  allToolsTitle: {
    fontSize: THEME.fontSize.base,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
  allToolsSub: {
    fontSize: THEME.fontSize.xs,
    color: THEME.colors.textSecondary,
  },
  section: {
    gap: THEME.spacing.sm,
  },
  sectionLabel: {
    fontSize: THEME.fontSize.xs,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
    color: THEME.colors.textMuted,
    paddingHorizontal: 2,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: THEME.spacing.sm,
  },
  catCard: {
    width: '48.2%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.card,
    borderWidth: 1,
    borderColor: THEME.colors.cardBorder,
    borderRadius: THEME.borderRadius.lg,
    paddingHorizontal: THEME.spacing.md,
    paddingVertical: THEME.spacing.md,
    gap: THEME.spacing.sm,
    minHeight: 68,
    ...THEME.shadows.card,
  },
  monogramBox: {
    width: 34,
    height: 34,
    borderRadius: THEME.borderRadius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monogramText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  catName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.textPrimary,
  },
});
