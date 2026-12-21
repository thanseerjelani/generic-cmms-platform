/**
 * Assets × days submission compliance matrix for Submission History.
 * Year view shows the full calendar year with color-coded months and jump chips.
 * Technician mode: Conforming / Non-conforming only (yes→tick, no→X; numeric answered→tick).
 * Admin: Not submitted only from asset assignment start (no today-after-5PM rule).
 */

import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleX,
  Download,
  RefreshCw,
  Search,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/Button';
import { Tooltip } from '@/components/ui/Tooltip';

import type { WorkOrderSubmissionSummary } from '../types/execution.types';
import {
  buildActiveFromByAsset,
  buildCustomDayKeys,
  buildMonthDayKeys,
  buildYearDayKeys,
  cellKey,
  deriveCellStatus,
  deriveTechnicianCellStatus,
  formatMonthLabel,
  indexSubmissionsByAssetDay,
  monthShortLabel,
  parseDateKey,
  toDateKey,
  YEAR_MONTH_COLORS,
  type SubmissionCellStatus,
  type SubmissionMachineRow,
  type SubmissionMatrixViewMode,
} from '../utils/submissionHistory.utils';

export interface SubmissionHistoryMatrixProps {
  viewMode: SubmissionMatrixViewMode;
  onViewModeChange: (mode: SubmissionMatrixViewMode) => void;
  anchorDate: Date;
  onAnchorDateChange: (date: Date) => void;
  customFrom: string;
  customTo: string;
  onCustomFromChange: (value: string) => void;
  onCustomToChange: (value: string) => void;
  machines: SubmissionMachineRow[];
  submissions: WorkOrderSubmissionSummary[];
  /**
   * Asset → date keys where a PM occurrence is due.
   * Used with active-from logic so Not submitted starts only after assignment.
   */
  dueDateKeysByAsset?: Map<string, Set<string>>;
  /** Organization working days (ISO weekdays 1=Mon..7=Sun). Defaults to Mon-Fri. */
  workingDays?: number[];
  /**
   * Technician: Conforming / Non-conforming only (no partial / breakdown).
   * Admin: full compliance legend.
   */
  technicianMode?: boolean;
  /** Per work-order yes/no/numeric quality (tech conforming + admin complete/partial). */
  conformityByWorkOrderId?: Map<string, 'conforming' | 'non_conforming'>;
  isLoading?: boolean;
  isFetching?: boolean;
  onRefresh: () => void;
  onDownloadPdf: () => void;
  onCellClick: (payload: {
    machine: SubmissionMachineRow;
    dateKey: string;
    status: SubmissionCellStatus;
    submissions: WorkOrderSubmissionSummary[];
  }) => void;
}

const ADMIN_STATUS_META: Record<
  Exclude<SubmissionCellStatus, 'conforming' | 'non_conforming'>,
  { label: string; className: string; Icon: typeof CheckCircle2 }
> = {
  complete: {
    label: 'Fully completed (all checkpoints OK)',
    className: 'text-emerald-600',
    Icon: CheckCircle2,
  },
  partial: {
    label: 'Partial (any checkpoint no / wrong)',
    className: 'text-amber-500',
    Icon: CircleAlert,
  },
  missing: {
    label: 'Not submitted (today / past day)',
    className: 'text-red-500',
    Icon: CircleX,
  },
  breakdown: {
    label: 'Asset breakdown (not counted)',
    className: 'text-slate-400 dark:text-slate-500',
    Icon: Ban,
  },
  open: {
    label: 'Future / shift still open',
    className: 'text-slate-400 dark:text-slate-500',
    Icon: Square,
  },
};

const TECH_STATUS_META: Record<
  'conforming' | 'non_conforming',
  { label: string; className: string; Icon: typeof CheckCircle2 }
