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
