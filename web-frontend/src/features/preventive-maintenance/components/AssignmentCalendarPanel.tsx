import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
} from 'lucide-react';
import { useMemo } from 'react';

import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

import type {
  PmCalendarItem,
  PmCalendarViewMode,
  PmIntervalUnit,
} from '../types/pm.types';
import { toDateKey } from '../utils/pm.utils';

interface AssignmentCalendarPanelProps {
  viewMode: PmCalendarViewMode;
  onViewModeChange: (mode: PmCalendarViewMode) => void;
  cadenceFilter: PmIntervalUnit | 'ALL';
  onCadenceFilterChange: (unit: PmIntervalUnit | 'ALL') => void;
  anchorDate: Date;
  selectedDateKey: string;
  onSelectDateKey: (dateKey: string) => void;
  onNavigatePeriod: (direction: -1 | 1) => void;
  onJumpToday: () => void;
  onSelectYearMonth: (year: number, monthIndex: number) => void;
  items: PmCalendarItem[];
  isLoading: boolean;
  workingDays?: number[];
  onSelectItem?: (item: PmCalendarItem) => void;
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseItemDateKey(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return iso.slice(0, 10);
  }
  return toDateKey(parsed);
}

function getDueBadgeStyle(item: PmCalendarItem): string {
  if (item.due_state === 'OVERDUE' || item.is_overdue) {
    return 'bg-destructive/10 text-destructive border-destructive/30';
  }
  if (item.due_state === 'COMPLETED') {
    return 'bg-success/10 text-success border-success/30';
  }
  if (item.due_state === 'DUE' || item.due_state === 'DUE_TODAY') {
    return 'bg-info/10 text-info border-info/30';
  }
  return 'bg-muted/70 text-muted-foreground border-border';
}

function getDueIcon(item: PmCalendarItem) {
  if (item.due_state === 'OVERDUE' || item.is_overdue) {
    return <AlertTriangle className="h-3 w-3 shrink-0" />;
  }
  if (item.due_state === 'COMPLETED') {
    return <CheckCircle2 className="h-3 w-3 shrink-0" />;
  }
  return <Clock className="h-3 w-3 shrink-0" />;
}

