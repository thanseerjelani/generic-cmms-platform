import React, { useMemo } from 'react';
import { Calendar, Check } from 'lucide-react';

export const ORG_WEEKDAYS: { id: number; short: string; full: string }[] = [
  { id: 1, short: 'Mon', full: 'Monday' },
  { id: 2, short: 'Tue', full: 'Tuesday' },
  { id: 3, short: 'Wed', full: 'Wednesday' },
  { id: 4, short: 'Thu', full: 'Thursday' },
  { id: 5, short: 'Fri', full: 'Friday' },
  { id: 6, short: 'Sat', full: 'Saturday' },
  { id: 7, short: 'Sun', full: 'Sunday' },
];

export interface WorkingDaysSelectorProps {
  value: number[];
  onChange: (days: number[]) => void;
  disabled?: boolean;
  headerAction?: React.ReactNode;
  variant?: 'card' | 'inline';
  className?: string;
}

/**
 * Reusable Mon-Sun organization working-days selector.
 */
export const WorkingDaysSelector: React.FC<WorkingDaysSelectorProps> = ({
  value,
  onChange,
  disabled = false,
  headerAction,
  variant = 'card',
  className = '',
}) => {
  const toggleDay = (dayId: number) => {
    if (disabled) return;
    const next = value.includes(dayId)
      ? value.filter((d) => d !== dayId)
      : [...value, dayId].sort((a, b) => a - b);
    onChange(next);
  };

  const workingWeekSummary = useMemo(() => {
    if (value.length === 0) {
      return 'No working days selected — reminders stay on their exact day.';
    }
    const names = ORG_WEEKDAYS.filter((d) => value.includes(d.id)).map((d) => d.full);
    return `Working week: ${names.join(', ')}.`;
  }, [value]);

  const dayCheckboxes = (compact: boolean) => (
    <div
      className={`flex items-center ${
        compact ? 'flex-wrap sm:flex-nowrap gap-1.5 shrink-0' : 'flex-wrap gap-2.5'
      }`}
    >
      {ORG_WEEKDAYS.map((day) => {
        const checked = value.includes(day.id);
        return (
          <button
            key={day.id}
            type="button"
            role="checkbox"
            aria-checked={checked}
            disabled={disabled}
            onClick={() => toggleDay(day.id)}
            data-testid={`org-working-day-${day.short.toLowerCase()}`}
            className={`inline-flex items-center rounded-lg border text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${
              compact ? 'gap-1.5 px-2 py-1.5 whitespace-nowrap' : 'gap-2 px-3.5 py-2'
            } ${checked
                ? 'border-primary/40 bg-primary/10 text-foreground'
                : 'border-border bg-background text-muted-foreground hover:bg-muted/40'
              }`}
          >
            <span
              className={`flex items-center justify-center rounded border ${
                compact ? 'h-3.5 w-3.5' : 'h-4 w-4'
              } ${checked
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-muted-foreground/50 bg-background'
                }`}
            >
              {checked && <Check className={compact ? 'h-2.5 w-2.5' : 'h-3 w-3'} strokeWidth={3} />}
            </span>
            <span>{day.short}</span>
          </button>
        );
      })}
    </div>
  );

  if (variant === 'inline') {
    return (
      <div
        className={`w-full border-t border-border pt-4 ${className}`.trim()}
        data-testid="org-working-days-card"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Calendar className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="text-sm font-semibold text-foreground whitespace-nowrap">
              Working Days
            </div>
          </div>

          {dayCheckboxes(true)}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`w-full rounded-lg border border-border bg-card p-6 space-y-4 ${className}`.trim()}
      data-testid="org-working-days-card"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <Calendar className="h-4 w-4 text-primary" aria-hidden="true" />
            <span>Working Days</span>
          </div>
          <p className="text-xs text-muted-foreground">
            The days this organization works. A reminder that falls on a day outside these moves
            forward to the next working day. Leave all unticked to keep reminders exactly where
            they fall.
          </p>
        </div>

        {headerAction}
      </div>

      {dayCheckboxes(false)}

      <p className="text-xs text-muted-foreground" data-testid="org-working-week-summary">
        {workingWeekSummary}
      </p>
    </div>
  );
};
