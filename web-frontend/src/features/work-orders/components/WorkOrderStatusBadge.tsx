import {
  CheckCircle2,
  CircleDot,
  Clock,
  PauseCircle,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import type { WorkOrderStatus } from '../types/workOrder.types';
import { getStatusBadgeClass } from '../utils/workOrderStatus';

interface WorkOrderStatusBadgeProps {
  status: WorkOrderStatus | string;
  className?: string;
}

function renderStatusIcon(status: string) {
  switch (status) {
    case 'COMPLETED':
    case 'CLOSED':
      return <CheckCircle2 className="h-3 w-3 shrink-0" />;
    case 'VERIFIED':
      return <ShieldCheck className="h-3 w-3 shrink-0" />;
    case 'ON_HOLD':
      return <PauseCircle className="h-3 w-3 shrink-0" />;
    case 'CANCELLED':
      return <XCircle className="h-3 w-3 shrink-0" />;
    case 'IN_PROGRESS':
      return <Clock className="h-3 w-3 shrink-0" />;
    default:
      return <CircleDot className="h-3 w-3 shrink-0" />;
  }
}

export function WorkOrderStatusBadge({ status, className }: WorkOrderStatusBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-medium uppercase tracking-wide',
        getStatusBadgeClass(status),
        className
      )}
    >
      {renderStatusIcon(status)}
      <span>{status}</span>
    </span>
  );
}
