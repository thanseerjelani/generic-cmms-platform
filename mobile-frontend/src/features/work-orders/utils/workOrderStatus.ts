import { THEME } from '../../../constants/theme';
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

export function getStatusBadgeColors(status: WorkOrderStatus): BadgeColors {
  switch (status) {
    case 'IN_PROGRESS':
    case 'ASSIGNED':
      return {
        bg: THEME.colors.primaryLight,
        border: THEME.colors.primaryBorder,
        text: THEME.colors.primary,
      };
    case 'ON_HOLD':
      return {
        bg: THEME.colors.warningBg,
        border: THEME.colors.warningBorder,
        text: THEME.colors.warningText,
      };
    case 'COMPLETED':
    case 'VERIFIED':
    case 'CLOSED':
      return {
        bg: THEME.colors.successBg,
        border: THEME.colors.successBorder,
        text: THEME.colors.successText,
      };
    case 'CANCELLED':
      return {
        bg: THEME.colors.dangerBg,
        border: THEME.colors.dangerBorder,
        text: THEME.colors.dangerText,
      };
    default:
      return {
        bg: THEME.colors.neutralBadgeBg,
        border: THEME.colors.neutralBadgeBorder,
        text: THEME.colors.neutralBadgeText,
      };
  }
}

export function getPriorityBadgeColors(priority: WorkOrderPriority): BadgeColors {
  switch (priority) {
    case 'CRITICAL':
      return {
        bg: THEME.colors.dangerBg,
        border: THEME.colors.dangerBorder,
        text: THEME.colors.dangerText,
      };
    case 'HIGH':
      return {
        bg: THEME.colors.warningBg,
        border: THEME.colors.warningBorder,
        text: THEME.colors.warningText,
      };
    case 'MEDIUM':
      return {
        bg: THEME.colors.primaryLight,
        border: THEME.colors.primaryBorder,
        text: THEME.colors.primary,
      };
    default:
      return {
        bg: THEME.colors.neutralBadgeBg,
        border: THEME.colors.neutralBadgeBorder,
        text: THEME.colors.neutralBadgeText,
      };
  }
}

export function formatSourceLabel(sourceType: WorkOrderSourceType): string {
  switch (sourceType) {
    case 'PM_OCCURRENCE':
      return 'PM';
    case 'WORK_REQUEST':
      return 'Request';
    case 'CBM_ALARM':
      return 'CBM';
    case 'PDM_PREDICTION':
      return 'PdM';
    case 'INSPECTION':
      return 'Inspection';
    case 'EMERGENCY':
      return 'Emergency';
    default:
      return 'Manual';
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
