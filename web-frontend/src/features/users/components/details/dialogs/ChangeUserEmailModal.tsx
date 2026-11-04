import React, { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Mail, Send, X } from 'lucide-react';

import { TextField } from '@/components/forms';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { emailChangeSchema, type EmailChangeFormData } from '@/lib/validation';
import type { UserDetail } from '@/types/api';

export interface ChangeUserEmailModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail;
  isSubmitting?: boolean;
  onSubmit: (formData: EmailChangeFormData) => Promise<boolean>;
}

export const ChangeUserEmailModal: React.FC<ChangeUserEmailModalProps> = ({
  isOpen,
  onClose,
  user,
  isSubmitting = false,
  onSubmit,
}) => {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EmailChangeFormData>({
    resolver: zodResolver(emailChangeSchema),
    defaultValues: { new_email: '' },
  });

  useEffect(() => {
    if (isOpen) {
      reset({ new_email: '' });
    }
  }, [isOpen, reset]);

  const handleFormSubmit = async (data: EmailChangeFormData) => {
    const success = await onSubmit(data);
    if (success) {
      reset({ new_email: '' });
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={isSubmitting ? () => {} : onClose}>
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <Mail className="h-4 w-4 text-primary" />
          Initiate Email Change
        </h3>
        <button
          type="button"
          onClick={onClose}
          disabled={isSubmitting}
          className="text-muted-foreground hover:text-foreground disabled:opacity-50"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
        <p className="text-xs text-muted-foreground">
          Initiate an official email change for <strong className="text-foreground">{user.full_name}</strong>.
          A single-use verification link will be sent to the new email address. The login identity will remain unchanged until verified.
        </p>

        <div className="rounded-lg bg-muted/20 border border-border/60 p-3 text-xs">
          <span className="text-muted-foreground font-medium">Current Login Email: </span>
          <span className="font-mono font-semibold text-foreground">{user.email}</span>
        </div>

        <TextField
          id="change-user-email"
          type="email"
          label="New Corporate Email Address"
          placeholder="name@company.com"
          required
          {...register('new_email')}
          error={errors.new_email?.message}
          disabled={isSubmitting}
        />

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            disabled={isSubmitting}
          >
            <Send className="h-3.5 w-3.5 mr-1" />
            Send Verification Link
          </Button>
        </div>
      </form>
    </Modal>
  );
};

