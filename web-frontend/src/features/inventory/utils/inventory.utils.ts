/**
 * Pure presentation, formatting, preference, and error utilities for Parts Inventory.
 */

import axios from 'axios';
import type {
  InventorySummaryCardId,
  InventoryType,
  MaterialType,
  StockStatus,
  TransactionType,
} from '@/features/inventory/types/inventory.types';

export const MATERIAL_TYPE_OPTIONS: ReadonlyArray<{ value: MaterialType; label: string }> = [
  { value: 'SPARE_PART', label: 'Spare Part' },
  { value: 'TOOL', label: 'Tool' },
  { value: 'RAW_MATERIAL', label: 'Raw Material' },
  { value: 'CONSUMABLE', label: 'Consumable' },
  { value: 'NON_CONSUMABLE', label: 'Non-consumable' },
  { value: 'CHEMICAL', label: 'Chemical' },
  { value: 'LUBRICANT', label: 'Lubricant' },
  { value: 'OTHER', label: 'Other' },
];

export const INVENTORY_TYPE_OPTIONS: ReadonlyArray<{ value: InventoryType; label: string }> = [
  { value: 'INTERNAL', label: 'Internal' },
  { value: 'EXTERNAL', label: 'External' },
];

export const STOCK_STATUS_OPTIONS: ReadonlyArray<{ value: StockStatus; label: string }> = [
  { value: 'OUT_OF_STOCK', label: 'Out of Stock' },
  { value: 'BELOW_MINIMUM', label: 'Below Minimum' },
  { value: 'LOW_STOCK', label: 'Low Stock' },
  { value: 'HEALTHY', label: 'Healthy' },
  { value: 'OVER_MAXIMUM', label: 'Over Maximum' },
];

export const MATERIAL_TYPE_LABELS: Record<MaterialType, string> = {
  SPARE_PART: 'Spare Part',
  TOOL: 'Tool',
  RAW_MATERIAL: 'Raw Material',
  CONSUMABLE: 'Consumable',
  NON_CONSUMABLE: 'Non-consumable',
  CHEMICAL: 'Chemical',
  LUBRICANT: 'Lubricant',
  OTHER: 'Other',
};

export const INVENTORY_TYPE_LABELS: Record<InventoryType, string> = {
  INTERNAL: 'Internal',
  EXTERNAL: 'External',
};

export const STOCK_STATUS_LABELS: Record<StockStatus, string> = {
  OUT_OF_STOCK: 'Out of Stock',
  BELOW_MINIMUM: 'Below Minimum',
  LOW_STOCK: 'Low Stock',
  HEALTHY: 'Healthy',
  OVER_MAXIMUM: 'Over Maximum',
};

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  RECEIPT: 'Receipt',
  ISSUE: 'Issue',
  RETURN: 'Return',
  ADJUSTMENT: 'Adjustment',
};

export interface SummaryCardDefinition {
  id: InventorySummaryCardId;
  label: string;
  group: 'materials' | 'categories' | 'stock';
}

export const INVENTORY_SUMMARY_CARD_DEFINITIONS: readonly SummaryCardDefinition[] = [
  { id: 'total_materials', label: 'Total Materials', group: 'materials' },
  { id: 'active_materials', label: 'Active Materials', group: 'materials' },
  { id: 'inactive_materials', label: 'Inactive Materials', group: 'materials' },
  { id: 'critical_materials', label: 'Critical Materials', group: 'materials' },
  { id: 'hazardous_materials', label: 'Hazardous Materials', group: 'materials' },
  { id: 'total_categories', label: 'Total Categories', group: 'categories' },
  { id: 'active_categories', label: 'Active Categories', group: 'categories' },
  { id: 'inactive_categories', label: 'Inactive Categories', group: 'categories' },
  { id: 'out_of_stock_materials', label: 'Out of Stock', group: 'stock' },
  { id: 'low_stock_materials', label: 'Low Stock', group: 'stock' },
  { id: 'below_minimum_materials', label: 'Below Minimum', group: 'stock' },
  { id: 'healthy_materials', label: 'Healthy', group: 'stock' },
  { id: 'over_maximum_materials', label: 'Over Maximum', group: 'stock' },
];

export const DEFAULT_VISIBLE_INVENTORY_CARDS: readonly InventorySummaryCardId[] = [
  'total_materials',
  'active_materials',
  'out_of_stock_materials',
  'low_stock_materials',
  'below_minimum_materials',
  'healthy_materials',
  'critical_materials',
  'total_categories',
];

const SUMMARY_CARDS_STORAGE_KEY = 'maintops.inventory.visibleSummaryCards.v1';

export function loadVisibleSummaryCards(): InventorySummaryCardId[] {
  if (typeof window === 'undefined') return [...DEFAULT_VISIBLE_INVENTORY_CARDS];
  try {
    const raw = window.localStorage.getItem(SUMMARY_CARDS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_VISIBLE_INVENTORY_CARDS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_VISIBLE_INVENTORY_CARDS];
    const validIds = new Set(INVENTORY_SUMMARY_CARD_DEFINITIONS.map((c) => c.id));
    const filtered = parsed.filter(
      (item): item is InventorySummaryCardId =>
        typeof item === 'string' && validIds.has(item as InventorySummaryCardId)
    );
    return filtered.length > 0 ? filtered : [...DEFAULT_VISIBLE_INVENTORY_CARDS];
  } catch {
    return [...DEFAULT_VISIBLE_INVENTORY_CARDS];
  }
}

export function saveVisibleSummaryCards(cards: InventorySummaryCardId[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SUMMARY_CARDS_STORAGE_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage quota / private-mode failures
  }
}

export function formatQuantity(value: string | number | null | undefined, precision = 0): string {
  if (value === null || value === undefined || value === '') return '—';
  const num = typeof value === 'number' ? value : Number(value);
  if (Number.isNaN(num)) return String(value);
  const clamped = Math.max(0, Math.min(4, precision));
  return num.toLocaleString(undefined, {
    minimumFractionDigits: clamped,
    maximumFractionDigits: clamped,
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function extractInventoryApiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as
      | { detail?: unknown; message?: string; error?: { message?: string } }
      | undefined;
    if (data?.error?.message) return data.error.message;
    if (typeof data?.message === 'string' && data.message) return data.message;
    if (typeof data?.detail === 'string' && data.detail) return data.detail;
    if (Array.isArray(data?.detail)) {
      const messages = data.detail
        .map((item: { loc?: unknown[]; msg?: string }) => {
          const field = Array.isArray(item.loc)
            ? item.loc.filter((p) => p !== 'body').join('.')
            : '';
          return field ? `${field}: ${item.msg ?? 'Invalid value'}` : (item.msg ?? 'Invalid value');
        })
        .filter(Boolean);
      if (messages.length > 0) return messages.join('; ');
    }
    if (error.message) return error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return 'An unexpected error occurred while communicating with Parts Inventory.';
}

export interface InventoryFilterState {
  search: string;
  category_id: string;
  material_type: MaterialType | '';
  inventory_type: InventoryType | '';
  is_active: '' | 'true' | 'false';
  is_critical: '' | 'true' | 'false';
  is_hazardous: '' | 'true' | 'false';
  stock_status: StockStatus | '';
}

export const EMPTY_INVENTORY_FILTERS: InventoryFilterState = {
  search: '',
  category_id: '',
  material_type: '',
  inventory_type: '',
  is_active: '',
  is_critical: '',
  is_hazardous: '',
  stock_status: '',
};

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