> = {
  conforming: {
    label: 'Conforming',
    className: 'text-emerald-600',
    Icon: CheckCircle2,
  },
  non_conforming: {
    label: 'Non-conforming',
    className: 'text-red-500',
    Icon: CircleX,
  },
};

function statusLabel(
  status: SubmissionCellStatus,
  technicianMode: boolean
): string {
  if (technicianMode) {
    if (status === 'conforming') return TECH_STATUS_META.conforming.label;
    if (status === 'non_conforming') return TECH_STATUS_META.non_conforming.label;
    return 'Future / day still open';
  }
  if (status === 'conforming') return ADMIN_STATUS_META.complete.label;
  if (status === 'non_conforming') return ADMIN_STATUS_META.missing.label;
  return ADMIN_STATUS_META[status].label;
}

function StatusIcon({
  status,
  technicianMode,
}: {
  status: SubmissionCellStatus;
  technicianMode: boolean;
}) {
  if (status === 'open') {
    return (
      <span className="inline-block h-3.5 w-3.5 rounded-sm border border-border bg-muted/60 dark:bg-muted/40" />
    );
  }

  if (technicianMode) {
    if (status === 'conforming') {
      const { Icon, className } = TECH_STATUS_META.conforming;
      return <Icon className={`h-4 w-4 ${className}`} strokeWidth={2.25} aria-hidden="true" />;
    }
    const { Icon, className } = TECH_STATUS_META.non_conforming;
    return <Icon className={`h-4 w-4 ${className}`} strokeWidth={2.25} aria-hidden="true" />;
  }

  const mapped: Exclude<SubmissionCellStatus, 'conforming' | 'non_conforming'> =
    status === 'conforming'
      ? 'complete'
      : status === 'non_conforming'
        ? 'missing'
        : status;
  const meta = ADMIN_STATUS_META[mapped];
  const Icon = meta.Icon;
  return <Icon className={`h-4 w-4 ${meta.className}`} strokeWidth={2.25} aria-hidden="true" />;
}

