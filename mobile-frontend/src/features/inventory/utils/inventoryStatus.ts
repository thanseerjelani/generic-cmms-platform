import type { BadgeTone } from '../../../components/ui/Badge';
import type {
  MaterialType,
  StockRequestStatus,
  StockStatus,
  ToolIssueStatus,
} from '../types/inventory.types';

export const ISSUE_CATEGORIES = [
  'Wear and Tear',
  'Calibration Drift',
  'Other',
] as const;

export type IssueCategoryOption = (typeof ISSUE_CATEGORIES)[number];

export function asQuantityNumber(val: number | string | null | undefined): number {
  const num = Number(val ?? 0);
  return Number.isFinite(num) ? num : 0;
}

export function formatQuantity(
  val: number | string | null | undefined,
  decimalPrecision = 0
): string {
  const num = Number(val ?? 0);
  if (!Number.isFinite(num)) return '0';
  if (decimalPrecision > 0) {
    return num.toFixed(decimalPrecision).replace(/\.?0+$/, '');
  }
  return Number.isInteger(num) ? String(num) : num.toFixed(2).replace(/\.?0+$/, '');
}

export function formatInventoryDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function getStockStatusBadge(status: StockStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case 'HEALTHY':
      return { label: 'Healthy', tone: 'success' };
    case 'OVER_MAXIMUM':
      return { label: 'Over Max', tone: 'success' };
    case 'LOW_STOCK':
      return { label: 'Low Stock', tone: 'warning' };
    case 'BELOW_MINIMUM':
      return { label: 'Below Min', tone: 'warning' };
    case 'OUT_OF_STOCK':
      return { label: 'Out of Stock', tone: 'danger' };
    default:
      return { label: String(status).replace(/_/g, ' '), tone: 'neutral' };
  }
}

export function getMaterialTypeBadge(type: MaterialType | string | null | undefined): {
  label: string;
  tone: BadgeTone;
} {
  switch (type) {
    case 'TOOL':
      return { label: 'Tool', tone: 'primary' };
    case 'SPARE_PART':
      return { label: 'Spare Part', tone: 'warning' };
    case 'NON_CONSUMABLE':
      return { label: 'Non-consumable', tone: 'primary' };
    case 'CONSUMABLE':
      return { label: 'Consumable', tone: 'neutral' };
    case 'RAW_MATERIAL':
      return { label: 'Raw Material', tone: 'neutral' };
    case 'CHEMICAL':
      return { label: 'Chemical', tone: 'warning' };
    case 'LUBRICANT':
      return { label: 'Lubricant', tone: 'warning' };
    case 'OTHER':
      return { label: 'Other', tone: 'neutral' };
    default:
      return {
        label: type ? String(type).replace(/_/g, ' ') : 'Tool',
        tone: 'neutral',
      };
  }
}

export function getRequestStatusBadge(status: StockRequestStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case 'PENDING':
      return { label: 'Pending', tone: 'warning' };
    case 'APPROVED':
      return { label: 'Accepted', tone: 'success' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' };
    case 'RETURNED':
      return { label: 'Returned', tone: 'primary' };
    default:
      return { label: String(status), tone: 'neutral' };
  }
}

export function getIssueStatusBadge(status: ToolIssueStatus): {
  label: string;
  tone: BadgeTone;
} {
  switch (status) {
    case 'PENDING':
      return { label: 'Pending', tone: 'warning' };
    case 'ACCEPTED':
      return { label: 'Accepted', tone: 'success' };
    case 'REJECTED':
      return { label: 'Rejected', tone: 'danger' };
    default:
      return { label: String(status), tone: 'neutral' };
  }
}

export function extractInventoryError(error: unknown, fallback: string): string {
  if (
    error &&
    typeof error === 'object' &&
    'response' in error &&
    error.response &&
    typeof error.response === 'object'
  ) {
    const resp = error.response as { data?: { detail?: unknown; message?: unknown } };
    if (typeof resp.data?.detail === 'string') return resp.data.detail;
    if (typeof resp.data?.message === 'string') return resp.data.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
