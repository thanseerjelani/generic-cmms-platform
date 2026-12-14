import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { MaterialListItem } from '@/features/inventory/types/inventory.types';

export interface StockRequestModalProps {
  material: MaterialListItem | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (payload: { quantity: number; purpose_of_use: string }) => void;
}

export function StockRequestModal({
  material,
  isSubmitting,
  onClose,
  onSubmit,
}: StockRequestModalProps) {
  const available = material ? Number(material.on_hand_quantity) : 0;
  const [quantity, setQuantity] = useState('1');
  const [purpose, setPurpose] = useState('');

  useEffect(() => {
    setQuantity('1');
    setPurpose('');
  }, [material?.id]);

  const parsed = Number(quantity);
  const exceedsAvailable = Number.isFinite(parsed) && parsed > available;
  const valid =
    Number.isFinite(parsed) && parsed > 0 && parsed <= available && available >= 1;
  const errorMessage = exceedsAvailable
    ? `Available quantity: ${available}. You cannot request more than this.`
    : null;

  return (
    <Modal isOpen={material !== null} onClose={onClose} data-testid="stock-request-modal">
      <label className="block text-sm font-medium text-foreground" htmlFor="stock-request-qty">
        <span className="text-destructive">*</span> Quantity
      </label>
      <input
        id="stock-request-qty"
        type="number"
        min={1}
        step={1}
        value={quantity}
        onChange={(e) => setQuantity(e.target.value)}
        data-testid="stock-request-quantity"
        aria-invalid={Boolean(errorMessage)}
        className={`h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 ${
          errorMessage
            ? 'border-destructive focus-visible:ring-destructive'
            : 'border-input focus-visible:ring-ring'
        }`}
      />
      {errorMessage && (
        <p className="text-sm text-destructive" data-testid="stock-request-quantity-error">
          {errorMessage}
        </p>
      )}
      <label className="block text-sm font-medium text-foreground" htmlFor="stock-request-purpose">
        Purpose of Use
      </label>
      <textarea
        id="stock-request-purpose"
        value={purpose}
        onChange={(e) => setPurpose(e.target.value)}
        data-testid="stock-request-purpose"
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
          onClick={() => onSubmit({ quantity: parsed, purpose_of_use: purpose.trim() })}
          data-testid="stock-request-submit"
        >
          Submit Request
        </Button>
      </div>
    </Modal>
  );
}
