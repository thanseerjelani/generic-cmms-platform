import { Check, Copy, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { InvitationOut } from '@/types/api';

export interface DevTokenAlertProps {
  invitation: InvitationOut | null;
  copied: boolean;
  onCopy: (token: string) => void;
  onDismiss: () => void;
}

export function DevTokenAlert({ invitation, copied, onCopy, onDismiss }: DevTokenAlertProps) {
  if (!invitation?.dev_raw_token) return null;

  return (
    <div className="rounded-lg border border-primary/30 bg-primary/5 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="font-mono text-xs font-bold text-primary uppercase">
          Local Development Token Generated
        </span>
        <button
          type="button"
          onClick={onDismiss}
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <p className="text-xs text-muted-foreground leading-relaxed">
        Because this deployment is in local development mode without an SMTP provider, the raw
        invitation token is provided below for immediate testing.
      </p>
      <div className="flex items-center gap-2">
        <input
          type="text"
          readOnly
          value={invitation.dev_raw_token}
          className="flex-1 rounded border border-border bg-card px-3 py-1 font-mono text-xs text-foreground select-all"
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => onCopy(invitation.dev_raw_token!)}
          leftIcon={copied ? <Check className="h-3.5 w-3.5 text-success" /> : <Copy className="h-3.5 w-3.5" />}
        >
          {copied ? 'Copied Link' : 'Copy Link'}
        </Button>
      </div>
    </div>
  );
}

