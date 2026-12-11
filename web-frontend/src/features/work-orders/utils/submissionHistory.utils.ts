import type {
  WorkOrderCheckpointResponse,
  WorkOrderExecutionDetail,
  WorkOrderSubmissionSummary,
} from '../types/execution.types';

export type SubmissionMatrixViewMode = 'day' | 'month' | 'year' | 'custom';

export type SubmissionCellStatus =
  | 'complete'
  | 'partial'
  | 'missing'
  | 'breakdown'
  | 'open'
  | 'conforming'
  | 'non_conforming';

export interface SubmissionMachineRow {
  assetId: string;
  assetCode: string;
  assetName: string;
  isBreakdown: boolean;
}

export interface SubmissionCellData {
  status: SubmissionCellStatus;
  submissions: WorkOrderSubmissionSummary[];
}

export function toDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function endOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

export function daysInMonth(date: Date): number {
  return endOfMonth(date).getDate();
}

export function formatMonthLabel(date: Date): string {
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

export function formatDaySubmitted(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getDate()).padStart(2, '0');
  const mon = d.toLocaleDateString(undefined, { month: 'short' });
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}`;
}

export function submittedDateKey(iso: string): string {
  return toDateKey(new Date(iso));
}

/**
 * Today and past days can show compliance marks.
 * Future days stay open. (No 5 PM cutoff.)
 */
export function isDayClosed(dateKey: string, now = new Date()): boolean {
  return dateKey <= toDateKey(now);
}

/**
 * Admin cell status:
 * - Fully completed = every checkpoint on the asset that day is OK / true
 * - Partial = any checkpoint is no / wrong / incomplete
 * - Not submitted = expected but no submission (includes today)
 */
export function deriveCellStatus(
  submissions: WorkOrderSubmissionSummary[],
  opts: {
    isBreakdown: boolean;
    dateKey: string;
    now?: Date;
    /** When false, days with no submission stay open instead of missing. */
    expectSubmission?: boolean;
    /**
     * Per work-order quality from checkpoint responses.
     * conforming → all OK; non_conforming → any no/wrong/incomplete.
     */
    qualityByWorkOrderId?: Map<string, 'conforming' | 'non_conforming'>;
  }
): SubmissionCellStatus {
  if (opts.isBreakdown) return 'breakdown';
  if (!isDayClosed(opts.dateKey, opts.now)) return 'open';
  if (submissions.length === 0) {
    return opts.expectSubmission === false ? 'open' : 'missing';
  }

  const anyReject = submissions.some((s) => {
    const fromExec = opts.qualityByWorkOrderId?.get(s.work_order_id);
    if (fromExec) return fromExec === 'non_conforming';
    // Fallback when execution detail is not loaded yet
    return (
      s.required_checkpoints > 0 && s.required_answered < s.required_checkpoints
    );
  });
  return anyReject ? 'partial' : 'complete';
}

/**
 * Technician matrix: only Conforming / Non-conforming / open.
 * - Boolean yes → conforming
 * - Boolean no → non-conforming
 * - Numeric/text with a value → conforming
 * - Due past day with no submission → non-conforming
 */
export function deriveTechnicianCellStatus(
  submissions: WorkOrderSubmissionSummary[],
  opts: {
    dateKey: string;
    expectSubmission: boolean;
    now?: Date;
    /** Per work-order conformity from execution responses when available. */
    conformityByWorkOrderId?: Map<string, 'conforming' | 'non_conforming'>;
  }
): SubmissionCellStatus {
  if (!isDayClosed(opts.dateKey, opts.now)) return 'open';

  if (submissions.length === 0) {
    return opts.expectSubmission ? 'non_conforming' : 'open';
  }

  const flags = submissions.map((s) => {
    const fromExec = opts.conformityByWorkOrderId?.get(s.work_order_id);
    if (fromExec) return fromExec;
    const complete =
      s.required_checkpoints === 0 || s.required_answered >= s.required_checkpoints;
    return complete ? 'conforming' : 'non_conforming';
  });

  return flags.some((f) => f === 'non_conforming') ? 'non_conforming' : 'conforming';
}

export function evaluateExecutionConformity(
  detail: WorkOrderExecutionDetail
): 'conforming' | 'non_conforming' {
  const rules = detail.work_order.checklist?.checkpoint_rules_snapshot ?? [];
  const responsesByKey = new Map<string, WorkOrderCheckpointResponse>();
  for (const r of detail.responses) {
    responsesByKey.set(`${r.checklist_template_version_id}:${r.template_checkpoint_id}`, r);
  }

  if (rules.length === 0) {
    return detail.responses.length > 0 ? 'conforming' : 'non_conforming';
  }

  for (const rule of rules) {
    if (!rule.is_required) continue;
    const versionId =
      rule.checklist_template_version_id ??
      detail.work_order.checklist?.checklist_template_version_id;
    const resp = responsesByKey.get(`${versionId}:${rule.template_checkpoint_id}`);
    if (!resp) return 'non_conforming';

    if (rule.response_type === 'BOOLEAN') {
      if (resp.boolean_value === true) continue;
      return 'non_conforming'; // no or unanswered
    }
    if (rule.response_type === 'NUMERIC') {
      if (resp.numeric_value === null || resp.numeric_value === undefined) {
        return 'non_conforming';
      }
      continue; // any numeric value = tick
    }
    // TEXT
    if (!resp.text_value || !resp.text_value.trim()) return 'non_conforming';
  }

  return 'conforming';
}

export function buildMonthDayKeys(anchor: Date): string[] {
  const count = daysInMonth(anchor);
  const year = anchor.getFullYear();
  const month = anchor.getMonth();
  return Array.from({ length: count }, (_, i) =>
    toDateKey(new Date(year, month, i + 1))
  );
}

/** All calendar days for a full year (365/366 columns). */
export function buildYearDayKeys(year: number): string[] {
  const keys: string[] = [];
  const cursor = new Date(year, 0, 1);
  const end = new Date(year, 11, 31);
  while (cursor <= end) {
    keys.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

/** Month accent colors for Year view headers / jump chips (Jan–Dec). */
export const YEAR_MONTH_COLORS: readonly string[] = [
  '#2563eb', // Jan
  '#16a34a', // Feb
  '#ea580c', // Mar
  '#dc2626', // Apr
  '#9333ea', // May
  '#0891b2', // Jun
  '#db2777', // Jul
  '#92400e', // Aug
  '#1e3a8a', // Sep
  '#4f46e5', // Oct
  '#ca8a04', // Nov
  '#991b1b', // Dec
] as const;

export function monthShortLabel(monthIndex: number): string {
  return new Date(2000, monthIndex, 1).toLocaleDateString(undefined, { month: 'short' });
}

export function buildCustomDayKeys(fromKey: string, toKey: string): string[] {
  if (!fromKey || !toKey || fromKey > toKey) return [];
  const keys: string[] = [];
  const cursor = parseDateKey(fromKey);
  const end = parseDateKey(toKey);
  while (cursor <= end && keys.length < 62) {
    keys.push(toDateKey(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return keys;
}

export function indexSubmissionsByAssetDay(
  items: WorkOrderSubmissionSummary[]
): Map<string, WorkOrderSubmissionSummary[]> {
  const map = new Map<string, WorkOrderSubmissionSummary[]>();
  for (const item of items) {
    if (!item.asset_id || !item.submitted_at) continue;
    const key = `${item.asset_id}|${submittedDateKey(item.submitted_at)}`;
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return map;
}

export function cellKey(assetId: string, dateKey: string): string {
  return `${assetId}|${dateKey}`;
}

/** Earliest due date key per asset (assignment start for indication). */
export function buildActiveFromByAsset(
  dueDateKeysByAsset: Map<string, Set<string>>
): Map<string, string> {
  const out = new Map<string, string>();
  for (const [assetId, keys] of dueDateKeysByAsset) {
    let min: string | null = null;
    for (const k of keys) {
      if (min === null || k < min) min = k;
    }
    if (min) out.set(assetId, min);
  }
  return out;
}
