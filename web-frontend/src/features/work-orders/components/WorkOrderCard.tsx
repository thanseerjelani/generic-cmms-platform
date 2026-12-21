import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Clock,
  User,
  Users,
  Wrench,
} from 'lucide-react';

import { cn } from '@/lib/utils';

import type { WorkOrderSummary } from '../types/workOrder.types';
import {
  formatSourceLabel,
  formatWorkOrderDueLabel,
  getPriorityBadgeClass,
  isWorkOrderOverdue,
} from '../utils/workOrderStatus';
import { WorkOrderStatusBadge } from './WorkOrderStatusBadge';

interface WorkOrderCardProps {
  workOrder: WorkOrderSummary;
  layout: 'list' | 'grid';
  onOpen: (workOrderId: string) => void;
}

function getCardLeftAccent(status: string, overdue: boolean): string {
  if (overdue) return 'border-l-destructive';
  switch (status) {
    case 'IN_PROGRESS':
      return 'border-l-info';
    case 'ON_HOLD':
      return 'border-l-warning';
    case 'COMPLETED':
    case 'VERIFIED':
      return 'border-l-success';
    case 'CLOSED':
    case 'CANCELLED':
      return 'border-l-muted-foreground/50';
    default:
      return 'border-l-primary';
  }
}

function getPriorityDotClass(priority: string): string {
  switch (priority) {
    case 'CRITICAL':
      return 'bg-destructive';
    case 'HIGH':
      return 'bg-warning';
    case 'MEDIUM':
      return 'bg-info';
    default:
      return 'bg-muted-foreground';
  }
}

export function WorkOrderCard({ workOrder: wo, layout, onOpen }: WorkOrderCardProps) {
  const overdue = isWorkOrderOverdue(wo.due_at, wo.status);
  const isTeam = wo.active_assignment?.assignee_type === 'TEAM';
  const assigneeLabel =
    wo.assignee_name ||
    (isTeam
      ? 'Team Assigned'
      : wo.active_assignment?.assignee_type === 'USER'
        ? 'Technician Assigned'
        : 'Unassigned');

  const needsApproval =
    (wo.status === 'OPEN' || wo.status === 'ASSIGNED') &&
    wo.requires_approval &&
    !wo.approved_at;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(wo.id);
    }
  };

  if (layout === 'grid') {
    return (
      <div
        tabIndex={0}
        role="button"
        onClick={() => onOpen(wo.id)}
        onKeyDown={handleKeyDown}
        className={cn(
          'group flex flex-col justify-between gap-3.5 rounded-xl border border-l-4 bg-card p-4 shadow-card transition-all cursor-pointer hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-ring',
          getCardLeftAccent(wo.status, overdue),
          overdue
            ? 'border-destructive/40 bg-destructive/[0.02] hover:border-destructive/60'
            : 'border-border hover:border-primary/40'
        )}
      >
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
              {wo.work_order_number}
            </span>
            <WorkOrderStatusBadge status={wo.status} />
          </div>

          <div className="space-y-1">
            <div className="line-clamp-2 text-sm font-semibold leading-snug text-foreground group-hover:text-primary transition-colors">
              {wo.title}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Wrench className="h-3.5 w-3.5 shrink-0 text-primary/80" />
              <span className="truncate font-medium text-foreground">
                {wo.asset_name || wo.asset_id}
              </span>
              {wo.asset_code && (
                <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {wo.asset_code}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {overdue && (
              <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-destructive">
                <AlertTriangle className="h-3 w-3" />
                OVERDUE
              </span>
            )}
            <span
              className={cn(
                'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
                getPriorityBadgeClass(wo.priority)
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', getPriorityDotClass(wo.priority))} />
              {wo.priority}
            </span>
            <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
              {formatSourceLabel(wo.source_type)} · {wo.work_type}
            </span>
            {needsApproval && (
              <span className="inline-flex items-center rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-warning">
                Approval Needed
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1.5 border-t border-border/70 pt-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5 truncate">
            {isTeam ? (
              <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            ) : (
              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            )}
            <span className="truncate">{assigneeLabel}</span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span
              className={cn(
                'inline-flex items-center gap-1 font-mono text-[11px] tabular-nums',
                overdue ? 'font-semibold text-destructive' : 'text-muted-foreground'
              )}
            >
              {overdue ? <Clock className="h-3 w-3" /> : <CalendarClock className="h-3 w-3" />}
              Due: {formatWorkOrderDueLabel(wo.due_at, wo.source_type)}
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
              View
              <ArrowRight
                className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      tabIndex={0}
      role="button"
      onClick={() => onOpen(wo.id)}
      onKeyDown={handleKeyDown}
      className={cn(
        'group flex flex-col gap-3 rounded-xl border border-l-4 bg-card p-4 shadow-card transition-all cursor-pointer hover:shadow-card-hover focus:outline-none focus:ring-2 focus:ring-ring sm:flex-row sm:items-center sm:justify-between',
        getCardLeftAccent(wo.status, overdue),
        overdue
          ? 'border-destructive/40 bg-destructive/[0.02] hover:border-destructive/60'
          : 'border-border hover:border-primary/40'
      )}
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary">
            {wo.work_order_number}
          </span>
          <WorkOrderStatusBadge status={wo.status} />
          {overdue && (
            <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
              <AlertTriangle className="h-3 w-3" />
              OVERDUE
            </span>
          )}
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-semibold',
              getPriorityBadgeClass(wo.priority)
            )}
          >
            <span className={cn('h-1.5 w-1.5 rounded-full', getPriorityDotClass(wo.priority))} />
            {wo.priority}
          </span>
          <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-[10px] font-medium text-foreground">
            {formatSourceLabel(wo.source_type)} · {wo.work_type}
          </span>
          {needsApproval && (
            <span className="inline-flex items-center rounded border border-warning/40 bg-warning/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-warning">
              Approval Needed
            </span>
          )}
        </div>

        <div className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
          {wo.title}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Wrench className="h-3.5 w-3.5 text-primary/80" />
            <strong className="font-medium text-foreground">{wo.asset_name || wo.asset_id}</strong>
            {wo.asset_code && (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
                {wo.asset_code}
              </span>
            )}
          </span>
          <span className="inline-flex items-center gap-1.5">
            {isTeam ? <Users className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
            <span>{assigneeLabel}</span>
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums',
              overdue ? 'font-semibold text-destructive' : 'text-muted-foreground'
            )}
          >
            {overdue ? <Clock className="h-3.5 w-3.5" /> : <CalendarClock className="h-3.5 w-3.5" />}
            Due: {formatWorkOrderDueLabel(wo.due_at, wo.source_type)}
          </span>
          <span className="hidden font-mono text-[11px] tabular-nums text-muted-foreground lg:inline">
            Released: {formatWorkOrderDueLabel(wo.created_at)}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1.5 rounded-lg border border-transparent px-3 py-1.5 text-xs font-semibold text-primary group-hover:border-primary/20 group-hover:bg-primary/5 transition-all">
        <span>View</span>
        <ArrowRight
          className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
          aria-hidden="true"
        />
      </div>
    </div>
  );
}
