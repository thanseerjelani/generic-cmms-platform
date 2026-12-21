import type {
  WorkOrderPriority,
  WorkOrderSourceType,
  WorkOrderStatus,
  WorkOrderViewTab,
} from '../types/workOrder.types';

export const VIEW_TAB_STATUSES: Record<WorkOrderViewTab, WorkOrderStatus[] | undefined> = {
  ALL: undefined,
  ACTIVE: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'],
  COMPLETED: ['COMPLETED', 'VERIFIED'],
  HISTORY: ['CLOSED', 'CANCELLED'],
};

export function getStatusBadgeClass(status: WorkOrderStatus | string): string {
  switch (status) {
    case 'OPEN':
    case 'ASSIGNED':
    case 'IN_PROGRESS':
      return 'bg-info/10 text-info border-info/30';
    case 'ON_HOLD':
      return 'bg-warning/10 text-warning border-warning/30';
    case 'COMPLETED':
    case 'VERIFIED':
      return 'bg-success/10 text-success border-success/30';
    case 'CANCELLED':
      return 'bg-destructive/10 text-destructive border-destructive/30';
    case 'CLOSED':
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export function getPriorityBadgeClass(priority: WorkOrderPriority | string): string {
  switch (priority) {
    case 'CRITICAL':
      return 'bg-destructive/10 text-destructive border-destructive/30';
    case 'HIGH':
      return 'bg-warning/10 text-warning border-warning/30';
    case 'MEDIUM':
      return 'bg-info/10 text-info border-info/30';
    case 'LOW':
    default:
      return 'bg-muted text-muted-foreground border-border';
  }
}

export function formatSourceLabel(sourceType: WorkOrderSourceType | string): string {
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
    case 'MANUAL':
    default:
      return 'CM';
  }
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

export function isWorkOrderOverdue(
  dueAt: string | null | undefined,
  status: WorkOrderStatus | string
): boolean {
  if (!dueAt) return false;
  if (['COMPLETED', 'VERIFIED', 'CLOSED', 'CANCELLED'].includes(status)) {
    return false;
  }
  const dueMs = new Date(dueAt).getTime();
  if (Number.isNaN(dueMs)) return false;
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  return dueMs < todayStart.getTime();
}

export function formatOverdueBannerMessage(dueAt: string): string {
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) {
    return 'Overdue Work Order: This Work Order is past its scheduled due date and still pending completion.';
  }
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const dueStart = new Date(due);
  dueStart.setHours(0, 0, 0, 0);
  const diffDays = Math.max(1, Math.round((todayStart.getTime() - dueStart.getTime()) / 86400000));
  const dateLabel = due.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
  const relative = diffDays === 1 ? 'yesterday' : `${diffDays} days ago`;
  return `Overdue Work Order: Scheduled for ${dateLabel} (${relative}) and still pending completion.`;
}
