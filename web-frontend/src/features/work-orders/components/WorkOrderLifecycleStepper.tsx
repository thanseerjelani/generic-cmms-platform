import { Check, PauseCircle, XCircle } from 'lucide-react';

import { cn } from '@/lib/utils';

import type { WorkOrderStatus } from '../types/workOrder.types';

interface WorkOrderLifecycleStepperProps {
  status: WorkOrderStatus;
  requiresVerification: boolean;
}

interface StepDef {
  id: string;
  label: string;
}

export function WorkOrderLifecycleStepper({
  status,
  requiresVerification,
}: WorkOrderLifecycleStepperProps) {
  const steps: StepDef[] = requiresVerification
    ? [
        { id: 'ASSIGNED', label: 'Assigned' },
        { id: 'IN_PROGRESS', label: 'In Progress' },
        { id: 'COMPLETED', label: 'Completed' },
        { id: 'VERIFIED', label: 'Verified' },
        { id: 'CLOSED', label: 'Closed' },
      ]
    : [
        { id: 'ASSIGNED', label: 'Assigned' },
        { id: 'IN_PROGRESS', label: 'In Progress' },
        { id: 'COMPLETED', label: 'Completed' },
        { id: 'CLOSED', label: 'Closed' },
      ];

  const isOnHold = status === 'ON_HOLD';
  const isCancelled = status === 'CANCELLED';

  const getCurrentIndex = (): number => {
    if (status === 'OPEN' || status === 'ASSIGNED') return 0;
    if (status === 'IN_PROGRESS' || status === 'ON_HOLD') return 1;
    if (status === 'COMPLETED') return 2;
    if (status === 'VERIFIED') return requiresVerification ? 3 : 2;
    if (status === 'CLOSED') return steps.length - 1;
    return -1;
  };

  const activeIdx = getCurrentIndex();

  return (
    <div className="rounded-lg border border-border/80 bg-muted/25 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Workflow Progress
        </span>
        {isOnHold && (
          <span className="inline-flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-warning">
            <PauseCircle className="h-3 w-3" />
            PAUSED · ON HOLD
          </span>
        )}
        {isCancelled && (
          <span className="inline-flex items-center gap-1 rounded border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-destructive">
            <XCircle className="h-3 w-3" />
            CANCELLED
          </span>
        )}
      </div>

      <ol className="flex items-center justify-between gap-1 overflow-x-auto pb-0.5">
        {steps.map((step, idx) => {
          const isCompleted = !isCancelled && (status === 'CLOSED' ? idx <= activeIdx : idx < activeIdx);
          const isCurrent = !isCancelled && status !== 'CLOSED' && idx === activeIdx;

          return (
            <li key={step.id} className="flex min-w-0 flex-1 items-center last:flex-none">
              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={cn(
                    'flex h-6 w-6 items-center justify-center rounded-full border font-mono text-[10px] font-bold transition-colors',
                    isCompleted
                      ? 'border-success bg-success text-white'
                      : isCurrent && isOnHold
                        ? 'border-warning bg-warning/15 text-warning ring-2 ring-warning/25'
                        : isCurrent
                          ? 'border-primary bg-primary text-primary-foreground ring-2 ring-primary/25'
                          : 'border-border bg-card text-muted-foreground'
                  )}
                >
                  {isCompleted ? <Check className="h-3.5 w-3.5" /> : idx + 1}
                </span>
                <span
                  className={cn(
                    'text-xs font-medium whitespace-nowrap',
                    isCompleted
                      ? 'text-foreground'
                      : isCurrent && isOnHold
                        ? 'font-semibold text-warning'
                        : isCurrent
                          ? 'font-semibold text-primary'
                          : 'text-muted-foreground'
                  )}
                >
                  {step.label}
                </span>
              </div>

              {idx < steps.length - 1 && (
                <div
                  className={cn(
                    'mx-2 h-0.5 min-w-[20px] flex-1 rounded-full transition-colors',
                    isCompleted ? 'bg-success' : 'bg-border'
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
