import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';

import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { rolesApi } from '@/lib/api/roles.api';
import type { Role } from '@/types/api';

export interface DeactivateRoleDialogProps {
  role: Role | null;
  isOpen: boolean;
  onClose: () => void;
  onDeactivated: () => void;
}

export function DeactivateRoleDialog({
  role,
  isOpen,
  onClose,
  onDeactivated,
}: DeactivateRoleDialogProps) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !role) return null;

  const handleDeactivate = async () => {
    setError(null);
    setIsSubmitting(true);
    try {
      await rolesApi.deactivateRole(role.id);
      onDeactivated();
      onClose();
    } catch (err: unknown) {
      const errorObj = err as { response?: { data?: { message?: string } } };
      const msg =
        errorObj.response?.data?.message ||
        'Cannot deactivate role. Ensure all assigned users and pending invitations are removed or reassigned first.';
      setError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal isOpen={isOpen && Boolean(role)} onClose={onClose}>
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 border border-amber-500/20 shrink-0">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-foreground">
              Deactivate Custom Role
            </h3>
            <p className="text-xs font-mono text-muted-foreground">{role.name}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          aria-label="Close dialog"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {error && (
        <Alert type="error" title="Deactivation Blocked">
          {error}
        </Alert>
      )}

      <div className="rounded-lg border border-border bg-muted/20 p-3.5 space-y-2 text-xs text-muted-foreground">
        <p className="font-semibold text-foreground">Important Soft-Deactivation Policy:</p>
        <ul className="list-disc pl-4 space-y-1 text-[11px]">
          <li>This role will be marked inactive and can no longer be assigned to employees.</li>
          <li>
            Existing assignments are protected: if any active employee or pending invitation is
            associated with this role, the server will block deactivation.
          </li>
          <li>This action does not delete historical audit records.</li>
        </ul>
      </div>

      <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
        <Button type="button" variant="secondary" size="md" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="md"
          onClick={handleDeactivate}
          isLoading={isSubmitting}
        >
          Deactivate Role
        </Button>
      </div>
    </Modal>
  );
}
