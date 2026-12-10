import { Camera, CheckSquare, FileText, Layers, Video } from 'lucide-react';

import type { WorkOrderChecklist } from '../types/workOrder.types';

interface WorkOrderChecklistSnapshotPanelProps {
  checklist: WorkOrderChecklist | null;
}

export function WorkOrderChecklistSnapshotPanel({
  checklist,
}: WorkOrderChecklistSnapshotPanelProps) {
  if (!checklist) {
    return (
      <section className="rounded-lg border border-border bg-card p-4 shadow-card">
        <h2 className="font-display text-sm font-semibold text-foreground">
          Checklist & Checkpoint Snapshot
        </h2>
        <p className="mt-2 text-xs text-muted-foreground">
          No checklist snapshot is attached to this Work Order.
        </p>
      </section>
    );
  }

  const sources = checklist.checklist_sources_snapshot;
  const rules = [...checklist.checkpoint_rules_snapshot].sort(
    (a, b) => a.display_order - b.display_order
  );

  return (
    <section className="rounded-lg border border-border bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <CheckSquare className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-semibold text-foreground">
            Checklist & Checkpoint Snapshot
          </h2>
          {checklist.is_multi_checklist && (
            <span className="inline-flex items-center gap-1 rounded border border-info/30 bg-info/10 px-2 py-0.5 font-mono text-[11px] font-medium text-info">
              <Layers className="h-3 w-3" />
              Multi-Checklist ({sources.length} sources)
            </span>
          )}
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          {rules.length} checkpoint(s)
        </span>
      </div>

      {/* Authoritative Checklist Sources Snapshot */}
      <div className="border-b border-border bg-muted/30 px-4 py-3">
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Source Checklists (Immutable Snapshot)
        </div>
        <div className="flex flex-wrap gap-2">
          {sources.map((src) => (
            <div
              key={src.checklist_template_version_id}
              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs"
            >
              <span className="font-mono font-semibold text-foreground">
                {src.checklist_template_code}
              </span>
              <span className="text-foreground">{src.checklist_template_name}</span>
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                v{src.checklist_version_number}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Checkpoint Snapshot Table (Read-Only) */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-border bg-muted/50 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-medium">#</th>
              <th className="px-4 py-2.5 font-medium">Code</th>
              <th className="px-4 py-2.5 font-medium">Checkpoint</th>
              <th className="px-4 py-2.5 font-medium">Source Checklist</th>
              <th className="px-4 py-2.5 font-medium">Type</th>
              <th className="px-4 py-2.5 font-medium">Frequency</th>
              <th className="px-4 py-2.5 font-medium">Evidence Policy</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rules.map((cp, idx) => (
              <tr
                key={`${cp.checklist_template_version_id ?? 'v'}-${cp.template_checkpoint_id}-${idx}`}
                className="hover:bg-muted/30"
              >
                <td className="px-4 py-2.5 font-mono tabular-nums text-muted-foreground">
                  {cp.display_order}
                </td>
                <td className="px-4 py-2.5 font-mono font-medium text-foreground">
                  {cp.checkpoint_code}
                </td>
                <td className="px-4 py-2.5">
                  <div className="font-medium text-foreground">{cp.prompt}</div>
                  {cp.is_required && (
                    <span className="mt-0.5 inline-block rounded border border-warning/30 bg-warning/10 px-1.5 py-0.5 font-mono text-[10px] text-warning">
                      COMPULSORY
                    </span>
                  )}
                </td>
                <td className="px-4 py-2.5">
                  <div className="text-foreground">
                    {cp.checklist_template_name || checklist.template_name_snapshot}
                  </div>
                  <div className="font-mono text-[11px] text-muted-foreground">
                    {cp.checklist_template_code || checklist.template_code_snapshot} · v
                    {cp.checklist_version_number ?? checklist.version_number_snapshot}
                  </div>
                </td>
                <td className="px-4 py-2.5 font-mono text-muted-foreground">{cp.response_type}</td>
                <td className="px-4 py-2.5 font-mono tabular-nums text-muted-foreground">
                  {cp.interval_value && cp.interval_unit
                    ? `Every ${cp.interval_value} ${cp.interval_unit}`
                    : '—'}
                </td>
                <td className="px-4 py-2.5">
                  <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                    {cp.photo_evidence_policy && cp.photo_evidence_policy !== 'DISABLED' && (
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                        <Camera className="h-3 w-3" /> {cp.photo_evidence_policy}
                      </span>
                    )}
                    {cp.video_evidence_policy && cp.video_evidence_policy !== 'DISABLED' && (
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                        <Video className="h-3 w-3" /> {cp.video_evidence_policy}
                      </span>
                    )}
                    {cp.document_evidence_policy && cp.document_evidence_policy !== 'DISABLED' && (
                      <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-1.5 py-0.5 text-foreground">
                        <FileText className="h-3 w-3" /> {cp.document_evidence_policy}
                      </span>
                    )}
                    {(!cp.photo_evidence_policy || cp.photo_evidence_policy === 'DISABLED') &&
                      (!cp.video_evidence_policy || cp.video_evidence_policy === 'DISABLED') &&
                      (!cp.document_evidence_policy ||
                        cp.document_evidence_policy === 'DISABLED') && (
                        <span className="text-muted-foreground">None</span>
                      )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
