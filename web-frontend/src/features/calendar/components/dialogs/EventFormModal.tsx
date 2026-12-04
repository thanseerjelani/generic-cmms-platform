/**
 * Create / Edit Maintenance Calendar Event Modal.
 * Built with React Hook Form + Zod + shared Form fields + Modal primitive.
 */

import React, { useEffect, useMemo } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { CalendarPlus, Pencil, X } from 'lucide-react';
import { SelectField } from '@/components/forms/SelectField';
import { TextareaField } from '@/components/forms/TextareaField';
import { TextField } from '@/components/forms/TextField';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import type { AssetListItem } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import {
  calendarEventSchema,
  type CalendarEventFormValues,
} from '@/features/calendar/schemas/calendar-event.schema';
import type {
  CalendarEvent,
  CalendarEventCreatePayload,
} from '@/features/calendar/types/calendar.types';
import { getTodayDateKey } from '@/features/calendar/utils/calendar-date.utils';
import {
  CALENDAR_CATEGORY_LIST,
  CALENDAR_PRIORITY_OPTIONS,
  CALENDAR_RECURRENCE_OPTIONS,
  CALENDAR_STATUS_OPTIONS,
} from '@/features/calendar/utils/calendar-theme.utils';

export interface EventFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingEvent: CalendarEvent | null;
  initialDate?: string | null;
  initialCategory?: CalendarEvent['category'] | null;
  locationTree?: LocationTreeNode[];
  assets?: AssetListItem[];
  isSubmitting: boolean;
  onSubmitEvent: (payload: CalendarEventCreatePayload, editingId?: string) => Promise<void>;
}

interface FlatLocationOption {
  id: string;
  label: string;
  name: string;
}

function flattenLocations(
  nodes: LocationTreeNode[] | undefined,
  parents: string[] = [],
): FlatLocationOption[] {
  if (!nodes?.length) return [];
  const result: FlatLocationOption[] = [];
  for (const node of nodes) {
    const path = [...parents, node.name];
    result.push({
      id: node.id,
      name: node.name,
      label: `${path.join(' / ')} (${node.location_code})`,
    });
    if (node.children?.length) {
      result.push(...flattenLocations(node.children, path));
    }
  }
  return result;
}

