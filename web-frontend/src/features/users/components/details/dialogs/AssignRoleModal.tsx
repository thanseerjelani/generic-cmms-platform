import React, { useEffect, useState } from 'react';
import { Shield, X } from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { Role, UserDetail } from '@/types/api';

export interface AssignRoleModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserDetail;
  assignableRoles: Role[];
  isSubmitting?: boolean;
  onSubmit: (roleCode: string) => Promise<boolean>;
}

export const AssignRoleModal: React.FC<AssignRoleModalProps> = ({
  isOpen,
  onClose,
  user,
  assignableRoles,
  isSubmitting = false,
  onSubmit,
}) => {
  const [selectedRoleCode, setSelectedRoleCode] = useState('');

  useEffect(() => {
    if (isOpen) {
      setSelectedRoleCode('');
    }
  }, [isOpen]);

  const handleAssign = async () => {
    if (!selectedRoleCode || isSubmitting) return;
    const success = await onSubmit(selectedRoleCode);
    if (success) {
      setSelectedRoleCode('');
      onClose();
    }
  };

  return (
    <Modal isOpen={isOpen} onClose={isSubmitting ? () => {} : onClose}>
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <Shield className="h-4 w-4 text-primary" />
          Assign Role to {user.full_name}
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

      <div className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Select an active role from your organization's directory to grant to this user.
        </p>

        <select
          value={selectedRoleCode}
          onChange={(e) => setSelectedRoleCode(e.target.value)}
          disabled={isSubmitting}
          className="h-10 w-full rounded-md border border-border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          data-testid="assign-role-select"
        >
          <option value="">Select Role...</option>
          {assignableRoles.map((r) => (
            <option key={r.code} value={r.code}>
              {r.name} ({r.code}) {r.is_system ? '— Built-in' : '— Custom'}
            </option>
          ))}
        </select>

        {assignableRoles.length === 0 && (
          <p className="text-xs text-warning">
            All available roles in your authority scope are already assigned to this user.
          </p>
        )}
      </div>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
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
          type="button"
          variant="primary"
          size="sm"
          onClick={handleAssign}
          disabled={!selectedRoleCode || isSubmitting}
          isLoading={isSubmitting}
        >
          Assign Role
        </Button>
      </div>
    </Modal>
  );
};

