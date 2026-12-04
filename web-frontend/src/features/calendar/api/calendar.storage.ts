/**
 * Frontend-only localStorage persistence for Maintenance Calendar events.
 * Designed behind an async interface matching REST API service conventions so
 * it can be swapped directly to `/api/v1/calendar/...` once M16 backend endpoints land.
 */

import type {
  CalendarEvent,
  CalendarEventCategory,
  CalendarEventCreatePayload,
  CalendarEventUpdatePayload,
} from '@/features/calendar/types/calendar.types';

const STORAGE_KEY = 'maintops.calendar.events.v1';
const INITIALIZED_KEY = 'maintops.calendar.initialized.v1';

const CATEGORY_CODE_PREFIX: Record<CalendarEventCategory, string> = {
  WORK_ORDER: 'WO',
  PM_SCHEDULE: 'PM',
  MAINTENANCE_REQUEST: 'MR',
  INSPECTION: 'INSP',
  INSPECTION_REMINDER: 'REM',
  PURCHASE_ORDER: 'PO',
};

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToToday(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatLocalDate(d);
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cal-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function generateEventCode(category: CalendarEventCategory, existing: CalendarEvent[]): string {
  const prefix = CATEGORY_CODE_PREFIX[category];
  const year = new Date().getFullYear();
  const matching = existing.filter((e) => e.code.startsWith(`${prefix}-${year}-`));
  const maxSeq = matching.reduce((max, item) => {
    const parts = item.code.split('-');
    const num = Number(parts[parts.length - 1]);
    return Number.isFinite(num) && num > max ? num : max;
  }, 0);
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Generates initial sample maintenance schedule entries relative to today
 * on first visit so all Calendar views and Up Next alerts are immediately interactive.
 */
export function buildInitialSeedEvents(): CalendarEvent[] {
  const nowIso = new Date().toISOString();
  const year = new Date().getFullYear();

  return [
    {
      id: 'seed-wo-001',
      code: `WO-${year}-001`,
      title: 'Production Line A — Spindle Bearing Inspection',
      category: 'WORK_ORDER',
      status: 'SCHEDULED',
      priority: 'HIGH',
      startDate: addDaysToToday(-2),
      endDate: addDaysToToday(-2),
      startTime: '12:00',
      endTime: '13:30',
      allDay: false,
      recurrence: 'NONE',
      locationName: 'Shop Floor — Bay 1',
      assetName: 'CNC Milling Center #04',
      assetCode: 'AST-0004',
      assignee: 'Maintenance Crew A',
      description: 'Check spindle vibration harmonics and lubrication pressure.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-pm-001',
      code: `PM-${year}-001`,
      title: 'HVAC Chiller Filter & Coolant Preventive Service',
      category: 'PM_SCHEDULE',
      status: 'SCHEDULED',
      priority: 'MEDIUM',
      startDate: addDaysToToday(0),
      endDate: addDaysToToday(0),
      startTime: '09:30',
      endTime: '11:00',
      allDay: false,
      recurrence: 'MONTHLY',
      locationName: 'Utility Block',
      assetName: 'Industrial Chiller Unit 02',
      assetCode: 'AST-0011',
      assignee: 'Utility Team',
      description: 'Monthly filter replacement and glycol concentration verification.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-insp-001',
      code: `INSP-${year}-001`,
      title: 'Overhead Crane Safety & Hoist Brake Audit',
      category: 'INSPECTION',
      status: 'IN_PROGRESS',
      priority: 'CRITICAL',
      startDate: addDaysToToday(1),
      endDate: addDaysToToday(1),
      startTime: '14:00',
      endTime: '15:30',
      allDay: false,
      recurrence: 'NONE',
      locationName: 'Assembly Hall',
      assetName: 'Gantry Crane 10T',
      assetCode: 'AST-0019',
      assignee: 'Safety & QA Team',
      description: 'Mandatory load-limit switch and wire-rope wear inspection.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-mr-001',
      code: `MR-${year}-001`,
      title: 'Hydraulic Press Seal Leak Check',
      category: 'MAINTENANCE_REQUEST',
      status: 'SCHEDULED',
      priority: 'MEDIUM',
      startDate: addDaysToToday(3),
      endDate: addDaysToToday(3),
      startTime: '10:00',
      endTime: '11:30',
      allDay: false,
      recurrence: 'NONE',
      locationName: 'Press Shop',
      assetName: 'Hydraulic Press 250T',
      assetCode: 'AST-0007',
      assignee: 'Hydraulics Specialist',
      description: 'Operator reported minor oil weeping near manifold block.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-rem-001',
      code: `REM-${year}-001`,
      title: 'Compressor Pressure Relief Valve Calibration Due',
      category: 'INSPECTION_REMINDER',
      status: 'SCHEDULED',
      priority: 'LOW',
      startDate: addDaysToToday(5),
      endDate: addDaysToToday(5),
      allDay: true,
      recurrence: 'QUARTERLY',
      locationName: 'Compressor Room',
      assetName: 'Rotary Screw Compressor #1',
      assetCode: 'AST-0022',
      assignee: 'Instrumentation Lead',
      description: 'Quarterly statutory pressure valve test reminder.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: 'seed-po-001',
      code: `PO-${year}-001`,
      title: 'SKF Bearing & Seal Kit Delivery Window',
      category: 'PURCHASE_ORDER',
      status: 'COMPLETED',
      priority: 'LOW',
      startDate: addDaysToToday(-4),
      endDate: addDaysToToday(-4),
      allDay: true,
      recurrence: 'NONE',
      locationName: 'Central Stores',
      assignee: 'Procurement Desk',
      description: 'Vendor delivery for scheduled Q4 spindle overhaul spares.',
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function readRawEvents(): CalendarEvent[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return buildInitialSeedEvents();
  }

  try {
    const initialized = window.localStorage.getItem(INITIALIZED_KEY);
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (!initialized && !raw) {
      const seeded = buildInitialSeedEvents();
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      window.localStorage.setItem(INITIALIZED_KEY, '1');
      return seeded;
    }

    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CalendarEvent[]) : [];
  } catch {
    return [];
  }
}

function writeRawEvents(events: CalendarEvent[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(events));
  window.localStorage.setItem(INITIALIZED_KEY, '1');
}

export const calendarStorageApi = {
  listEvents: async (): Promise<CalendarEvent[]> => {
    return readRawEvents();
  },

  createEvent: async (payload: CalendarEventCreatePayload): Promise<CalendarEvent> => {
    const existing = readRawEvents();
    const nowIso = new Date().toISOString();
    const created: CalendarEvent = {
      ...payload,
      id: generateId(),
      code: generateEventCode(payload.category, existing),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    writeRawEvents([created, ...existing]);
    return created;
  },

  updateEvent: async (
    eventId: string,
    payload: CalendarEventUpdatePayload,
  ): Promise<CalendarEvent> => {
    const existing = readRawEvents();
    const index = existing.findIndex((item) => item.id === eventId);
    if (index === -1) {
      throw new Error('Calendar event not found.');
    }
    const updated: CalendarEvent = {
      ...existing[index],
      ...payload,
      updatedAt: new Date().toISOString(),
    };
    const next = [...existing];
    next[index] = updated;
    writeRawEvents(next);
    return updated;
  },

  deleteEvent: async (eventId: string): Promise<void> => {
    const existing = readRawEvents();
    const next = existing.filter((item) => item.id !== eventId);
    writeRawEvents(next);
  },

  resetToSampleSchedule: async (): Promise<CalendarEvent[]> => {
    const seeded = buildInitialSeedEvents();
    writeRawEvents(seeded);
    return seeded;
  },

  clearAllEvents: async (): Promise<CalendarEvent[]> => {
    writeRawEvents([]);
    return [];
  },
};
