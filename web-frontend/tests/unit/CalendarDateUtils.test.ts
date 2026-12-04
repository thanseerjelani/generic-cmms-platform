import { describe, expect, it } from 'vitest';

import type { CalendarEvent } from '@/features/calendar/types/calendar.types';
import {
  addMonthsSafe,
  expandEventsForRange,
  formatLocalDateKey,
  getMonthGridDays,
  getUpNextOccurrences,
  getWeekGridDays,
  parseLocalDate,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  buildCalendarCsv,
  buildCalendarIcs,
} from '@/features/calendar/utils/calendar-export.utils';

function makeEvent(overrides: Partial<CalendarEvent> = {}): CalendarEvent {
  return {
    id: 'ev-1',
    code: 'PM-2026-001',
    title: 'Spindle Lubrication',
    category: 'PM_SCHEDULE',
    status: 'SCHEDULED',
    priority: 'MEDIUM',
    startDate: '2026-12-03',
    endDate: '2026-12-03',
    startTime: '09:00',
    endTime: '10:00',
    allDay: false,
    recurrence: 'NONE',
    locationId: null,
    locationName: 'Bay 1',
    assetId: null,
    assetName: 'CNC #1',
    assetCode: 'AST-001',
    assignee: 'Crew A',
    description: 'Check oil pressure',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

describe('Calendar Date & Export Utilities', () => {
  it('builds a Monday-first month grid covering complete weeks', () => {
    const days = getMonthGridDays(new Date(2026, 11, 3)); // Dec 2026 (Dec 1 is Tuesday)
    expect(days.length % 7).toBe(0);
    expect(formatLocalDateKey(days[0])).toBe('2026-11-30'); // Monday
    expect(formatLocalDateKey(days[days.length - 1])).toBe('2027-01-03'); // Sunday
  });

  it('builds a 7-day Monday-to-Sunday week grid', () => {
    const week = getWeekGridDays(new Date(2026, 11, 3)); // Thu Dec 3, 2026
    expect(week).toHaveLength(7);
    expect(formatLocalDateKey(week[0])).toBe('2026-11-30');
    expect(formatLocalDateKey(week[6])).toBe('2026-12-06');
  });

  it('navigates months safely without day overflow', () => {
    const jan31 = parseLocalDate('2026-01-31');
    const feb = addMonthsSafe(jan31, 1);
    expect(formatLocalDateKey(feb)).toBe('2026-02-28');
  });

  it('expands multi-day and recurring events across visible range and flags overdue items', () => {
    const events: CalendarEvent[] = [
      makeEvent({
        id: 'ev-overdue',
        code: 'WO-2026-001',
        category: 'WORK_ORDER',
        startDate: '2026-12-01',
        endDate: '2026-12-01',
      }),
      makeEvent({
        id: 'ev-weekly',
        startDate: '2026-12-02',
        endDate: '2026-12-02',
        recurrence: 'WEEKLY',
      }),
    ];

    const expanded = expandEventsForRange(events, '2026-11-30', '2026-12-31', '2026-12-03');
    const overdue = expanded.find((o) => o.sourceEventId === 'ev-overdue');
    expect(overdue?.isOverdue).toBe(true);
    expect(overdue?.overdueDays).toBe(2);

    const weeklyOccurrences = expanded.filter((o) => o.sourceEventId === 'ev-weekly');
    expect(weeklyOccurrences.map((o) => o.occurrenceDate)).toEqual([
      '2026-12-02',
      '2026-12-09',
      '2026-12-16',
      '2026-12-23',
      '2026-12-30',
    ]);
  });

  it('sorts Up Next overdue items first without duplicating recurring series', () => {
    const events: CalendarEvent[] = [
      makeEvent({
        id: 'ev-upcoming',
        startDate: '2026-12-05',
        endDate: '2026-12-05',
        recurrence: 'DAILY',
      }),
      makeEvent({
        id: 'ev-overdue',
        startDate: '2026-12-01',
        endDate: '2026-12-01',
        recurrence: 'NONE',
      }),
    ];

    const upNext = getUpNextOccurrences(events, '2026-12-03', 14);
    expect(upNext).toHaveLength(2);
    expect(upNext[0].sourceEventId).toBe('ev-overdue');
    expect(upNext[0].overdueDays).toBe(2);
    expect(upNext[1].sourceEventId).toBe('ev-upcoming');
    expect(upNext[1].occurrenceDate).toBe('2026-12-05');
  });

  it('generates valid CSV and iCalendar (.ics) exports', () => {
    const ev = makeEvent({ title: 'Filter, Check "A"' });
    const csv = buildCalendarCsv([ev]);
    expect(csv).toContain('Code,Title,Category');
    expect(csv).toContain('"Filter, Check ""A"""');

    const ics = buildCalendarIcs([ev]);
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('SUMMARY:[PM-2026-001] Filter\\, Check "A"');
    expect(ics).toContain('END:VCALENDAR');
  });
});
