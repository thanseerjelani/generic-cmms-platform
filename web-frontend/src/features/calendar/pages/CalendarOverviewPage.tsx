/**
 * CalendarOverviewPage — Page orchestrator for MaintOps Maintenance Calendar.
 * Coordinates:
 * - Header & action toolbar (Overdue alert bell, Refresh, Location filter, Export, Schedule Event)
 * - Search bar, expandable filters, and interactive category Legend
 * - Up Next overdue & upcoming alerts strip
 * - Dynamic calendar views (Month, Week, Day, Agenda)
 * - Create/Edit, Inspection Detail, Export, and ConfirmDialog delete modals
 */

import { useCallback, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Alert } from '@/components/feedback/Alert';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAssetsQuery } from '@/features/assets/hooks/useAssets';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import { CalendarAgendaView } from '@/features/calendar/components/CalendarAgendaView';
import { CalendarCategoryBox } from '@/features/calendar/components/CalendarCategoryBox';
import { CalendarDayView } from '@/features/calendar/components/CalendarDayView';
import { CalendarFilterPanel } from '@/features/calendar/components/CalendarFilterPanel';
import { CalendarGridHeader } from '@/features/calendar/components/CalendarGridHeader';
import { CalendarHeader } from '@/features/calendar/components/CalendarHeader';
import { CalendarMonthView } from '@/features/calendar/components/CalendarMonthView';
import { CalendarToolbar } from '@/features/calendar/components/CalendarToolbar';
import { CalendarUpNextStrip } from '@/features/calendar/components/CalendarUpNextStrip';
import { CalendarWeekView } from '@/features/calendar/components/CalendarWeekView';
import { CalendarExportModal } from '@/features/calendar/components/dialogs/CalendarExportModal';
import { EventDetailModal } from '@/features/calendar/components/dialogs/EventDetailModal';
import { EventFormModal } from '@/features/calendar/components/dialogs/EventFormModal';
import {
  useCalendarEventsQuery,
  useCreateCalendarEventMutation,
  useDeleteCalendarEventMutation,
  useResetCalendarEventsMutation,
  useUpdateCalendarEventMutation,
} from '@/features/calendar/hooks/useCalendarEvents';
import { useCalendarFilters } from '@/features/calendar/hooks/useCalendarFilters';
import type {
  CalendarEvent,
  CalendarEventCategory,
  CalendarEventCreatePayload,
  CalendarEventStatus,
  CalendarOccurrence,
} from '@/features/calendar/types/calendar.types';
import {
  expandEventsForRange,
  formatPeriodLabel,
  getTodayDateKey,
  getUpNextOccurrences,
  getVisibleRangeKeys,
} from '@/features/calendar/utils/calendar-date.utils';
import { CALENDAR_CATEGORY_META } from '@/features/calendar/utils/calendar-theme.utils';
import { useAuthStore } from '@/store/auth.store';
import { toast } from '@/store/toast.store';

