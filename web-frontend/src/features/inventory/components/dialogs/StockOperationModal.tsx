/**
 * StockOperationModal — Receive, Issue, Return, and Adjust global stock modal (Stage I-6).
 * Reuses backend Stage I-3 APIs strictly; never duplicates backend stock calculations.
 */

import React, { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowDownLeft, ArrowUpRight, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  useAdjustStockMutation,
  useIssueStockMutation,
  useReceiveStockMutation,
  useReturnStockMutation,
} from '@/features/inventory/hooks/useInventoryMutations';
import {
  stockOperationFormSchema,
  type StockOperationFormValues,
} from '@/features/inventory/schemas/inventory.schemas';
import {
  extractInventoryApiError,
  formatQuantity,
} from '@/features/inventory/utils/inventory.utils';
import { toast } from '@/store/toast.store';
import type { TransactionType, UomSummary } from '@/features/inventory/types/inventory.types';

export interface StockOperationModalProps {
  isOpen: boolean;
  onClose: () => void;
  operation: TransactionType;
  materialId: string;
  materialCode: string;
  materialName: string;
  onHandQuantity: string;
  unitOfMeasure: UomSummary;
}

const OP_META: Record<
  TransactionType,
  {
    title: string;
    subtitle: string;
    submitLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  RECEIPT: {
    title: 'Receive Stock',
    subtitle: 'Increase global on-hand stock and record an immutable RECEIPT entry.',
    submitLabel: 'Confirm Receipt',
    icon: ArrowDownLeft,
  },
  ISSUE: {
    title: 'Issue Stock',
    subtitle: 'Decrease global on-hand stock. Negative balances are rejected by the server.',
    submitLabel: 'Confirm Issue',
    icon: ArrowUpRight,
  },
  RETURN: {
    title: 'Return Stock',
    subtitle: 'Return unused material to global stock. Requires a reason or reference.',
    submitLabel: 'Confirm Return',
    icon: RotateCcw,
  },
  ADJUSTMENT: {
    title: 'Adjust Stock',
    subtitle: 'Perform a controlled increase or decrease with explicit direction and reason.',
    submitLabel: 'Confirm Adjustment',
    icon: SlidersHorizontal,
  },
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ui-${crypto.randomUUID()}`;
  }
  return `ui-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const StockOperationModal: React.FC<StockOperationModalProps> = ({
  isOpen,
  onClose,
  operation,
  materialId,
  materialCode,
  materialName,
  onHandQuantity,
  unitOfMeasure,
}) => {
  const [serverError, setServerError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => generateIdempotencyKey());

  const receiveMutation = useReceiveStockMutation();
  const issueMutation = useIssueStockMutation();
  const returnMutation = useReturnStockMutation();
  const adjustMutation = useAdjustStockMutation();

  const isSubmitting =
    receiveMutation.isPending ||
    issueMutation.isPending ||
    returnMutation.isPending ||
    adjustMutation.isPending;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StockOperationFormValues>({
    resolver: zodResolver(stockOperationFormSchema),
    defaultValues: {
      operation,
      quantity: '',
      adjustment_direction: 'INCREASE',
      reason: '',
      reference_text: '',
    },
  });

  useEffect(() => {
    if (isOpen) {
      setServerError(null);
      setIdempotencyKey(generateIdempotencyKey());
      reset({
        operation,
        quantity: '',
        adjustment_direction: 'INCREASE',
        reason: '',
        reference_text: '',
      });
    }
  }, [isOpen, operation, reset]);

  const meta = OP_META[operation];
  const Icon = meta.icon;

  const onSubmit = async (values: StockOperationFormValues) => {
    setServerError(null);
    const reason = values.reason.trim() || null;
    const reference = values.reference_text.trim() || null;

    try {
      let res;
      if (operation === 'RECEIPT') {
        res = await receiveMutation.mutateAsync({
          material_id: materialId,
          quantity: values.quantity.trim(),
          reason,
          reference_text: reference,
          idempotency_key: idempotencyKey,
        });
      } else if (operation === 'ISSUE') {
        res = await issueMutation.mutateAsync({
          material_id: materialId,
          quantity: values.quantity.trim(),
          reason: values.reason.trim(),
          reference_text: reference,
          idempotency_key: idempotencyKey,
        });
      } else if (operation === 'RETURN') {
        res = await returnMutation.mutateAsync({
          material_id: materialId,
          quantity: values.quantity.trim(),
          reason,
          reference_text: reference,
          idempotency_key: idempotencyKey,
        });
      } else {
        res = await adjustMutation.mutateAsync({
          material_id: materialId,
          adjustment_direction: values.adjustment_direction,
          quantity: values.quantity.trim(),
          reason: values.reason.trim(),
          reference_text: reference,
          idempotency_key: idempotencyKey,
        });
      }
      toast.success(
        `${meta.title} posted (${res.transaction.transaction_number}). New on-hand: ${formatQuantity(
          res.stock_balance.on_hand_quantity,
          unitOfMeasure.decimal_precision
        )} ${unitOfMeasure.code}.`
      );
      onClose();
    } catch (err) {
      setServerError(extractInventoryApiError(err));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={isSubmitting ? () => undefined : onClose}
      className="max-w-lg"
      data-testid={`stock-operation-modal-${operation}`}
    >
      <div className="flex items-start justify-between border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-base font-bold text-foreground">{meta.title}</h2>
            <p className="text-xs text-muted-foreground">{meta.subtitle}</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={isSubmitting}
          onClick={onClose}
          aria-label="Close stock action modal"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex items-center justify-between rounded-md border border-border bg-muted/40 px-3 py-2 text-xs">
        <div>
          <span className="font-mono font-semibold text-primary">{materialCode}</span> ·{' '}
          <span className="font-medium text-foreground">{materialName}</span>
        </div>
        <div className="font-mono font-semibold tabular-nums text-foreground">
          Current: {formatQuantity(onHandQuantity, unitOfMeasure.decimal_precision)}{' '}
          {unitOfMeasure.code}
        </div>
      </div>

      {serverError && (
        <Alert type="error" title="Stock operation rejected">
          {serverError}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
        <input type="hidden" {...register('operation')} />

        {operation === 'ADJUSTMENT' && (
          <div className="space-y-1">
            <label htmlFor="stock-op-direction" className="block text-xs font-medium text-foreground">
              Adjustment Direction <span className="text-destructive">*</span>
            </label>
            <select
              id="stock-op-direction"
              {...register('adjustment_direction')}
              data-testid="stock-op-direction-select"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
            >
              <option value="INCREASE">Increase (+)</option>
              <option value="DECREASE">Decrease (-)</option>
            </select>
          </div>
        )}

        <div className="space-y-1">
          <label htmlFor="stock-op-qty" className="block text-xs font-medium text-foreground">
            Quantity ({unitOfMeasure.code}) <span className="text-destructive">*</span>
          </label>
          <input
            id="stock-op-qty"
            type="text"
            inputMode="decimal"
            {...register('quantity')}
            data-testid="stock-op-quantity-input"
            placeholder={unitOfMeasure.decimal_precision > 0 ? 'e.g. 2.50' : 'e.g. 5'}
            className="h-9 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground"
          />
          {errors.quantity && (
            <p className="text-xs text-destructive" data-testid="stock-op-quantity-error">
              {errors.quantity.message}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="stock-op-reason" className="block text-xs font-medium text-foreground">
            Reason{' '}
            {(operation === 'ISSUE' || operation === 'ADJUSTMENT') && (
              <span className="text-destructive">*</span>
            )}
          </label>
          <textarea
            id="stock-op-reason"
            rows={2}
            maxLength={500}
            {...register('reason')}
            data-testid="stock-op-reason-input"
            placeholder={
              operation === 'RETURN'
                ? 'Required unless a reference is provided'
                : 'Operational reason for this stock movement'
            }
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground"
          />
          {errors.reason && (
            <p className="text-xs text-destructive" data-testid="stock-op-reason-error">
              {errors.reason.message}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="stock-op-ref" className="block text-xs font-medium text-foreground">
            Reference (optional{operation === 'RETURN' ? ' if reason provided' : ''})
          </label>
          <input
            id="stock-op-ref"
            type="text"
            maxLength={120}
            {...register('reference_text')}
            data-testid="stock-op-reference-input"
            placeholder="e.g. GRN-1042, Slip-88, Cycle Count Q4"
            className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground"
          />
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" size="sm" disabled={isSubmitting} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            data-testid="stock-op-submit-btn"
          >
            {meta.submitLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
