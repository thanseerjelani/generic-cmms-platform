// ============================================================================
// TABLE THEME CONFIGURATION & TYPES
// Path: src/types/tableTheme.ts
// Single source of truth for all table theme types and default styles.
// ============================================================================

export interface TableThemeConfig {
  headerBg: string;          // Universal header background color
  headerText: string;        // Header text color
  rowBg: string;             // Default row background color
  altRowBg: string;          // Alternating row background color (zebra stripe)
  rowHoverBg: string;        // Row background on hover
  borderColor: string;       // Border color for table & cells
  textColor: string;         // Body text color
  cardBg: string;            // Table wrapper background
}

/**
 * Universal Default Table Theme
 * Default header color for all tables across the platform is blue-600.
 */
export const defaultTableTheme: TableThemeConfig = {
  headerBg:    'bg-blue-600',         // 👈 Universal header color
  headerText:  'text-white',          // Header text color
  rowBg:       'bg-card',             // Default row background
  altRowBg:    'bg-blue-50/40',       // Alternating row background (soft blue tint)
  rowHoverBg:  'hover:bg-blue-50/80', // Hover row background
  borderColor: 'border-blue-200',     // Border lines
  textColor:   'text-foreground',     // Cell text color
  cardBg:      'bg-card',             // Table wrapper background
};

