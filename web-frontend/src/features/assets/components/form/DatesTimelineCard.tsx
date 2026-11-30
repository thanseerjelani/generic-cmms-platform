/**
 * Section 3 Card: Dates and Timeline.
 * All four dates are manual, optional, nullable fields without automatic Work Order/PM derivation.
 */

import React from 'react';
import { Calendar } from 'lucide-react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import type { AssetFormValues } from '@/features/assets/schemas/asset-form.schema';

export interface DatesTimelineCardProps {
  register: UseFormRegister<AssetFormValues>;
  errors: FieldErrors<AssetFormValues>;
}

export const DatesTimelineCard: React.FC<DatesTimelineCardProps> = ({ register, errors }) => {
  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-dates-timeline"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-success/30 bg-success/10 text-success">
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Dates and Timeline
          </h2>
        </div>

        <span className="text-[11px] text-muted-foreground">
          Manual asset dates (not auto-derived from Work Orders or PM schedules)
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="asset-installation-date"
            className="block text-xs font-medium text-foreground"
          >
            Installation Date
          </label>
          <input
            id="asset-installation-date"
            type="date"
            data-testid="asset-installation-date"
            {...register('installation_date')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.installation_date && (
            <p className="text-xs text-destructive">{errors.installation_date.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-commissioning-date"
            className="block text-xs font-medium text-foreground"
          >
            Commissioning Date
          </label>
          <input
            id="asset-commissioning-date"
            type="date"
            data-testid="asset-commissioning-date"
            {...register('commissioning_date')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.commissioning_date && (
            <p className="text-xs text-destructive">{errors.commissioning_date.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-last-maintenance-date"
            className="block text-xs font-medium text-foreground"
          >
            Last Maintenance Date
          </label>
          <input
            id="asset-last-maintenance-date"
            type="date"
            data-testid="asset-last-maintenance-date"
            {...register('last_maintenance_date')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.last_maintenance_date && (
            <p className="text-xs text-destructive">{errors.last_maintenance_date.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-next-maintenance-date"
            className="block text-xs font-medium text-foreground"
          >
            Next Maintenance Date
          </label>
          <input
            id="asset-next-maintenance-date"
            type="date"
            data-testid="asset-next-maintenance-date"
            {...register('next_maintenance_date')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.next_maintenance_date && (
            <p className="text-xs text-destructive">{errors.next_maintenance_date.message}</p>
          )}
        </div>
      </div>
    </section>
  );
};
