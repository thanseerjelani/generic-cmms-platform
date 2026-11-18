import type { ReactNode } from 'react';
import { Check, Trash2, AlertTriangle, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useConfirmStore, type ConfirmVariant } from '@/store/confirm.store';

const VARIANT_UI: Record<
  ConfirmVariant,
  {
    iconWrap: string;
    icon: ReactNode;
    confirmVariant: 'destructive' | 'warning' | 'success';
  }
> = {
  destructive: {
    iconWrap: 'bg-destructive',
    icon: <Trash2 className="h-4 w-4 text-white" />,
    confirmVariant: 'destructive',
  },
  warning: {
    iconWrap: 'bg-warning',
    icon: <AlertTriangle className="h-4 w-4 text-white" />,
    confirmVariant: 'warning',
  },
  primary: {
    iconWrap: 'bg-success',
    icon: <Check className="h-4 w-4 text-white" />,
    confirmVariant: 'success',
  },
};

export function GlobalConfirmDialog() {
  const isOpen = useConfirmStore((s) => s.isOpen);
  const options = useConfirmStore((s) => s.options);
  const remarks = useConfirmStore((s) => s.remarks);
  const isSubmitting = useConfirmStore((s) => s.isSubmitting);
  const setRemarks = useConfirmStore((s) => s.setRemarks);
  const confirm = useConfirmStore((s) => s.confirm);
  const cancel = useConfirmStore((s) => s.cancel);

  if (!isOpen || !options) return null;

  const variant = options.variant ?? 'primary';
  const ui = VARIANT_UI[variant];
  const maxLen = options.remarksMaxLength ?? 500;

  return (
    <Modal isOpen={isOpen} onClose={cancel} className="max-w-md" data-testid="global-confirm-dialog">
      <div className="space-y-4" role="alertdialog" aria-modal="true">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`flex h-9 w-9 items-center justify-center rounded-lg ${ui.iconWrap}`}
            >
              {ui.icon}
            </div>
            <h2 className="text-base font-bold text-foreground">{options.title}</h2>
          </div>
          <button
            type="button"
            onClick={cancel}
            disabled={isSubmitting}
            className="rounded p-1 text-muted-foreground hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="text-sm text-muted-foreground">{options.message}</p>

        {options.showRemarks && (
          <div className="space-y-1.5">
            <label htmlFor="confirm-remarks" className="text-xs font-semibold text-foreground">
              {options.remarksLabel ?? 'Remarks (optional)'}
            </label>
            <div className="relative">
              <textarea
                id="confirm-remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={options.remarksPlaceholder ?? 'Enter your remarks here...'}
                rows={4}
                maxLength={maxLen}
                disabled={isSubmitting}
                className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
              <div className="pointer-events-none absolute bottom-2 right-3 text-[11px] text-muted-foreground">
                {remarks.length} / {maxLen}
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={cancel}
            disabled={isSubmitting}
          >
            {options.cancelText ?? 'Cancel'}
          </Button>
          <Button
            type="button"
            variant={ui.confirmVariant}
            size="sm"
            onClick={() => void confirm()}
            isLoading={isSubmitting}
          >
            {options.confirmText ?? 'Confirm'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
