/**
 * Section 5 Card: Performance Metrics (Planned Production Time, Ideal Cycle Time, Design Capacity, Capacity Unit).
 * Stores optional non-negative decimal master fields only; no OEE or analytics calculations.
 */

import React from 'react';
import { Cpu } from 'lucide-react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import type { AssetFormValues } from '@/features/assets/schemas/asset-form.schema';

export interface PerformanceMetricsCardProps {
  register: UseFormRegister<AssetFormValues>;
  errors: FieldErrors<AssetFormValues>;
  designCapacityValue: string;
}

export const PerformanceMetricsCard: React.FC<PerformanceMetricsCardProps> = ({
  register,
  errors,
  designCapacityValue,
}) => {
  const isUnitRequired = designCapacityValue.trim().length > 0;

  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-performance-metrics"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
            <Cpu className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold tracking-tight text-foreground">
            Performance Metrics
          </h2>
        </div>

        <span className="text-[11px] text-muted-foreground">
          Optional asset reference specifications
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="asset-planned-prod-time"
            className="block text-xs font-medium text-foreground"
          >
            Planned Production Time (hours)
          </label>
          <input
            id="asset-planned-prod-time"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            placeholder="Enter planned production time"
            data-testid="asset-planned-prod-time"
            {...register('planned_production_time_hours')}
            className={`h-10 w-full rounded-md border bg-background px-3 font-mono text-sm tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              errors.planned_production_time_hours ? 'border-destructive' : 'border-input'
            }`}
          />
          {errors.planned_production_time_hours && (
            <p className="text-xs text-destructive">
              {errors.planned_production_time_hours.message}
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-ideal-cycle-time"
            className="block text-xs font-medium text-foreground"
          >
            Ideal Cycle Time (minutes)
          </label>
          <input
            id="asset-ideal-cycle-time"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            placeholder="Enter ideal cycle time"
            data-testid="asset-ideal-cycle-time"
            {...register('ideal_cycle_time_minutes')}
            className={`h-10 w-full rounded-md border bg-background px-3 font-mono text-sm tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              errors.ideal_cycle_time_minutes ? 'border-destructive' : 'border-input'
            }`}
          />
          {errors.ideal_cycle_time_minutes && (
            <p className="text-xs text-destructive">{errors.ideal_cycle_time_minutes.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-design-capacity"
            className="block text-xs font-medium text-foreground"
          >
            Design Capacity
          </label>
          <input
            id="asset-design-capacity"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            placeholder="Enter design capacity"
            data-testid="asset-design-capacity"
            {...register('design_capacity')}
            className={`h-10 w-full rounded-md border bg-background px-3 font-mono text-sm tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              errors.design_capacity ? 'border-destructive' : 'border-input'
            }`}
          />
          {errors.design_capacity && (
            <p className="text-xs text-destructive">{errors.design_capacity.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-capacity-unit"
            className="block text-xs font-medium text-foreground"
          >
            Capacity Unit {isUnitRequired && <span className="text-destructive">*</span>}
          </label>
          <input
            id="asset-capacity-unit"
            type="text"
            maxLength={40}
            placeholder="e.g., units/hour, kg/day"
            data-testid="asset-capacity-unit"
            {...register('capacity_unit')}
            className={`h-10 w-full rounded-md border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              errors.capacity_unit ? 'border-destructive' : 'border-input'
            }`}
          />
          {errors.capacity_unit && (
            <p className="text-xs text-destructive" data-testid="asset-capacity-unit-error">
              {errors.capacity_unit.message}
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
