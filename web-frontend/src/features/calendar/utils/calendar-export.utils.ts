/**
 * Client-side CSV and iCalendar (.ics) export helpers for Maintenance Calendar events.
 */

import type { CalendarEvent } from '@/features/calendar/types/calendar.types';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_PRIORITY_META,
  CALENDAR_RECURRENCE_LABELS,
  CALENDAR_STATUS_META,
} from './calendar-theme.utils';

function escapeCsvCell(value: string): string {
  const safe = value.replace(/\r?\n/g, ' ');
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCalendarCsv(events: CalendarEvent[]): string {
  const headers = [
    'Code',
    'Title',
    'Category',
    'Status',
    'Priority',
    'Start Date',
    'Start Time',
    'End Date',
    'End Time',
    'All Day',
    'Recurrence',
    'Location',
    'Asset',
    'Assignee',
    'Description',
  ];

  const rows = events.map((ev) => [
    ev.code,
    ev.title,
    CALENDAR_CATEGORY_META[ev.category].label,
    CALENDAR_STATUS_META[ev.status].label,
    CALENDAR_PRIORITY_META[ev.priority].label,
    ev.startDate,
    ev.allDay ? 'All Day' : ev.startTime ?? '',
    ev.endDate,
    ev.allDay ? 'All Day' : ev.endTime ?? '',
    ev.allDay ? 'Yes' : 'No',
    CALENDAR_RECURRENCE_LABELS[ev.recurrence],
    ev.locationName ?? '',
    ev.assetName ? `${ev.assetName}${ev.assetCode ? ` (${ev.assetCode})` : ''}` : '',
    ev.assignee ?? '',
    ev.description ?? '',
  ]);

  return [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map((cell) => escapeCsvCell(String(cell))).join(',')),
  ].join('\r\n');
}

function formatIcsDateOnly(dateKey: string): string {
  return dateKey.replace(/-/g, '');
}

function formatIcsDateTime(dateKey: string, timeStr: string = '09:00'): string {
  const cleanTime = timeStr.replace(':', '');
  return `${formatIcsDateOnly(dateKey)}T${cleanTime}00`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

export function buildCalendarIcs(events: CalendarEvent[]): string {
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MaintOps CMMS//Maintenance Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const ev of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${ev.id}@maintops.local`);
    lines.push(`DTSTAMP:${nowStamp}`);

    if (ev.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${formatIcsDateOnly(ev.startDate)}`);
      lines.push(`DTEND;VALUE=DATE:${formatIcsDateOnly(ev.endDate)}`);
    } else {
      lines.push(`DTSTART:${formatIcsDateTime(ev.startDate, ev.startTime)}`);
      lines.push(`DTEND:${formatIcsDateTime(ev.endDate, ev.endTime ?? ev.startTime)}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(`[${ev.code}] ${ev.title}`)}`);
    lines.push(`CATEGORIES:${escapeIcsText(CALENDAR_CATEGORY_META[ev.category].label)}`);
    if (ev.locationName) {
      lines.push(`LOCATION:${escapeIcsText(ev.locationName)}`);
    }
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
