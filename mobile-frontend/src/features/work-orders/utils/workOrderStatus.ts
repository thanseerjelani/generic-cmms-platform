import { THEME, type Theme } from '../../../constants/theme';
import type {
  WorkOrderPriority,
  WorkOrderSourceType,
  WorkOrderStatus,
  WorkOrderSummary,
} from '../types/workOrder.types';

export interface BadgeColors {
  bg: string;
  border: string;
  text: string;
}

export function getStatusLabel(status: WorkOrderStatus): string {
  switch (status) {
    case 'IN_PROGRESS':
      return 'In Progress';
    case 'ON_HOLD':
      return 'On Hold';
    case 'OPEN':
      return 'Open';
    case 'ASSIGNED':
      return 'Assigned';
    case 'COMPLETED':
      return 'Completed';
    case 'VERIFIED':
      return 'Verified';
    case 'CLOSED':
      return 'Closed';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return status;
  }
}

export function getStatusBadgeColors(status: WorkOrderStatus, theme: Theme = THEME): BadgeColors {
  switch (status) {
    case 'IN_PROGRESS':
    case 'ASSIGNED':
      return {
        bg: theme.colors.primaryLight,
        border: theme.colors.primaryBorder,
        text: theme.colors.primary,
      };
    case 'ON_HOLD':
      return {
        bg: theme.colors.warningBg,
        border: theme.colors.warningBorder,
        text: theme.colors.warningText,
      };
    case 'COMPLETED':
    case 'VERIFIED':
    case 'CLOSED':
      return {
        bg: theme.colors.successBg,
        border: theme.colors.successBorder,
        text: theme.colors.successText,
      };
    case 'CANCELLED':
      return {
        bg: theme.colors.dangerBg,
        border: theme.colors.dangerBorder,
        text: theme.colors.dangerText,
      };
    default:
      return {
        bg: theme.colors.neutralBadgeBg,
        border: theme.colors.neutralBadgeBorder,
        text: theme.colors.neutralBadgeText,
      };
  }
}

export function getPriorityBadgeColors(priority: WorkOrderPriority, theme: Theme = THEME): BadgeColors {
  switch (priority) {
    case 'CRITICAL':
      return {
        bg: theme.colors.dangerBg,
        border: theme.colors.dangerBorder,
        text: theme.colors.dangerText,
      };
    case 'HIGH':
      return {
        bg: theme.colors.warningBg,
        border: theme.colors.warningBorder,
        text: theme.colors.warningText,
      };
    case 'MEDIUM':
      return {
        bg: theme.colors.primaryLight,
        border: theme.colors.primaryBorder,
        text: theme.colors.primary,
      };
    default:
      return {
        bg: theme.colors.neutralBadgeBg,
        border: theme.colors.neutralBadgeBorder,
        text: theme.colors.neutralBadgeText,
      };
  }
}

export function formatSourceLabel(sourceType: WorkOrderSourceType): string {
  switch (sourceType) {
    case 'PM_OCCURRENCE':
      return 'PM';
    case 'WORK_REQUEST':
      return 'WR';
    case 'CBM_ALARM':
      return 'CBM';
    case 'PDM_PREDICTION':
      return 'PdM';
    case 'INSPECTION':
      return 'INSP';
    case 'EMERGENCY':
      return 'EMRG';
    default:
      return 'CM';
  }
}

export function isWorkOrderOverdue(wo: WorkOrderSummary, todayStartMs: number): boolean {
  if (!wo.due_at) return false;
  if (['COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED'].includes(wo.status)) return false;
  return new Date(wo.due_at).getTime() < todayStartMs;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'No due date';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'No due date';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatWorkOrderDueLabel(
  iso: string | null | undefined,
  sourceType?: WorkOrderSourceType | string
): string {
  if (!iso) return 'No due date';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const dueStart = new Date(d);
  dueStart.setHours(0, 0, 0, 0);
  const diffDays = Math.round((dueStart.getTime() - todayStart.getTime()) / 86400000);
  const shortDate = d.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });

  if (sourceType === 'PM_OCCURRENCE') {
    if (diffDays === 0) return `Today · ${shortDate}`;
    if (diffDays === -1) return `Yesterday · ${shortDate}`;
    if (diffDays === 1) return `Tomorrow · ${shortDate}`;
    return d.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
    });
  }

  const timeStr = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  if (diffDays === 0) return `Today · ${timeStr}`;
  if (diffDays === -1) return `Yesterday · ${timeStr}`;
  if (diffDays === 1) return `Tomorrow · ${timeStr}`;
  return formatDateTime(iso);
}

/**
 * Normalize mojibake punctuation from seeded titles and strip the redundant
 * "PM: <Asset Name> — " prefix when the machine name is already shown above.
 */
export function formatCleanTaskTitle(
  title: string,
  assetName?: string | null
): string {
  let clean = title
    .replace(/â€”/g, '—')
    .replace(/â€“/g, '–')
    .replace(/\s+/g, ' ')
    .trim();

  if (assetName) {
    const escapedAsset = assetName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const prefixRegex = new RegExp(`^(?:PM|CBM|PdM)\\s*:\\s*${escapedAsset}\\s*[—–-]\\s*`, 'i');
    clean = clean.replace(prefixRegex, '').trim();
  }

  return clean;
}
