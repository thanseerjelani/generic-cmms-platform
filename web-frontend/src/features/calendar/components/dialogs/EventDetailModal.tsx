/**
 * Event Inspection & Quick-Action Modal.
 * Displays full maintenance schedule metadata, overdue warning, status transitions,
 * Edit trigger, and Delete trigger (routed to ConfirmDialog).
 */

import React from 'react';
import {
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  PlayCircle,
  Repeat,
  RotateCcw,
  Trash2,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type {
  CalendarEventStatus,
  CalendarOccurrence,
} from '@/features/calendar/types/calendar.types';
import {
  formatDisplayTime,
  formatShortDate,
} from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_CATEGORY_META,
  CALENDAR_PRIORITY_META,
  CALENDAR_RECURRENCE_LABELS,
  CALENDAR_STATUS_META,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface EventDetailModalProps {
  occurrence: CalendarOccurrence | null;
  onClose: () => void;
  isUpdating: boolean;
  onChangeStatus: (eventId: string, status: CalendarEventStatus) => Promise<void>;
  onEdit: (occurrence: CalendarOccurrence) => void;
  onRequestDelete: (occurrence: CalendarOccurrence) => void;
}

export const EventDetailModal: React.FC<EventDetailModalProps> = ({
  occurrence,
  onClose,
  isUpdating,
  onChangeStatus,
  onEdit,
  onRequestDelete,
}) => {
  if (!occurrence) return null;

  const catMeta = CALENDAR_CATEGORY_META[occurrence.category];
  const statusMeta = CALENDAR_STATUS_META[occurrence.status];
  const prioMeta = CALENDAR_PRIORITY_META[occurrence.priority];
  const CatIcon = catMeta.icon;
  const StatusIcon = statusMeta.icon;

  return (
    <Modal
      isOpen={Boolean(occurrence)}
      onClose={onClose}
      className="max-w-lg"
      data-testid="calendar-event-detail-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${catMeta.badgeClass}`}
            >
              <CatIcon className="h-3 w-3" aria-hidden="true" />
              {catMeta.shortCode} · {catMeta.label}
            </span>
            <span className="font-mono text-xs text-muted-foreground">{occurrence.code}</span>
          </div>
          <h2 className="font-display text-lg font-bold text-foreground break-words">
            {occurrence.title}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close details"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {occurrence.isOverdue && (
        <Alert type="error" title="Schedule Overdue">
          This event is <span className="font-mono font-bold">{occurrence.overdueDays} day(s)</span>{' '}
          past its scheduled completion date ({formatShortDate(occurrence.endDate)}).
        </Alert>
      )}

      {/* Status & Priority Badges */}
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${statusMeta.badgeClass}`}
        >
          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {statusMeta.label}
        </span>

        <span
          className={`inline-flex items-center rounded-md border px-2.5 py-1 font-mono text-xs font-medium ${prioMeta.badgeClass}`}
        >
          Priority: {prioMeta.label}
        </span>

        {occurrence.recurrence !== 'NONE' && (
          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2.5 py-1 font-mono text-xs text-muted-foreground">
            <Repeat className="h-3 w-3" aria-hidden="true" />
            {CALENDAR_RECURRENCE_LABELS[occurrence.recurrence]}
          </span>
        )}
      </div>

      {/* Metadata Grid */}
      <div className="space-y-2.5 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
        <div className="flex items-start gap-2.5">
          <Clock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <div className="font-medium text-foreground">Schedule Window</div>
            <div className="font-mono text-muted-foreground tabular-nums">
              {formatShortDate(occurrence.occurrenceDate)}
              {occurrence.endDate !== occurrence.startDate && !occurrence.isRecurringInstance
                ? ` → ${formatShortDate(occurrence.endDate)}`
                : ''}
              {' · '}
              {occurrence.allDay
                ? 'All Day'
                : `${formatDisplayTime(occurrence.startTime)}${
                    occurrence.endTime ? ` – ${formatDisplayTime(occurrence.endTime)}` : ''
                  }`}
            </div>
          </div>
        </div>

        {occurrence.locationName && (
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <div className="font-medium text-foreground">Location</div>
              <div className="text-muted-foreground">{occurrence.locationName}</div>
            </div>
          </div>
        )}

        {occurrence.assetName && (
          <div className="flex items-start gap-2.5">
            <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <div className="font-medium text-foreground">Asset</div>
              <div className="text-muted-foreground">
                {occurrence.assetName}
                {occurrence.assetCode && (
                  <span className="ml-1.5 font-mono text-[11px]">({occurrence.assetCode})</span>
                )}
              </div>
            </div>
          </div>
        )}

        {occurrence.assignee && (
          <div className="flex items-start gap-2.5">
            <User className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div>
              <div className="font-medium text-foreground">Assigned To</div>
              <div className="text-muted-foreground">{occurrence.assignee}</div>
            </div>
          </div>
        )}

        {occurrence.description && (
          <div className="border-t border-border pt-2.5">
            <div className="mb-1 font-medium text-foreground">Notes</div>
            <p className="whitespace-pre-wrap text-muted-foreground leading-relaxed">
              {occurrence.description}
            </p>
          </div>
        )}
      </div>

      {/* Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {occurrence.status === 'SCHEDULED' && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isUpdating}
              leftIcon={<PlayCircle className="h-3.5 w-3.5" />}
              onClick={() => void onChangeStatus(occurrence.sourceEventId, 'IN_PROGRESS')}
            >
              Start
            </Button>
          )}
          {(occurrence.status === 'SCHEDULED' || occurrence.status === 'IN_PROGRESS') && (
            <Button
              type="button"
              variant="success"
              size="sm"
              isLoading={isUpdating}
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              onClick={() => void onChangeStatus(occurrence.sourceEventId, 'COMPLETED')}
            >
              Complete
            </Button>
          )}
          {(occurrence.status === 'COMPLETED' || occurrence.status === 'CANCELLED') && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              isLoading={isUpdating}
              leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
              onClick={() => void onChangeStatus(occurrence.sourceEventId, 'SCHEDULED')}
            >
              Reopen
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="destructive"
            size="sm"
            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => onRequestDelete(occurrence)}
            data-testid="calendar-detail-delete-btn"
          >
            Delete
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => onEdit(occurrence)}
            data-testid="calendar-detail-edit-btn"
          >
            Edit
          </Button>
        </div>
      </div>
    </Modal>
  );
};