export const EventFormModal: React.FC<EventFormModalProps> = ({
  isOpen,
  onClose,
  editingEvent,
  initialDate,
  initialCategory,
  locationTree,
  assets,
  isSubmitting,
  onSubmitEvent,
}) => {
  const isEditing = Boolean(editingEvent);
  const locationOptions = useMemo(() => flattenLocations(locationTree), [locationTree]);

  const defaultStart = initialDate || getTodayDateKey();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<CalendarEventFormValues>({
    resolver: zodResolver(calendarEventSchema),
    defaultValues: {
      title: '',
      category: 'PM_SCHEDULE',
      status: 'SCHEDULED',
      priority: 'MEDIUM',
      startDate: defaultStart,
      endDate: defaultStart,
      allDay: false,
      startTime: '09:00',
      endTime: '10:00',
      recurrence: 'NONE',
      locationId: '',
      locationName: '',
      assetId: '',
      assetName: '',
      assetCode: '',
      assignee: '',
      description: '',
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    if (editingEvent) {
      reset({
        title: editingEvent.title,
        category: editingEvent.category,
        status: editingEvent.status,
        priority: editingEvent.priority,
        startDate: editingEvent.startDate,
        endDate: editingEvent.endDate,
        allDay: editingEvent.allDay,
        startTime: editingEvent.startTime || '09:00',
        endTime: editingEvent.endTime || '10:00',
        recurrence: editingEvent.recurrence,
        locationId: editingEvent.locationId ?? '',
        locationName: editingEvent.locationName ?? '',
        assetId: editingEvent.assetId ?? '',
        assetName: editingEvent.assetName ?? '',
        assetCode: editingEvent.assetCode ?? '',
        assignee: editingEvent.assignee ?? '',
        description: editingEvent.description ?? '',
      });
    } else {
      const targetDate = initialDate || getTodayDateKey();
      reset({
        title: '',
        category: initialCategory || 'PM_SCHEDULE',
        status: 'SCHEDULED',
        priority: 'MEDIUM',
        startDate: targetDate,
        endDate: targetDate,
        allDay: false,
        startTime: '09:00',
        endTime: '10:00',
        recurrence: 'NONE',
        locationId: '',
        locationName: '',
        assetId: '',
        assetName: '',
        assetCode: '',
        assignee: '',
        description: '',
      });
    }
  }, [isOpen, editingEvent, initialDate, initialCategory, reset]);

  const allDay = watch('allDay');
  const startDate = watch('startDate');
  const selectedLocationId = watch('locationId');
  const selectedAssetId = watch('assetId');

  const handleLocationSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    setValue('locationId', id);
    const match = locationOptions.find((l) => l.id === id);
    setValue('locationName', match ? match.name : '');
  };

  const handleAssetSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const id = e.target.value;
    setValue('assetId', id);
    const match = assets?.find((a) => a.id === id);
    setValue('assetName', match ? match.name : '');
    setValue('assetCode', match ? match.asset_code : '');
  };

  const onFormSubmit = async (values: CalendarEventFormValues) => {
    const payload: CalendarEventCreatePayload = {
      title: values.title.trim(),
      category: values.category,
      status: values.status,
      priority: values.priority,
      startDate: values.startDate,
      endDate: values.endDate < values.startDate ? values.startDate : values.endDate,
      allDay: values.allDay,
      startTime: values.allDay ? undefined : values.startTime,
      endTime: values.allDay ? undefined : values.endTime,
      recurrence: values.recurrence,
      locationId: values.locationId || null,
      locationName: values.locationName?.trim() || null,
      assetId: values.assetId || null,
      assetName: values.assetName?.trim() || null,
      assetCode: values.assetCode?.trim() || null,
      assignee: values.assignee?.trim() || null,
      description: values.description?.trim() || null,
    };

    await onSubmitEvent(payload, editingEvent?.id);
  };

  const categoryOptions = CALENDAR_CATEGORY_LIST.map((c) => ({
    value: c.value,
    label: `${c.shortCode} — ${c.label}`,
  }));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      className="max-w-2xl"
      data-testid="calendar-event-form-modal"
    >
      <div className="flex items-start justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
            {isEditing ? <Pencil className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-foreground">
              {isEditing ? `Edit Event · ${editingEvent?.code}` : 'Schedule Maintenance Event'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isEditing
                ? 'Update schedule window, assignment, status, or recurrence.'
                : 'Add a work order, PM schedule, inspection, or request to the calendar.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit(onFormSubmit)} className="space-y-4">
        <TextField
          id="calendar-event-title"
          label="Event Title"
          required
          placeholder="e.g., CNC Spindle Bearing Preventive Inspection"
          error={errors.title?.message}
          {...register('title')}
        />

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <SelectField
            id="calendar-event-category"
            label="Category"
            required
            options={categoryOptions}
            error={errors.category?.message}
            {...register('category')}
          />

          <SelectField
            id="calendar-event-priority"
            label="Priority"
            required
            options={CALENDAR_PRIORITY_OPTIONS}
            error={errors.priority?.message}
            {...register('priority')}
          />

          <SelectField
            id="calendar-event-status"
            label="Status"
            required
            options={CALENDAR_STATUS_OPTIONS}
            error={errors.status?.message}
            {...register('status')}
          />
        </div>

        {/* Dates & Times */}
        <div className="space-y-3 rounded-lg border border-border bg-muted/30 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">Schedule Window</span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 rounded border-input accent-primary"
                {...register('allDay')}
              />
              <span>All-day event</span>
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField
              id="calendar-event-start-date"
              type="date"
              label="Start Date"
              required
              error={errors.startDate?.message}
              {...register('startDate', {
                onChange: (e) => {
                  const nextStart = e.target.value;
                  const currentEnd = watch('endDate');
                  if (currentEnd && nextStart > currentEnd) {
                    setValue('endDate', nextStart);
                  }
                },
              })}
            />

            <TextField
              id="calendar-event-end-date"
              type="date"
              label="End Date"
              min={startDate}
              required
              error={errors.endDate?.message}
              {...register('endDate')}
            />
          </div>

          {!allDay && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField
                id="calendar-event-start-time"
                type="time"
                label="Start Time"
                error={errors.startTime?.message}
                {...register('startTime')}
              />
              <TextField
                id="calendar-event-end-time"
                type="time"
                label="End Time"
                error={errors.endTime?.message}
                {...register('endTime')}
              />
            </div>
          )}

          <SelectField
            id="calendar-event-recurrence"
            label="Recurrence"
            options={CALENDAR_RECURRENCE_OPTIONS}
            error={errors.recurrence?.message}
            {...register('recurrence')}
          />
        </div>

        {/* Location, Asset & Assignee */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {locationOptions.length > 0 ? (
            <SelectField
              id="calendar-event-location-select"
              label="Location / Site"
              value={selectedLocationId}
              onChange={handleLocationSelectChange}
              options={[
                { value: '', label: 'Unassigned / General' },
                ...locationOptions.map((loc) => ({ value: loc.id, label: loc.label })),
              ]}
            />
          ) : (
            <TextField
              id="calendar-event-location-name"
              label="Location / Site"
              placeholder="e.g., Shop Floor — Bay 1"
              error={errors.locationName?.message}
              {...register('locationName')}
            />
          )}

          {assets && assets.length > 0 ? (
            <SelectField
              id="calendar-event-asset-select"
              label="Linked Asset"
              value={selectedAssetId}
              onChange={handleAssetSelectChange}
              options={[
                { value: '', label: 'None / General Task' },
                ...assets.map((asset) => ({
                  value: asset.id,
                  label: `${asset.name} (${asset.asset_code})`,
                })),
              ]}
            />
          ) : (
            <TextField
              id="calendar-event-asset-name"
              label="Asset Name"
              placeholder="e.g., CNC Milling Center #04"
              error={errors.assetName?.message}
              {...register('assetName')}
            />
          )}
        </div>

        <TextField
          id="calendar-event-assignee"
          label="Assigned Technician / Team"
          placeholder="e.g., Maintenance Crew A"
          error={errors.assignee?.message}
          {...register('assignee')}
        />

        <TextareaField
          id="calendar-event-description"
          label="Notes / Scope"
          rows={3}
          placeholder="Inspection checklist notes, parts needed, or safety precautions..."
          error={errors.description?.message}
          {...register('description')}
        />

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="sm"
            isLoading={isSubmitting}
            data-testid="calendar-event-submit-btn"
          >
            {isEditing ? 'Save Changes' : 'Create Event'}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