function AssetFilterDropdown({
  machines,
  value,
  onChange,
}: {
  machines: SubmissionMachineRow[];
  value: string[];
  onChange: (assetIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(
    null
  );
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedSet = useMemo(() => new Set(value), [value]);

  const updateMenuPos = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const width = Math.max(rect.width, 288);
    let left = rect.left;
    if (left + width > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - width - 8);
    }
    setMenuPos({
      top: rect.bottom + 4,
      left,
      width,
    });
  };

  useEffect(() => {
    if (!open) return;
    updateMenuPos();
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onReposition = () => updateMenuPos();
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setQuery('');
      requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      setMenuPos(null);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return machines;
    return machines.filter(
      (m) =>
        m.assetName.toLowerCase().includes(q) ||
        m.assetCode.toLowerCase().includes(q)
    );
  }, [machines, query]);

  const triggerLabel =
    value.length === 0
      ? 'All assets'
      : value.length === 1
        ? machines.find((m) => m.assetId === value[0])?.assetName ||
          machines.find((m) => m.assetId === value[0])?.assetCode ||
          '1 asset'
        : `${value.length} assets`;

  const toggle = (assetId: string) => {
    if (selectedSet.has(assetId)) {
      onChange(value.filter((id) => id !== assetId));
    } else {
      onChange([...value, assetId]);
    }
  };

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            data-testid="asset-filter-menu"
            className="fixed z-[1000] overflow-hidden rounded-md border border-border bg-card shadow-lg origin-top animate-dropdown-in"
            style={{
              top: menuPos.top,
              left: menuPos.left,
              width: menuPos.width,
            }}
          >
            <div className="flex items-center gap-2 border-b border-border px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search asset..."
                aria-label="Search assets"
                className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
            </div>
            <ul
              role="listbox"
              aria-multiselectable="true"
              className="max-h-56 overflow-auto py-1"
              aria-label="Assets"
            >
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={value.length === 0}
                  onClick={() => onChange([])}
                  className={`flex w-full px-3 py-1.5 text-left text-xs transition-colors hover:bg-muted ${
                    value.length === 0
                      ? 'bg-primary/10 font-semibold text-primary'
                      : 'text-foreground'
                  }`}
                >
                  All assets
                </button>
              </li>
              {filtered.length === 0 ? (
                <li className="px-3 py-2 text-xs text-muted-foreground">No assets found</li>
              ) : (
                filtered.map((m) => {
                  const label = m.assetName || m.assetCode;
                  const selectedRow = selectedSet.has(m.assetId);
                  return (
                    <li key={m.assetId}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={selectedRow}
                        onClick={() => toggle(m.assetId)}
                        className={`flex w-full items-start gap-2 px-3 py-1.5 text-left transition-colors hover:bg-muted ${
                          selectedRow ? 'bg-primary/10' : ''
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border ${
                            selectedRow
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background'
                          }`}
                          aria-hidden="true"
                        >
                          {selectedRow ? (
                            <CheckCircle2 className="h-2.5 w-2.5" strokeWidth={3} />
                          ) : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block truncate text-xs ${
                              selectedRow ? 'font-semibold text-primary' : 'text-foreground'
                            }`}
                          >
                            {label}
                          </span>
                          {m.assetCode && m.assetName && m.assetCode !== m.assetName ? (
                            <span className="block truncate font-mono text-[10px] text-muted-foreground">
                              {m.assetCode}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={rootRef} className="relative" data-testid="asset-filter">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Filter by asset"
        className="inline-flex h-8 min-w-[11rem] max-w-[16rem] items-center justify-between gap-2 rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted"
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </button>
      {menu}
    </div>
  );
}

export function SubmissionHistoryMatrix({
  viewMode,
  onViewModeChange,
  anchorDate,
  onAnchorDateChange,
  customFrom,
  customTo,
  onCustomFromChange,
  onCustomToChange,
  machines,
  submissions,
  dueDateKeysByAsset,
  workingDays,
  technicianMode = false,
  conformityByWorkOrderId,
  isLoading = false,
  isFetching = false,
  onRefresh,
  onDownloadPdf,
  onCellClick,
}: SubmissionHistoryMatrixProps) {
  const now = useMemo(() => new Date(), []);
  const todayKey = toDateKey(now);
  const workingDaysSet = useMemo(
    () => new Set(workingDays && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5]),
    [workingDays]
  );
  const isOffDay = (dateKey: string): boolean => {
    const d = parseDateKey(dateKey);
    const isoWeekday = d.getDay() === 0 ? 7 : d.getDay();
    return !workingDaysSet.has(isoWeekday);
  };
  const indexed = indexSubmissionsByAssetDay(submissions);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const monthAnchorRefs = useRef<Record<number, HTMLTableCellElement | null>>({});
  const [machineFilterIds, setMachineFilterIds] = useState<string[]>([]);

  const activeFromByAsset = useMemo(
    () => buildActiveFromByAsset(dueDateKeysByAsset ?? new Map()),
    [dueDateKeysByAsset]
  );

  const visibleMachines = useMemo(() => {
    if (machineFilterIds.length === 0) return machines;
    const selected = new Set(machineFilterIds);
    return machines.filter((m) => selected.has(m.assetId));
  }, [machines, machineFilterIds]);

  // Drop stale selections if machines leave the current period list.
  useEffect(() => {
    if (machineFilterIds.length === 0) return;
    const valid = new Set(machines.map((m) => m.assetId));
    const next = machineFilterIds.filter((id) => valid.has(id));
    if (next.length !== machineFilterIds.length) setMachineFilterIds(next);
  }, [machines, machineFilterIds]);

  const isFilterDirty = useMemo(() => {
    const monthDrift =
      viewMode === 'month' &&
      (anchorDate.getFullYear() !== now.getFullYear() ||
        anchorDate.getMonth() !== now.getMonth());
    return (
      viewMode !== 'month' ||
      Boolean(customFrom) ||
      Boolean(customTo) ||
      machineFilterIds.length > 0 ||
      monthDrift
    );
  }, [
    viewMode,
    customFrom,
    customTo,
    machineFilterIds.length,
    anchorDate,
    now,
  ]);

  const handleClearFilters = () => {
    onViewModeChange('month');
    onAnchorDateChange(new Date());
    onCustomFromChange('');
    onCustomToChange('');
    setMachineFilterIds([]);
  };

  const dayKeys = useMemo(() => {
    if (viewMode === 'day') return [toDateKey(anchorDate)];
    if (viewMode === 'custom') return buildCustomDayKeys(customFrom, customTo);
    if (viewMode === 'year') return buildYearDayKeys(anchorDate.getFullYear());
    return buildMonthDayKeys(anchorDate);
  }, [viewMode, anchorDate, customFrom, customTo]);

  const periodLabel =
    viewMode === 'day'
      ? anchorDate.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      : viewMode === 'year'
        ? String(anchorDate.getFullYear())
        : viewMode === 'custom'
          ? customFrom && customTo
            ? `${customFrom} → ${customTo}`
            : 'Select range'
          : formatMonthLabel(anchorDate);

  const shiftPeriod = (delta: number) => {
    const next = new Date(anchorDate);
    if (viewMode === 'day') next.setDate(next.getDate() + delta);
    else if (viewMode === 'year') next.setFullYear(next.getFullYear() + delta);
    else next.setMonth(next.getMonth() + delta);
    onAnchorDateChange(next);
  };

  const scrollToMonth = (monthIndex: number) => {
    const cell = monthAnchorRefs.current[monthIndex];
    const scroller = scrollRef.current;
    if (!cell || !scroller) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const stickyOffset = 12 + 200; // SI + Assets sticky columns approx
    scroller.scrollTo({
      left: scroller.scrollLeft + (cellRect.left - scrollerRect.left) - stickyOffset,
      behavior: 'smooth',
    });
  };

  const resolveCell = (machine: SubmissionMachineRow, dateKey: string) => {
    const list = indexed.get(cellKey(machine.assetId, dateKey)) ?? [];
    if (isOffDay(dateKey) && list.length === 0) {
      return { status: 'open' as const, submissions: list };
    }
    const dueKeys = dueDateKeysByAsset?.get(machine.assetId);
    const dueOnDay = Boolean(dueKeys?.has(dateKey));
    const activeFrom = activeFromByAsset.get(machine.assetId);
    // Due day with no same-day submission stays Not submitted, even if work is filed later.
    const expectSubmission = dueKeys && dueKeys.size > 0
      ? dueOnDay
      : list.length > 0 || Boolean(activeFrom && dateKey >= activeFrom);

    if (technicianMode) {
      const status = deriveTechnicianCellStatus(list, {
        dateKey,
        expectSubmission,
        conformityByWorkOrderId,
      });
      return { status, submissions: list };
    }

    const status = deriveCellStatus(list, {
      isBreakdown: machine.isBreakdown,
      dateKey,
      expectSubmission,
      qualityByWorkOrderId: conformityByWorkOrderId,
    });
    return { status, submissions: list };
  };

  const headerBgForDay = (dateKey: string): string => {
    if (viewMode === 'year') {
      const month = parseDateKey(dateKey).getMonth();
      return YEAR_MONTH_COLORS[month] ?? '#1e3a8a';
    }
    if (dateKey === todayKey) return '#172554';
    if (isOffDay(dateKey)) return '#475569';
    return '#1e3a8a';
  };

  const columnLabel = (key: string, index: number): string => {
    if (viewMode === 'day') return String(parseDateKey(key).getDate());
    if (viewMode === 'custom') {
      const d = parseDateKey(key);
      return `${d.getDate()}/${d.getMonth() + 1}`;
    }
    if (viewMode === 'year') {
      return String(parseDateKey(key).getDate());
    }
    return String(index + 1);
  };

  const legendEntries = technicianMode
    ? (Object.keys(TECH_STATUS_META) as Array<'conforming' | 'non_conforming'>).map(
        (status) => ({
          status: status as SubmissionCellStatus,
          label: TECH_STATUS_META[status].label,
        })
      )
    : (Object.keys(ADMIN_STATUS_META) as Array<keyof typeof ADMIN_STATUS_META>).map(
        (status) => ({
          status: status as SubmissionCellStatus,
          label: ADMIN_STATUS_META[status].label,
        })
      );

  return (
    <div
      className="rounded-xl border border-border bg-card shadow-card"
      data-testid="submission-history-matrix"
    >
      {/* Header: legend row, then controls row (matches reference layout) */}
      <div className="relative z-30 flex flex-col gap-2.5 border-b border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-muted-foreground">
          {legendEntries.map(({ status, label }) => (
            <span key={status} className="inline-flex items-center gap-1.5">
              <StatusIcon status={status} technicianMode={technicianMode} />
              <span>{label}</span>
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <span className="font-semibold text-primary">Asset</span>
            <span className="text-muted-foreground/80">
              · Click row / day for checkpoints
            </span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex overflow-hidden rounded-md border border-border">
            {(['day', 'month', 'year', 'custom'] as SubmissionMatrixViewMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onViewModeChange(mode)}
                className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                  viewMode === mode
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          {viewMode === 'custom' ? (
            <div className="flex h-8 items-center gap-1.5 rounded-md border border-border bg-background px-2">
              <input
                type="date"
                value={customFrom}
                onChange={(e) => onCustomFromChange(e.target.value)}
                aria-label="Custom from date"
                className="bg-transparent text-xs text-foreground focus:outline-none"
              />
              <span className="text-xs text-muted-foreground">→</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => onCustomToChange(e.target.value)}
                aria-label="Custom to date"
                className="bg-transparent text-xs text-foreground focus:outline-none"
              />
            </div>
          ) : (
            <div className="inline-flex items-center gap-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => shiftPeriod(-1)}
                aria-label="Previous period"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="min-w-[7.5rem] text-center text-xs font-semibold text-foreground">
                {periodLabel}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => shiftPeriod(1)}
                aria-label="Next period"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          <AssetFilterDropdown
            machines={machines}
            value={machineFilterIds}
            onChange={setMachineFilterIds}
          />

          {isFilterDirty && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearFilters}
              aria-label="Clear filters"
              data-testid="submission-clear-filters"
            >
              <X className="h-3.5 w-3.5 mr-1" />
              Clear
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRefresh}
            isLoading={isFetching}
            aria-label="Refresh submission history"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>

          <Button type="button" variant="primary" size="sm" onClick={onDownloadPdf}>
            <Download className="h-4 w-4 mr-1.5" />
            Download PDF
          </Button>
        </div>

        {viewMode === 'year' && (
          <div
            className="flex flex-wrap items-center gap-1.5"
            data-testid="submission-year-month-jumps"
          >
            {YEAR_MONTH_COLORS.map((color, monthIndex) => {
              const label = monthShortLabel(monthIndex);
              return (
                <Tooltip key={label} title={`Go to ${label}`}>
                  <button
                    type="button"
                    onClick={() => scrollToMonth(monthIndex)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                    aria-label={`Go to ${label}`}
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: color }}
                      aria-hidden="true"
                    />
                    {label}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        )}
      </div>

      {/* Grid */}
      <div
        ref={scrollRef}
        className="relative z-0 max-h-[calc(100vh-260px)] overflow-auto rounded-b-xl"
      >
        <table className="w-full min-w-max border-collapse text-xs">
          <thead className="sticky top-0 z-20">
            <tr className="text-white">
              <th className="sticky left-0 z-30 w-12 border border-[#1e3a8a] bg-[#1e3a8a] px-2 py-2 text-center font-semibold">
                SI.
              </th>
              <th className="sticky left-12 z-30 min-w-[200px] border border-[#1e3a8a] bg-[#1e3a8a] px-3 py-2 text-left font-semibold">
                Assets
              </th>
              {dayKeys.map((key, idx) => {
                const d = parseDateKey(key);
                const month = d.getMonth();
                const isFirstOfMonth = viewMode === 'year' && d.getDate() === 1;
                const bg = headerBgForDay(key);
                return (
                  <th
                    key={key}
                    ref={
                      isFirstOfMonth
                        ? (el) => {
                            monthAnchorRefs.current[month] = el;
                          }
                        : undefined
                    }
                    data-month-anchor={isFirstOfMonth ? month : undefined}
                    className="min-w-[2rem] border border-black/10 px-0.5 py-2 text-center font-semibold tabular-nums"
                    style={{ backgroundColor: bg }}
                  >
                    {columnLabel(key, idx)}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td
                  colSpan={dayKeys.length + 2}
                  className="px-4 py-12 text-center text-muted-foreground"
                >
                  Loading submission history...
                </td>
              </tr>
            ) : visibleMachines.length === 0 ? (
              <tr>
                <td
                  colSpan={dayKeys.length + 2}
                  className="px-4 py-12 text-center text-muted-foreground"
                >
                  {machines.length === 0
                    ? 'No assets found for this period.'
                    : 'No assets match the current filter.'}
                </td>
              </tr>
            ) : dayKeys.length === 0 ? (
              <tr>
                <td colSpan={2} className="px-4 py-12 text-center text-muted-foreground">
                  Select a valid custom date range.
                </td>
              </tr>
            ) : (
              visibleMachines.map((machine, rowIdx) => (
                <tr
                  key={machine.assetId}
                  className={rowIdx % 2 === 0 ? 'bg-card' : 'bg-muted/40'}
                >
                  <td className="sticky left-0 z-10 border border-border bg-inherit px-2 py-1.5 text-center font-mono text-muted-foreground tabular-nums">
                    {rowIdx + 1}
                  </td>
                  <td className="sticky left-12 z-10 border border-border bg-inherit px-3 py-1.5 font-medium text-foreground whitespace-nowrap">
                    {machine.assetName || machine.assetCode}
                  </td>
                  {dayKeys.map((dateKey) => {
                    const cell = resolveCell(machine, dateKey);
                    const offDay = isOffDay(dateKey);
                    const clickable = cell.status !== 'open';
                    const label =
                      offDay && cell.status === 'open'
                        ? 'Non-working day (off)'
                        : statusLabel(cell.status, technicianMode);
                    const isToday = dateKey === todayKey;
                    return (
                      <td
                        key={dateKey}
                        data-today={isToday ? 'true' : undefined}
                        data-off-day={offDay ? 'true' : undefined}
                        className={`border border-border p-0 text-center align-middle ${
                          isToday
                            ? 'bg-sky-100 dark:bg-sky-900/35'
                            : offDay
                              ? 'bg-muted/40'
                              : ''
                        }`}
                      >
                        <Tooltip title={label}>
                          <button
                            type="button"
                            disabled={!clickable}
                            onClick={() =>
                              onCellClick({
                                machine,
                                dateKey,
                                status: cell.status,
                                submissions: cell.submissions,
                              })
                            }
                            aria-label={`${machine.assetName} on ${dateKey}: ${label}`}
                            className={`flex h-7 w-full items-center justify-center transition-colors ${
                              clickable
                                ? 'cursor-pointer hover:bg-sky-200/80 dark:hover:bg-sky-800/50'
                                : 'cursor-default'
                            }`}
                          >
                            <StatusIcon
                              status={cell.status}
                              technicianMode={technicianMode}
                            />
                          </button>
                        </Tooltip>
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
