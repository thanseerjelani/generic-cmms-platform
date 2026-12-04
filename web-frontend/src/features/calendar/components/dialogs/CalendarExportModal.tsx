/**
 * Calendar Export Modal supporting CSV and standard iCalendar (.ics) downloads.
 */

import React, { useState } from 'react';
import { Calendar, Download, FileSpreadsheet, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { CalendarEvent } from '@/features/calendar/types/calendar.types';
import {
  buildCalendarCsv,
  buildCalendarIcs,
  triggerFileDownload,
} from '@/features/calendar/utils/calendar-export.utils';
import { toast } from '@/store/toast.store';

export interface CalendarExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  filteredEvents: CalendarEvent[];
  allEvents: CalendarEvent[];
}

type ExportFormat = 'csv' | 'ics';
type ExportScope = 'filtered' | 'all';

export const CalendarExportModal: React.FC<CalendarExportModalProps> = ({
  isOpen,
  onClose,
  filteredEvents,
  allEvents,
}) => {
  const [format, setFormat] = useState<ExportFormat>('csv');
  const [scope, setScope] = useState<ExportScope>('filtered');

  const targetEvents = scope === 'filtered' ? filteredEvents : allEvents;

  const handleExport = () => {
    if (targetEvents.length === 0) {
      toast.warning('No events available to export for the selected scope.');
      return;
    }

    const stamp = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const csv = buildCalendarCsv(targetEvents);
      triggerFileDownload(csv, `maintops-calendar-${stamp}.csv`, 'text/csv;charset=utf-8;');
    } else {
      const ics = buildCalendarIcs(targetEvents);
      triggerFileDownload(ics, `maintops-calendar-${stamp}.ics`, 'text/calendar;charset=utf-8;');
    }

    toast.success(`Exported ${targetEvents.length} calendar event(s) as ${format.toUpperCase()}.`);
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-md"
      data-testid="calendar-export-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div>
          <h2 className="font-display text-lg font-bold text-foreground">
            Export Maintenance Schedule
          </h2>
          <p className="text-xs text-muted-foreground">
            Download scheduled work orders, PM plans, and inspections.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close export modal"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <div className="text-xs font-semibold text-foreground">Scope</div>
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-background p-3 text-xs hover:bg-muted/40">
              <div className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="calendar-export-scope"
                  checked={scope === 'filtered'}
                  onChange={() => setScope('filtered')}
                  className="accent-primary"
                />
                <span>Matching active filters</span>
              </div>
              <span className="font-mono font-semibold text-muted-foreground">
                {filteredEvents.length}
              </span>
            </label>

            <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-background p-3 text-xs hover:bg-muted/40">
              <div className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name="calendar-export-scope"
                  checked={scope === 'all'}
                  onChange={() => setScope('all')}
                  className="accent-primary"
                />
                <span>All scheduled events</span>
              </div>
              <span className="font-mono font-semibold text-muted-foreground">
                {allEvents.length}
              </span>
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-foreground">File Format</div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setFormat('csv')}
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                format === 'csv'
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-foreground hover:bg-muted/40'
              }`}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span className="text-xs font-semibold">CSV Spreadsheet</span>
              <span className="text-[11px] text-muted-foreground">Excel / reporting</span>
            </button>

            <button
              type="button"
              onClick={() => setFormat('ics')}
              className={`flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors ${
                format === 'ics'
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-border bg-background text-foreground hover:bg-muted/40'
              }`}
            >
              <Calendar className="h-4 w-4" aria-hidden="true" />
              <span className="text-xs font-semibold">iCalendar (.ics)</span>
              <span className="text-[11px] text-muted-foreground">Outlook / Google</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          size="sm"
          disabled={targetEvents.length === 0}
          leftIcon={<Download className="h-3.5 w-3.5" />}
          onClick={handleExport}
          data-testid="calendar-confirm-export-btn"
        >
          Download {format.toUpperCase()}
        </Button>
      </div>
    </Modal>
  );
};