export function AssignmentCalendarPanel({
  viewMode,
  onViewModeChange,
  cadenceFilter,
  onCadenceFilterChange,
  anchorDate,
  selectedDateKey,
  onSelectDateKey,
  onNavigatePeriod,
  onJumpToday,
  onSelectYearMonth,
  items,
  isLoading,
  workingDays,
  onSelectItem,
}: AssignmentCalendarPanelProps) {
  const workingDaysSet = useMemo(
    () => new Set(workingDays && workingDays.length > 0 ? workingDays : [1, 2, 3, 4, 5]),
    [workingDays]
  );
  const todayKey = useMemo(() => toDateKey(new Date()), []);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, PmCalendarItem[]>();
    for (const item of items) {
      const key = parseItemDateKey(item.due_at);
      const list = map.get(key) ?? [];
      list.push(item);
      map.set(key, list);
    }
    return map;
  }, [items]);

  const monthCells = useMemo(() => {
    const year = anchorDate.getFullYear();
    const month = anchorDate.getMonth();
    const firstOfMonth = new Date(year, month, 1);
    const startOffset = firstOfMonth.getDay();
    const startDate = new Date(year, month, 1 - startOffset);
    const cells: Date[] = [];
    for (let i = 0; i < 42; i += 1) {
      cells.push(new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + i));
    }
    return cells;
  }, [anchorDate]);

  const weekCells = useMemo(() => {
    const start = new Date(anchorDate);
    start.setDate(anchorDate.getDate() - anchorDate.getDay());
    return Array.from({ length: 7 }, (_, i) => {
      return new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    });
  }, [anchorDate]);

  const currentYear = anchorDate.getFullYear();
  const yearOptions = useMemo(() => {
    const base = new Date().getFullYear();
    return Array.from({ length: 7 }, (_, idx) => base - 2 + idx);
  }, []);

  const dayItems = itemsByDate.get(selectedDateKey) ?? [];

  return (
    <section className="rounded-lg border border-border bg-card shadow-card flex flex-col xl:h-full xl:overflow-hidden">
      {/* Header controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <CalendarDays className="h-4 w-4 text-primary" />
          <h2 className="font-display text-sm font-semibold tracking-tight text-foreground">
            Assignment Calendar
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Monthly / Weekly / Daily / Agenda view mode */}
          <div
            role="tablist"
            aria-label="Calendar view mode"
            className="inline-flex rounded-md border border-border bg-muted/50 p-0.5"
          >
            {(
              [
                { id: 'MONTH', label: 'Monthly' },
                { id: 'WEEK', label: 'Weekly' },
                { id: 'DAY', label: 'Daily' },
                { id: 'AGENDA', label: 'Agenda' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={viewMode === tab.id}
                onClick={() => onViewModeChange(tab.id)}
                className={cn(
                  'rounded px-2.5 py-1 text-xs font-medium transition-colors',
                  viewMode === tab.id
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Cadence (interval_unit) filter */}
          <select
            aria-label="Filter by cadence"
            value={cadenceFilter}
            onChange={(e) => onCadenceFilterChange(e.target.value as PmIntervalUnit | 'ALL')}
            className="h-8 rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
          >
            <option value="ALL">All Cadences</option>
            <option value="DAY">Daily</option>
            <option value="WEEK">Weekly</option>
            <option value="MONTH">Monthly</option>
            <option value="YEAR">Yearly</option>
          </select>

          {/* Year & Month selectors */}
          <select
            aria-label="Select year"
            value={currentYear}
            onChange={(e) => onSelectYearMonth(Number(e.target.value), anchorDate.getMonth())}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs font-mono text-foreground"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Select month"
            value={anchorDate.getMonth()}
            onChange={(e) => onSelectYearMonth(currentYear, Number(e.target.value))}
            className="h-8 rounded-md border border-border bg-background px-2 text-xs text-foreground"
          >
            {MONTHS.map((m, idx) => (
              <option key={m} value={idx}>
                {m}
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigatePeriod(-1)}
              aria-label="Previous period"
              className="h-8 px-2"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onJumpToday}
              className="h-8 px-2.5 text-xs"
            >
              Today
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onNavigatePeriod(1)}
              aria-label="Next period"
              className="h-8 px-2"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Calendar Body */}
      <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-2">
        {isLoading ? (
          <div className="flex h-72 items-center justify-center text-sm text-muted-foreground">
            Loading persisted PM calendar...
          </div>
        ) : viewMode === 'MONTH' ? (
          <div className="flex-1 min-h-0 overflow-x-auto flex flex-col">
            <div className="min-w-[680px] flex-1 min-h-0 flex flex-col">
              <div className="grid grid-cols-7 border-b border-border pb-1 text-center text-[10px] font-mono font-semibold tracking-wider text-muted-foreground shrink-0">
                {WEEKDAYS.map((day) => (
                  <div key={day}>{day}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 grid-rows-6 flex-1 min-h-0 border-l border-border">
                {monthCells.map((cellDate) => {
                  const key = toDateKey(cellDate);
                  const isCurrentMonth = cellDate.getMonth() === anchorDate.getMonth();
                  const isToday = key === todayKey;
                  const isSelected = key === selectedDateKey;
                  const isoWeekday = cellDate.getDay() === 0 ? 7 : cellDate.getDay();
                  const isOffDay = !workingDaysSet.has(isoWeekday);
                  const cellItems = itemsByDate.get(key) ?? [];

                  return (
                    <div
                      key={key}
                      onClick={() => onSelectDateKey(key)}
                      className={cn(
                        'min-h-[72px] cursor-pointer border-r border-b border-border p-1 transition-colors flex flex-col justify-between',
                        (!isCurrentMonth || isOffDay) && 'bg-muted/30 text-muted-foreground',
                        isSelected && 'bg-primary/5 ring-1 ring-inset ring-primary/40',
                        'hover:bg-muted/40'
                      )}
                    >
                      <div className="mb-0.5 flex items-center justify-between">
                        <span
                          className={cn(
                            'inline-flex h-4 min-w-[18px] items-center justify-center rounded px-1 text-[11px] font-mono tabular-nums',
                            isToday
                              ? 'bg-primary text-primary-foreground font-semibold'
                              : isCurrentMonth
                                ? 'text-foreground font-medium'
                                : 'text-muted-foreground'
                          )}
                        >
                          {cellDate.getDate()}
                        </span>
                        <div className="flex items-center gap-1">
                          {isOffDay && (
                            <span className="rounded border border-warning/30 bg-warning/10 px-1 text-[9px] font-mono font-semibold leading-tight text-warning">
                              OFF
                            </span>
                          )}
                          {cellItems.length > 0 && (
                            <span className="rounded bg-muted px-1 text-[9px] font-mono tabular-nums leading-tight text-muted-foreground">
                              {cellItems.reduce((acc, it) => acc + it.checkpoint_count, 0)} cp
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="space-y-0.5">
                        {cellItems.slice(0, 2).map((item) => (
                          <button
                            key={`${item.pm_schedule_id}-${item.occurrence_id ?? item.due_at}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectItem?.(item);
                            }}
                            className={cn(
                              'flex w-full items-center justify-between gap-1 rounded border px-1 py-0 text-left text-[10px] leading-4 transition-opacity hover:opacity-85',
                              getDueBadgeStyle(item)
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-1 truncate">
                              {getDueIcon(item)}
                              <span className="truncate font-medium">
                                {item.asset_name_snapshot || item.asset_code_snapshot || 'Asset'}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-[10px] tabular-nums">
                              {item.checkpoint_count}
                            </span>
                          </button>
                        ))}
                        {cellItems.length > 2 && (
                          <div className="px-1 text-[10px] font-medium text-primary">
                            +{cellItems.length - 2} more
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : viewMode === 'WEEK' ? (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-7">
            {weekCells.map((cellDate) => {
              const key = toDateKey(cellDate);
              const cellItems = itemsByDate.get(key) ?? [];
              const isToday = key === todayKey;
              return (
                <div
                  key={key}
                  onClick={() => onSelectDateKey(key)}
                  className={cn(
                    'min-h-[220px] cursor-pointer rounded-md border border-border p-2 transition-colors',
                    key === selectedDateKey && 'ring-1 ring-primary/40 bg-primary/5'
                  )}
                >
                  <div className="mb-2 flex items-center justify-between border-b border-border pb-1.5">
                    <span className="text-[11px] font-mono text-muted-foreground">
                      {WEEKDAYS[cellDate.getDay()]}
                    </span>
                    <span
                      className={cn(
                        'rounded px-1.5 py-0.5 text-xs font-mono tabular-nums',
                        isToday ? 'bg-primary text-primary-foreground font-semibold' : 'text-foreground'
                      )}
                    >
                      {cellDate.getDate()}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {cellItems.length === 0 ? (
                      <p className="text-[11px] text-muted-foreground">No schedules</p>
                    ) : (
                      cellItems.map((item) => (
                        <button
                          key={`${item.pm_schedule_id}-${item.occurrence_id ?? item.due_at}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectItem?.(item);
                          }}
                          className={cn(
                            'w-full rounded border p-1.5 text-left text-[11px]',
                            getDueBadgeStyle(item)
                          )}
                        >
                          <div className="flex items-center justify-between gap-1 font-medium">
                            <span className="truncate">
                              {item.asset_name_snapshot || item.asset_code_snapshot}
                            </span>
                            <span className="font-mono tabular-nums">{item.checkpoint_count}</span>
                          </div>
                          <div className="truncate text-[10px] opacity-80">
                            {item.checklist_template_name_snapshot}
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'DAY' ? (
          <div className="space-y-2">
            <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2">
              <span className="font-mono text-xs font-semibold text-foreground">
                {selectedDateKey}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {dayItems.length} scheduled item(s)
              </span>
            </div>
            {dayItems.length === 0 ? (
              <div className="rounded-md border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
                No persisted PM schedules or occurrences due on {selectedDateKey}.
              </div>
            ) : (
              dayItems.map((item) => (
                <div
                  key={`${item.pm_schedule_id}-${item.occurrence_id ?? item.due_at}`}
                  onClick={() => onSelectItem?.(item)}
                  className="cursor-pointer rounded-md border border-border bg-card p-3 hover:bg-muted/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-foreground">
                        {item.asset_name_snapshot || item.asset_code_snapshot}
                        {item.asset_code_snapshot && (
                          <span className="ml-2 font-mono text-xs text-muted-foreground">
                            {item.asset_code_snapshot}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.checklist_template_name_snapshot} ·{' '}
                        {item.assignee_name_snapshot || item.assignee_type}
                      </div>
                    </div>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-mono',
                        getDueBadgeStyle(item)
                      )}
                    >
                      {getDueIcon(item)}
                      {item.due_state} ({item.checkpoint_count})
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : (
          /* AGENDA */
          <div className="overflow-x-auto">
            {items.length === 0 ? (
              <div className="rounded-md border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
                No persisted PM calendar entries match the selected filters.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted/40 font-mono text-[11px] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Due Date</th>
                    <th className="px-3 py-2">Machine</th>
                    <th className="px-3 py-2">Checklist</th>
                    <th className="px-3 py-2">Assignee</th>
                    <th className="px-3 py-2">Checkpoints</th>
                    <th className="px-3 py-2">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {items.map((item) => (
                    <tr
                      key={`${item.pm_schedule_id}-${item.occurrence_id ?? item.due_at}`}
                      onClick={() => onSelectItem?.(item)}
                      className="cursor-pointer hover:bg-muted/30"
                    >
                      <td className="px-3 py-2 font-mono tabular-nums text-foreground">
                        {parseItemDateKey(item.due_at)}
                      </td>
                      <td className="px-3 py-2 font-medium text-foreground">
                        {item.asset_name_snapshot || item.asset_code_snapshot}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {item.checklist_template_name_snapshot}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground">
                        {item.assignee_name_snapshot || item.assignee_type}
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums">{item.checkpoint_count}</td>
                      <td className="px-3 py-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px]',
                            getDueBadgeStyle(item)
                          )}
                        >
                          {getDueIcon(item)}
                          {item.due_state}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
