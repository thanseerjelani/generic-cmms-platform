import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatQuantity } from '@/features/inventory/utils/inventory.utils';
import type { StockRequest } from '@/features/inventory/types/inventory.types';

export interface ReturnToolModalProps {
  request: StockRequest | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: { quantity: number; remarks: string }) => void;
}

export function ReturnToolModal({
  request,
  isSubmitting,
  onClose,
  onSubmit,
}: ReturnToolModalProps) {
  const remaining = request ? Number(request.remaining_quantity) : 0;
  const [quantity, setQuantity] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    setQuantity('');
    setRemarks('');
  }, [request?.id]);

  const parsed = Number(quantity);
  const exceedsRemaining = quantity.trim() !== '' && Number.isFinite(parsed) && parsed > remaining;
  const valid = Number.isFinite(parsed) && parsed > 0 && parsed <= remaining;
  const remainingLabel = formatQuantity(remaining);

  return (
    <Modal isOpen={request !== null} onClose={onClose} data-testid="return-tool-modal">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-foreground">Return Tool</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close return tool"
          className="text-lg leading-none text-muted-foreground hover:text-foreground"
        >
          ×
        </button>
      </div>
      <label className="block text-sm font-medium text-foreground" htmlFor="return-tool-name">
        Tool Name
      </label>
      <input
        id="return-tool-name"
        value={request?.material_name ?? ''}
        readOnly
        data-testid="return-tool-name"
        className="h-10 w-full rounded-md border border-input bg-muted px-3 text-sm text-muted-foreground"
      />
      <label className="block text-sm font-medium text-foreground" htmlFor="return-tool-qty">
        Return Quantity
      </label>
      <input
        id="return-tool-qty"
        type="number"
        min={1}
        step={1}
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        data-testid="return-tool-quantity"
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <p className="text-sm text-muted-foreground" data-testid="return-tool-remaining">
        Remaining quantity: {remainingLabel}. You cannot return more than this.
      </p>
      {exceedsRemaining && (
        <p className="text-sm text-destructive" data-testid="return-tool-quantity-error">
          Remaining quantity: {remainingLabel}. You cannot return more than this.
        </p>
      )}
      <label className="block text-sm font-medium text-foreground" htmlFor="return-tool-remarks">
        Remarks
      </label>
      <textarea
        id="return-tool-remarks"
        value={remarks}
        onChange={(e) => setRemarks(e.target.value)}
        placeholder="Enter remarks (optional)"
        data-testid="return-tool-remarks"
        className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={!valid}
          isLoading={isSubmitting}
          onClick={() => onSubmit({ quantity: parsed, remarks: remarks.trim() })}
          data-testid="return-tool-submit"
        >
          OK
        </Button>
      </div>
    </Modal>
  );
}
