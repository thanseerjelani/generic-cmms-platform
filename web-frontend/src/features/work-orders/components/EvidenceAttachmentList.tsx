import {
  Camera,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  Play,
  Trash2,
} from 'lucide-react';

import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

import type { WorkOrderCheckpointEvidence } from '../types/execution.types';
import {
  formatEvidenceSize,
  getEvidenceExtensionLabel,
  getEvidencePreviewKind,
  resolveEvidenceMimeType,
} from '../utils/evidenceMedia';

interface EvidenceAttachmentListProps {
  evidence: WorkOrderCheckpointEvidence[];
  onView: (item: WorkOrderCheckpointEvidence) => void;
  onDownload: (item: WorkOrderCheckpointEvidence) => void;
  downloadingId?: string | null;
  isEditable?: boolean;
  isDeleting?: boolean;
  onDelete?: (evidenceId: string) => void;
  layout?: 'compact' | 'gallery';
}

function getCategoryStyles(item: WorkOrderCheckpointEvidence) {
  const mime = resolveEvidenceMimeType(item);
  const kind = getEvidencePreviewKind(mime, item.file_name, item.evidence_type);
  const ext = getEvidenceExtensionLabel(item.file_name);

  if (kind === 'image') {
    return {
      ext,
      kind,
      tileClass: 'border-info/30 bg-info/10 text-info',
      badgeClass: 'border-info/30 bg-info/10 text-info',
      icon: <Camera className="h-4 w-4 text-info" />,
    };
  }
  if (kind === 'video') {
    return {
      ext,
      kind,
      tileClass: 'border-warning/30 bg-warning/10 text-warning',
      badgeClass: 'border-warning/30 bg-warning/10 text-warning',
      icon: <Film className="h-4 w-4 text-warning" />,
    };
  }
  if (kind === 'xlsx') {
    return {
      ext,
      kind,
      tileClass: 'border-success/30 bg-success/10 text-success',
      badgeClass: 'border-success/30 bg-success/10 text-success',
      icon: <FileSpreadsheet className="h-4 w-4 text-success" />,
    };
  }
  return {
    ext,
    kind,
    tileClass: 'border-primary/30 bg-primary/10 text-primary',
    badgeClass: 'border-primary/30 bg-primary/10 text-primary',
    icon: <FileText className="h-4 w-4 text-primary" />,
  };
}

export function EvidenceAttachmentList({
  evidence,
  onView,
  onDownload,
  downloadingId = null,
  isEditable = false,
  isDeleting = false,
  onDelete,
  layout = 'compact',
}: EvidenceAttachmentListProps) {
  if (evidence.length === 0) return null;

  return (
    <div
      className={cn(
        layout === 'gallery'
          ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3'
          : 'grid grid-cols-1 gap-2 sm:grid-cols-2'
      )}
    >
      {evidence.map((ev) => {
        const meta = getCategoryStyles(ev);
        const isDownloading = downloadingId === ev.id;

        return (
          <div
            key={ev.id}
            className="group flex items-center justify-between gap-2.5 rounded-lg border border-border bg-card p-2.5 shadow-card transition-all hover:border-primary/40 hover:shadow-card-hover"
          >
            {/* Clickable Media Preview Trigger */}
            <button
              type="button"
              onClick={() => onView(ev)}
              aria-label={`View ${ev.file_name}`}
              className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus:outline-none"
            >
              <div
                className={cn(
                  'relative flex h-10 w-10 shrink-0 items-center justify-center rounded-md border transition-transform group-hover:scale-105',
                  meta.tileClass
                )}
              >
                {meta.kind === 'video' ? (
                  <>
                    <Film className="h-4 w-4" />
                    <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm">
                      <Play className="h-2.5 w-2.5 fill-current" />
                    </span>
                  </>
                ) : (
                  meta.icon
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-foreground group-hover:text-primary transition-colors">
                    {ev.file_name}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                  <span
                    className={cn(
                      'inline-flex rounded border px-1 py-0.25 text-[9px] font-semibold leading-none',
                      meta.badgeClass
                    )}
                  >
                    {meta.ext}
                  </span>
                  <span>{formatEvidenceSize(ev.file_size_bytes)}</span>
                </div>
              </div>
            </button>

            {/* Dual Action Controls: In-App View + Download (+ optional Delete) */}
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onView(ev)}
                aria-label={`Preview ${ev.file_name}`}
                className="h-7 px-2 text-[11px]"
                title="View inside app"
              >
                <Eye className="h-3.5 w-3.5 sm:mr-1" />
                <span className="hidden sm:inline">View</span>
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                isLoading={isDownloading}
                onClick={() => onDownload(ev)}
                aria-label={`Download ${ev.file_name}`}
                className="h-7 px-2 text-[11px]"
                title={`Download ${ev.file_name}`}
              >
                <Download className="h-3.5 w-3.5" />
              </Button>
              {isEditable && onDelete && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isDeleting}
                  onClick={() => onDelete(ev.id)}
                  aria-label={`Remove ${ev.file_name}`}
                  className="h-7 px-2 text-[11px] text-destructive hover:bg-destructive/10"
                  title="Remove attachment"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
