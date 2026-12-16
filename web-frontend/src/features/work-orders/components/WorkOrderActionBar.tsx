import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Lock,
  PauseCircle,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';

import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

import { useWorkOrderActionMutation, type WorkOrderActionType } from '../hooks/useWorkOrderMutations';
import type { WorkOrderDetail } from '../types/workOrder.types';

interface WorkOrderActionBarProps {
  workOrder: WorkOrderDetail;
  permissions: string[];
  onFeedback?: (msg: string) => void;
  onError?: (msg: string) => void;
}

export function WorkOrderActionBar({
  workOrder,
  permissions,
  onFeedback,
  onError,
}: WorkOrderActionBarProps) {
  const mutation = useWorkOrderActionMutation();
  const [confirmAction, setConfirmAction] = useState<{
    action: WorkOrderActionType;
    title: string;
    description: string;
    variant: 'primary' | 'warning' | 'destructive';
  } | null>(null);
  const [reasonModal, setReasonModal] = useState<{
    action: 'hold' | 'cancel';
    title: string;
    placeholder: string;
  } | null>(null);
  const [reasonText, setReasonText] = useState('');

  const hasPerm = (code: string) => permissions.includes(code);
  const status = workOrder.status;

  const needsApproval =
    (status === 'OPEN' || status === 'ASSIGNED') &&
    workOrder.requires_approval &&
    !workOrder.approved_at;
  const canApprove =
    hasPerm('work_orders.approve') &&
    (status === 'OPEN' || status === 'ASSIGNED') &&
    !workOrder.approved_at;
  const canStart =
    hasPerm('work_orders.start') &&
    (status === 'OPEN' || status === 'ASSIGNED') &&
    !needsApproval;
  const canHold = hasPerm('work_orders.start') && status === 'IN_PROGRESS';
  const canResume = hasPerm('work_orders.start') && status === 'ON_HOLD';
  const canComplete = hasPerm('work_orders.complete') && status === 'IN_PROGRESS';
  const canVerify =
    hasPerm('work_orders.verify') && status === 'COMPLETED' && workOrder.requires_verification;
  const canClose =
    hasPerm('work_orders.close') &&
    (status === 'VERIFIED' || (status === 'COMPLETED' && !workOrder.requires_verification));
  const canCancel =
    hasPerm('work_orders.cancel') &&
    (status === 'OPEN' || status === 'ASSIGNED' || status === 'IN_PROGRESS' || status === 'ON_HOLD');

  const execute = async (action: WorkOrderActionType, reasonOrNotes?: string) => {
    try {
      const updated = await mutation.mutateAsync({
        workOrderId: workOrder.id,
        action,
        reasonOrNotes,
      });
      onFeedback?.(`Work Order ${updated.work_order_number} transitioned to ${updated.status}.`);
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data
        ?.detail;
      onError?.(typeof detail === 'string' ? detail : 'Work Order action failed.');
    }
  };

  if (
    !canApprove &&
    !canStart &&
    !needsApproval &&
    !canHold &&
    !canResume &&
    !canComplete &&
    !canVerify &&
    !canClose &&
    !canCancel
  ) {
    return null;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {needsApproval && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/30 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
            Approval needed before starting
          </span>
        )}
        {canApprove && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            isLoading={mutation.isPending}
            onClick={() =>
              setConfirmAction({
                action: 'approve',
                title: 'Approve Work Order',
                description: `Approve ${workOrder.work_order_number}?`,
                variant: 'primary',
              })
            }
          >
            <Check className="mr-1.5 h-3.5 w-3.5" />
            Approve
          </Button>
        )}
        {canStart && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={mutation.isPending}
            onClick={() => void execute('start')}
          >
            <Play className="mr-1.5 h-3.5 w-3.5" />
            Start
          </Button>
        )}
        {canResume && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={mutation.isPending}
            onClick={() => void execute('resume')}
          >
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            Resume
          </Button>
        )}
        {canHold && (
          <Button
            type="button"
            size="sm"
            variant="warning"
            isLoading={mutation.isPending}
            onClick={() => {
              setReasonText('');
              setReasonModal({
                action: 'hold',
                title: 'Place Work Order On Hold',
                placeholder: 'Enter hold reason (required)...',
              });
            }}
          >
            <PauseCircle className="mr-1.5 h-3.5 w-3.5" />
            Hold
          </Button>
        )}
        {canComplete && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={mutation.isPending}
            onClick={() =>
              setConfirmAction({
                action: 'complete',
                title: 'Complete Work Order',
                description: `Mark ${workOrder.work_order_number} as COMPLETED?`,
                variant: 'primary',
              })
            }
          >
            <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
            Complete
          </Button>
        )}
        {canVerify && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={mutation.isPending}
            onClick={() =>
              setConfirmAction({
                action: 'verify',
                title: 'Verify Work Order',
                description: `Verify ${workOrder.work_order_number}? This advances PM recurrence if PM-origin.`,
                variant: 'primary',
              })
            }
          >
            <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
            Verify
          </Button>
        )}
        {canClose && (
          <Button
            type="button"
            size="sm"
            variant="primary"
            isLoading={mutation.isPending}
            onClick={() =>
              setConfirmAction({
                action: 'close',
                title: 'Close Work Order',
                description: `Close ${workOrder.work_order_number}? Closed records become terminal history.`,
                variant: 'warning',
              })
            }
          >
            <Lock className="mr-1.5 h-3.5 w-3.5" />
            Close
          </Button>
        )}
        {canCancel && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            isLoading={mutation.isPending}
            onClick={() => {
              setReasonText('');
              setReasonModal({
                action: 'cancel',
                title: 'Cancel Work Order',
                placeholder: 'Enter cancellation reason (required)...',
              });
            }}
          >
            <XCircle className="mr-1.5 h-3.5 w-3.5" />
            Cancel
          </Button>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={confirmAction?.title ?? ''}
        description={confirmAction?.description ?? ''}
        variant={confirmAction?.variant ?? 'primary'}
        confirmText="Confirm"
        onConfirm={async () => {
          if (!confirmAction) return;
          const act = confirmAction.action;
          setConfirmAction(null);
          await execute(act);
        }}
      />

      <Modal
        isOpen={Boolean(reasonModal)}
        onClose={() => setReasonModal(null)}
        className="max-w-md"
      >
        <div className="space-y-3 p-4">
          <h3 className="text-sm font-semibold text-foreground">{reasonModal?.title ?? ''}</h3>
          <textarea
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder={reasonModal?.placeholder}
            rows={3}
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => setReasonModal(null)}>
              Back
            </Button>
            <Button
              type="button"
              size="sm"
              variant={reasonModal?.action === 'cancel' ? 'destructive' : 'warning'}
              disabled={!reasonText.trim() || mutation.isPending}
              isLoading={mutation.isPending}
              onClick={async () => {
                if (!reasonModal || !reasonText.trim()) return;
                const act = reasonModal.action;
                const txt = reasonText.trim();
                setReasonModal(null);
                await execute(act, txt);
              }}
            >
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