export function CalendarOverviewPage() {
  const { hasPermission } = useAuthStore();
  const canReadLocations = hasPermission('locations.read');
  const canReadAssets = hasPermission('assets.read');

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [initialCreateDate, setInitialCreateDate] = useState<string | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEvent | null>(null);
  const [selectedOccurrence, setSelectedOccurrence] = useState<CalendarOccurrence | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarOccurrence | null>(null);

  const eventsQuery = useCalendarEventsQuery();
  const locationTreeQuery = useLocationTreeQuery({ enabled: canReadLocations });
  const assetsQuery = useAssetsQuery({
    params: { page: 1, page_size: 100, is_archived: false },
    enabled: canReadAssets,
  });

  const createMutation = useCreateCalendarEventMutation();
  const updateMutation = useUpdateCalendarEventMutation();
  const deleteMutation = useDeleteCalendarEventMutation();
  const resetMutation = useResetCalendarEventsMutation();

  const filters = useCalendarFilters(locationTreeQuery.data);
  const todayKey = useMemo(() => getTodayDateKey(), []);
  const allEvents = useMemo(() => eventsQuery.data ?? [], [eventsQuery.data]);

  const adHocLocations = useMemo(() => {
    const names = new Set<string>();
    for (const ev of allEvents) {
      if (ev.locationName) names.add(ev.locationName);
    }
    return Array.from(names).sort();
  }, [allEvents]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CalendarEventCategory, number> = {
      WORK_ORDER: 0,
      PM_SCHEDULE: 0,
      MAINTENANCE_REQUEST: 0,
      INSPECTION: 0,
      INSPECTION_REMINDER: 0,
      PURCHASE_ORDER: 0,
    };
    for (const ev of allEvents) {
      counts[ev.category] = (counts[ev.category] ?? 0) + 1;
    }
    return counts;
  }, [allEvents]);

  const activeCategoryMeta = useMemo(() => {
    if (filters.categories.length !== 1) return null;
    return CALENDAR_CATEGORY_META[filters.categories[0]];
  }, [filters.categories]);

  const filteredEvents = useMemo(
    () => filters.filterEvents(allEvents, todayKey),
    [filters, allEvents, todayKey],
  );

  const { startKey, endKey } = useMemo(
    () => getVisibleRangeKeys(filters.anchorDate, filters.viewMode),
    [filters.anchorDate, filters.viewMode],
  );

  const visibleOccurrences = useMemo(
    () => expandEventsForRange(filteredEvents, startKey, endKey, todayKey),
    [filteredEvents, startKey, endKey, todayKey],
  );

  const upNextItems = useMemo(
    () => getUpNextOccurrences(filteredEvents, todayKey, 14),
    [filteredEvents, todayKey],
  );

  const totalOverdueCount = useMemo(
    () => getUpNextOccurrences(allEvents, todayKey, 14).filter((i) => i.isOverdue).length,
    [allEvents, todayKey],
  );

  const periodLabel = useMemo(
    () => formatPeriodLabel(filters.anchorDate, filters.viewMode),
    [filters.anchorDate, filters.viewMode],
  );

  const handleRefresh = useCallback(() => {
    void eventsQuery.refetch();
    if (canReadLocations) void locationTreeQuery.refetch();
    if (canReadAssets) void assetsQuery.refetch();
    toast.info('Calendar schedule refreshed.');
  }, [eventsQuery, locationTreeQuery, assetsQuery, canReadLocations, canReadAssets]);

  const handleOpenCreate = useCallback((dateKey?: string) => {
    setEditingEvent(null);
    setInitialCreateDate(dateKey ?? null);
    setFormOpen(true);
  }, []);

  const handleOpenEdit = useCallback(
    (occ: CalendarOccurrence) => {
      const base = allEvents.find((e) => e.id === occ.sourceEventId) ?? occ;
      setSelectedOccurrence(null);
      setEditingEvent(base);
      setInitialCreateDate(null);
      setFormOpen(true);
    },
    [allEvents],
  );

  const handleSubmitEvent = useCallback(
    async (payload: CalendarEventCreatePayload, editingId?: string) => {
      try {
        if (editingId) {
          const updated = await updateMutation.mutateAsync({ eventId: editingId, payload });
          toast.success(`Updated "${updated.title}".`);
        } else {
          const created = await createMutation.mutateAsync(payload);
          toast.success(`Scheduled ${created.code}: "${created.title}".`);
        }
        setFormOpen(false);
        setEditingEvent(null);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Unable to save calendar event.');
      }
    },
    [createMutation, updateMutation],
  );

  const handleStatusChange = useCallback(
    async (eventId: string, status: CalendarEventStatus) => {
      try {
        const updated = await updateMutation.mutateAsync({ eventId, payload: { status } });
        setSelectedOccurrence((prev) =>
          prev && prev.sourceEventId === eventId ? { ...prev, status: updated.status } : prev,
        );
        toast.success(`Marked ${updated.code} as ${status.replace('_', ' ').toLowerCase()}.`);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to update event status.');
      }
    },
    [updateMutation],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.sourceEventId);
      toast.success(`Removed ${deleteTarget.code} from calendar.`);
      setDeleteTarget(null);
      setSelectedOccurrence(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete calendar event.');
    }
  }, [deleteMutation, deleteTarget]);

  const handleResetSamples = useCallback(async () => {
    await resetMutation.mutateAsync();
    toast.success('Sample maintenance schedule restored.');
  }, [resetMutation]);

  return (
    <div className="space-y-4 animate-fade-in">
      <CalendarHeader
        overdueCount={totalOverdueCount}
        overdueOnly={filters.overdueOnly}
        onToggleOverdueOnly={() => filters.setOverdueOnly((prev) => !prev)}
        isRefreshing={eventsQuery.isFetching}
        onRefresh={handleRefresh}
        locationTree={locationTreeQuery.data}
        isTreeLoading={locationTreeQuery.isLoading}
        adHocLocations={adHocLocations}
        locationSelection={filters.locationSelection}
        includeDescendantLocations={filters.includeDescendantLocations}
        onSelectLocation={filters.setLocationSelection}
        onToggleDescendantLocations={filters.setIncludeDescendantLocations}
        onClearLocation={filters.clearLocation}
        onExportClick={() => setExportOpen(true)}
        onCreateEventClick={() => handleOpenCreate()}
      />

      <CalendarToolbar
        searchInput={filters.searchInput}
        onSearchInputChange={filters.setSearchInput}
        onClearSearch={() => filters.setSearchInput('')}
        filtersOpen={filtersOpen}
        onToggleFilters={() => setFiltersOpen((prev) => !prev)}
        activeFilterCount={filters.activeOrdinaryFilterCount}
        selectedCategories={filters.categories}
        categoryCounts={categoryCounts}
        totalEventCount={allEvents.length}
        onToggleCategory={filters.toggleCategory}
        onClearCategories={filters.clearCategories}
      />

      <CalendarFilterPanel
        isOpen={filtersOpen}
        statuses={filters.statuses}
        onToggleStatus={filters.toggleStatus}
        onClearStatuses={filters.clearStatuses}
        priorities={filters.priorities}
        onTogglePriority={filters.togglePriority}
        onClearPriorities={filters.clearPriorities}
        overdueOnly={filters.overdueOnly}
        onToggleOverdueOnly={filters.setOverdueOnly}
        activeFilterCount={filters.activeOrdinaryFilterCount}
        onClearOrdinaryFilters={filters.clearOrdinaryFilters}
      />

      {activeCategoryMeta && (
        <CalendarCategoryBox
          categoryMeta={activeCategoryMeta}
          events={filteredEvents}
          todayKey={todayKey}
          onSelectEvent={setSelectedOccurrence}
          onAddCategoryEvent={() => handleOpenCreate()}
          onCloseCategory={filters.clearCategories}
        />
      )}

      {eventsQuery.isError && (
        <Alert type="error" title="Unable to load calendar events">
          Please refresh the page or check browser storage permissions.
        </Alert>
      )}

      <CalendarUpNextStrip
        items={upNextItems}
        todayKey={todayKey}
        onSelectEvent={setSelectedOccurrence}
      />

      {/* Primary Calendar Surface */}
      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-card">
        <CalendarGridHeader
          periodLabel={periodLabel}
          viewMode={filters.viewMode}
          onViewModeChange={filters.setViewMode}
          onPrev={filters.goPrev}
          onNext={filters.goNext}
          onToday={filters.goToday}
        />

        {filters.viewMode === 'month' && (
          <CalendarMonthView
            anchorDate={filters.anchorDate}
            todayKey={todayKey}
            occurrences={visibleOccurrences}
            onSelectEvent={setSelectedOccurrence}
            onCreateForDate={(dateKey) => handleOpenCreate(dateKey)}
            onInspectDay={(dateKey) => filters.goToDate(dateKey, 'day')}
          />
        )}

        {filters.viewMode === 'week' && (
          <CalendarWeekView
            anchorDate={filters.anchorDate}
            todayKey={todayKey}
            occurrences={visibleOccurrences}
            onSelectEvent={setSelectedOccurrence}
            onCreateForDate={(dateKey) => handleOpenCreate(dateKey)}
          />
        )}

        {filters.viewMode === 'day' && (
          <CalendarDayView
            anchorDate={filters.anchorDate}
            occurrences={visibleOccurrences}
            onSelectEvent={setSelectedOccurrence}
            onCreateForDate={(dateKey) => handleOpenCreate(dateKey)}
          />
        )}

        {filters.viewMode === 'agenda' && (
          <CalendarAgendaView
            todayKey={todayKey}
            occurrences={visibleOccurrences}
            onSelectEvent={setSelectedOccurrence}
            onCreateEvent={() => handleOpenCreate()}
          />
        )}
      </section>

      {/* Subtle local workspace footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
        <span>
          Showing <span className="font-mono font-semibold text-foreground">{visibleOccurrences.length}</span>{' '}
          occurrence(s) across{' '}
          <span className="font-mono font-semibold text-foreground">{filteredEvents.length}</span>{' '}
          matching schedule(s). Events are persisted locally in your browser.
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          isLoading={resetMutation.isPending}
          leftIcon={<RotateCcw className="h-3 w-3" />}
          onClick={() => void handleResetSamples()}
        >
          Reset Sample Data
        </Button>
      </div>

      {/* Create / Edit Modal */}
      <EventFormModal
        isOpen={formOpen}
        onClose={() => {
          setFormOpen(false);
          setEditingEvent(null);
        }}
        editingEvent={editingEvent}
        initialDate={initialCreateDate}
        initialCategory={filters.categories[0] ?? null}
        locationTree={locationTreeQuery.data}
        assets={assetsQuery.data?.items}
        isSubmitting={createMutation.isPending || updateMutation.isPending}
        onSubmitEvent={handleSubmitEvent}
      />

      {/* Event Details Modal */}
      <EventDetailModal
        occurrence={selectedOccurrence}
        onClose={() => setSelectedOccurrence(null)}
        isUpdating={updateMutation.isPending}
        onChangeStatus={handleStatusChange}
        onEdit={handleOpenEdit}
        onRequestDelete={(occ) => setDeleteTarget(occ)}
      />

      {/* Export Modal */}
      <CalendarExportModal
        isOpen={exportOpen}
        onClose={() => setExportOpen(false)}
        filteredEvents={filteredEvents}
        allEvents={allEvents}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        variant="destructive"
        title="Delete Calendar Event"
        description={
          deleteTarget
            ? `Are you sure you want to permanently remove "${deleteTarget.title}" (${deleteTarget.code}) from the schedule?`
            : undefined
        }
        confirmText="Delete Event"
        isLoading={deleteMutation.isPending}
        data-testid="calendar-delete-confirm-dialog"
      />
    </div>
  );
}
