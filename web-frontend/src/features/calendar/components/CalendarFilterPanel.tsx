/**
 * Expandable Filter Panel for Maintenance Calendar (Status, Priority, Overdue Only, Reset).
 */

import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type {
  CalendarEventPriority,
  CalendarEventStatus,
} from '@/features/calendar/types/calendar.types';
import {
  CALENDAR_PRIORITY_OPTIONS,
  CALENDAR_STATUS_OPTIONS,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface CalendarFilterPanelProps {
  isOpen: boolean;
  statuses: CalendarEventStatus[];
  onToggleStatus: (status: CalendarEventStatus) => void;
  onClearStatuses: () => void;
  priorities: CalendarEventPriority[];
  onTogglePriority: (priority: CalendarEventPriority) => void;
  onClearPriorities: () => void;
  overdueOnly: boolean;
  onToggleOverdueOnly: (value: boolean) => void;
  activeFilterCount: number;
  onClearOrdinaryFilters: () => void;
}

export const CalendarFilterPanel: React.FC<CalendarFilterPanelProps> = ({
  isOpen,
  statuses,
  onToggleStatus,
  onClearStatuses,
  priorities,
  onTogglePriority,
  onClearPriorities,
  overdueOnly,
  onToggleOverdueOnly,
  activeFilterCount,
  onClearOrdinaryFilters,
}) => {
  if (!isOpen) return null;

  return (
    <div
      data-testid="calendar-filter-panel"
      className="animate-fade-in-fast space-y-4 rounded-xl border border-border bg-card p-4 shadow-card"
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {/* Status single-select chips */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-foreground">Status</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onClearStatuses}
              aria-pressed={statuses.length === 0}
              data-testid="status-filter-ALL"
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                statuses.length === 0
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-foreground hover:bg-muted'
              }`}
            >
              All
            </button>
            {CALENDAR_STATUS_OPTIONS.map((opt) => {
              const active = statuses.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onToggleStatus(opt.value)}
                  aria-pressed={active}
                  data-testid={`status-filter-${opt.value}`}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Priority single-select chips */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-foreground">Priority</div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={onClearPriorities}
              aria-pressed={priorities.length === 0}
              data-testid="priority-filter-ALL"
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                priorities.length === 0
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-foreground hover:bg-muted'
              }`}
            >
              All
            </button>
            {CALENDAR_PRIORITY_OPTIONS.map((opt) => {
              const active = priorities.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onTogglePriority(opt.value)}
                  aria-pressed={active}
                  data-testid={`priority-filter-${opt.value}`}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* SLA / Overdue toggle + Reset */}
        <div className="flex flex-col justify-between gap-2">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-foreground">Schedule State</div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground hover:bg-muted">
              <input
                type="checkbox"
                checked={overdueOnly}
                onChange={(e) => onToggleOverdueOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-input accent-destructive"
              />
              <AlertTriangle className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
              <span>Overdue events only</span>
            </label>
          </div>

          {activeFilterCount > 0 && (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClearOrdinaryFilters}
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              >
                Clear filters ({activeFilterCount})
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
