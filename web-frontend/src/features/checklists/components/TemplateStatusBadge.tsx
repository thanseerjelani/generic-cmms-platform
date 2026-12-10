import {
  Archive,
  CheckCircle2,
  Clock,
  FileEdit,
  Hash,
  ToggleLeft,
  Type,
} from 'lucide-react';

import type {
  ChecklistLifecycleStatus,
  CheckpointResponseType,
  TemplateVersionState,
} from '@/features/checklists/types/checklist.types';

interface VersionStateBadgeProps {
  state: TemplateVersionState;
  versionNumber?: number;
  className?: string;
}

const VERSION_STATE_CONFIG: Record<
  TemplateVersionState,
  { label: string; styles: string; icon: typeof CheckCircle2 }
> = {
  PUBLISHED: {
    label: 'Published',
    styles: 'bg-success/10 text-success border-success/30',
    icon: CheckCircle2,
  },
  DRAFT: {
    label: 'Draft',
    styles: 'bg-warning/10 text-warning border-warning/30',
    icon: FileEdit,
  },
  RETIRED: {
    label: 'Retired',
    styles: 'bg-muted text-muted-foreground border-border',
    icon: Archive,
  },
};

export function VersionStateBadge({
  state,
  versionNumber,
  className = '',
}: VersionStateBadgeProps) {
  const cfg = VERSION_STATE_CONFIG[state];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide ${cfg.styles} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{versionNumber !== undefined ? `v${versionNumber} ${cfg.label}` : cfg.label}</span>
    </span>
  );
}

interface ChecklistStatusBadgeProps {
  status: ChecklistLifecycleStatus;
  className?: string;
}

const LIFECYCLE_CONFIG: Record<
  ChecklistLifecycleStatus,
  { label: string; styles: string; icon: typeof CheckCircle2 }
> = {
  PUBLISHED: {
    label: 'Published',
    styles: 'bg-success/10 text-success border-success/30',
    icon: CheckCircle2,
  },
  PUBLISHED_WITH_DRAFT: {
    label: 'Draft Pending',
    styles: 'bg-warning/10 text-warning border-warning/30',
    icon: Clock,
  },
  DRAFT: {
    label: 'Draft',
    styles: 'bg-warning/10 text-warning border-warning/30',
    icon: FileEdit,
  },
  RETIRED: {
    label: 'Retired',
    styles: 'bg-muted text-muted-foreground border-border',
    icon: Archive,
  },
};

export function ChecklistStatusBadge({ status, className = '' }: ChecklistStatusBadgeProps) {
  const cfg = LIFECYCLE_CONFIG[status] ?? LIFECYCLE_CONFIG.DRAFT;
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${cfg.styles} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}

interface ResponseTypeBadgeProps {
  responseType: CheckpointResponseType;
  className?: string;
}

const RESPONSE_TYPE_STYLES: Record<
  CheckpointResponseType,
  { label: string; styles: string; icon: typeof ToggleLeft }
> = {
  BOOLEAN: {
    label: 'Yes/No',
    styles: 'border-info/30 bg-info/10 text-info',
    icon: ToggleLeft,
  },
  NUMERIC: {
    label: 'Number',
    styles: 'border-primary/30 bg-primary/10 text-primary',
    icon: Hash,
  },
  TEXT: {
    label: 'Text',
    styles: 'border-border bg-muted text-foreground',
    icon: Type,
  },
};

export function ResponseTypeBadge({ responseType, className = '' }: ResponseTypeBadgeProps) {
  const cfg = RESPONSE_TYPE_STYLES[responseType];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${cfg.styles} ${className}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
