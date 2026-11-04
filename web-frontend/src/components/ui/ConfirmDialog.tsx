import React, { useState } from 'react';
import { AlertTriangle, HelpCircle, Info } from 'lucide-react';

import { Button, type ButtonProps } from './Button';
import { Modal } from './Modal';

export type ConfirmVariant = 'destructive' | 'warning' | 'primary' | 'neutral';

export interface ConfirmDialogProps {
  /** Controls modal visibility */
  isOpen: boolean;
  /** Invoked when user cancels or clicks backdrop/ESC */
  onClose: () => void;
  /** Invoked when user confirms the action (sync or async) */
  onConfirm: () => void | Promise<void>;
  /** Title of the confirmation dialog */
  title: React.ReactNode;
  /** Description or core prompt message */
  description?: React.ReactNode;
  /** Semantic variant governing tone, borders, and button colors */
  variant?: ConfirmVariant;
  /** Optional icon displayed in header (defaults based on variant if omitted) */
  icon?: React.ReactNode;
  /** Optional rich contextual content (e.g. warning banners, impact details) */
  children?: React.ReactNode;
  /** Label for confirm button (defaults to "Confirm") */
  confirmText?: string;
  /** Label for cancel button (defaults to "Cancel") */
  cancelText?: string;
  /** Indicates ongoing async mutation (controlled) */
  isLoading?: boolean;
  /** Disables the confirm action button */
  isDisabled?: boolean;
  /** Custom confirm button variant override */
  confirmButtonVariant?: ButtonProps['variant'];
  /** Button sizing (defaults to 'sm') */
  buttonSize?: ButtonProps['size'];
  /** Custom modal container className override */
  className?: string;
  /** Test identifier */
  'data-testid'?: string;
}

const variantConfig: Record<
  ConfirmVariant,
  {
    iconColor: string;
    borderColor: string;
    defaultConfirmButtonVariant: ButtonProps['variant'];
    defaultIcon: React.ReactNode;
  }
> = {
  destructive: {
    iconColor: 'text-destructive',
    borderColor: 'border-destructive/30',
    defaultConfirmButtonVariant: 'destructive',
    defaultIcon: (
      <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
    ),
  },
  warning: {
    iconColor: 'text-warning',
    borderColor: 'border-warning/30',
    defaultConfirmButtonVariant: 'destructive',
    defaultIcon: <AlertTriangle className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />,
  },
  primary: {
    iconColor: 'text-primary',
    borderColor: 'border-border',
    defaultConfirmButtonVariant: 'primary',
    defaultIcon: <Info className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />,
  },
  neutral: {
    iconColor: 'text-foreground',
    borderColor: 'border-border',
    defaultConfirmButtonVariant: 'primary',
    defaultIcon: (
      <HelpCircle className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    ),
  },
};

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  description,
  variant = 'primary',
  icon,
  children,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  isLoading = false,
  isDisabled = false,
  confirmButtonVariant,
  buttonSize = 'sm',
  className = '',
  'data-testid': testId,
}) => {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const activeLoading = isLoading || isSubmitting;

  const config = variantConfig[variant];
  const effectiveConfirmButtonVariant =
    confirmButtonVariant ?? config.defaultConfirmButtonVariant;

  const handleClose = () => {
    if (activeLoading) return;
    onClose();
  };

  const handleConfirm = async () => {
    if (activeLoading || isDisabled) return;

    try {
      const result = onConfirm();
      if (result instanceof Promise) {
        setIsSubmitting(true);
        await result;
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      className={`${config.borderColor} ${className}`.trim()}
      data-testid={testId}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby={description ? 'confirm-dialog-description' : undefined}
        className="space-y-4"
        data-testid="confirm-dialog-content"
      >
        <div className="flex items-center gap-3">
          {icon !== undefined ? icon : config.defaultIcon}
          <h3 id="confirm-dialog-title" className="text-base font-bold text-foreground">
            {title}
          </h3>
        </div>

        {description &&
          (typeof description === 'string' ? (
            <p id="confirm-dialog-description" className="text-xs text-muted-foreground">
              {description}
            </p>
          ) : (
            <div id="confirm-dialog-description" className="text-xs text-muted-foreground space-y-1">
              {description}
            </div>
          ))}

        {children}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
          <Button
            type="button"
            variant="secondary"
            size={buttonSize}
            onClick={handleClose}
            disabled={isDisabled || activeLoading}
            data-testid="confirm-dialog-cancel"
          >
            {cancelText}
          </Button>
          <Button
            type="button"
            variant={effectiveConfirmButtonVariant}
            size={buttonSize}
            onClick={handleConfirm}
            disabled={isDisabled || activeLoading}
            isLoading={activeLoading}
            data-testid="confirm-dialog-confirm"
          >
            {confirmText}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
