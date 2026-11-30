/**
 * Section 2 Card: Equipment Details (Manufacturer, Model, Serial Number, Year of Manufacture, Criticality).
 */

import React from 'react';
import { Settings2 } from 'lucide-react';
import type { FieldErrors, UseFormRegister } from 'react-hook-form';
import { CRITICALITY_OPTIONS } from '@/features/assets/utils/asset-view.utils';
import type { AssetFormValues } from '@/features/assets/schemas/asset-form.schema';

export interface EquipmentDetailsCardProps {
  register: UseFormRegister<AssetFormValues>;
  errors: FieldErrors<AssetFormValues>;
}

export const EquipmentDetailsCard: React.FC<EquipmentDetailsCardProps> = ({ register, errors }) => {
  return (
    <section
      className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
      data-testid="card-equipment-details"
    >
      <div className="flex items-center gap-2.5 border-b border-border pb-3">
        <div className="flex h-8 w-8 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
          <Settings2 className="h-4 w-4" aria-hidden="true" />
        </div>
        <h2 className="font-display text-base font-bold tracking-tight text-foreground">
          Equipment Details
        </h2>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="space-y-1.5">
          <label
            htmlFor="asset-manufacturer-input"
            className="block text-xs font-medium text-foreground"
          >
            Manufacturer
          </label>
          <input
            id="asset-manufacturer-input"
            type="text"
            maxLength={120}
            placeholder="Enter manufacturer"
            data-testid="asset-manufacturer-input"
            {...register('manufacturer')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.manufacturer && (
            <p className="text-xs text-destructive">{errors.manufacturer.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="asset-model-input" className="block text-xs font-medium text-foreground">
            Model
          </label>
          <input
            id="asset-model-input"
            type="text"
            maxLength={120}
            placeholder="Enter model"
            data-testid="asset-model-input"
            {...register('model')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.model && <p className="text-xs text-destructive">{errors.model.message}</p>}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-serial-number-input"
            className="block text-xs font-medium text-foreground"
          >
            Serial Number
          </label>
          <input
            id="asset-serial-number-input"
            type="text"
            maxLength={120}
            placeholder="Enter serial number"
            data-testid="asset-serial-number-input"
            {...register('serial_number')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {errors.serial_number && (
            <p className="text-xs text-destructive">{errors.serial_number.message}</p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="asset-year-input" className="block text-xs font-medium text-foreground">
            Year of Manufacture
          </label>
          <input
            id="asset-year-input"
            type="number"
            min={1900}
            max={2100}
            step={1}
            inputMode="numeric"
            placeholder="Enter year (1900–2100)"
            data-testid="asset-year-input"
            {...register('year_of_manufacture')}
            className={`h-10 w-full rounded-md border bg-background px-3 font-mono text-sm tabular-nums text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              errors.year_of_manufacture ? 'border-destructive' : 'border-input'
            }`}
          />
          {errors.year_of_manufacture && (
            <p className="text-xs text-destructive">{errors.year_of_manufacture.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="asset-criticality-select"
            className="block text-xs font-medium text-foreground"
          >
            Criticality Rating
          </label>
          <select
            id="asset-criticality-select"
            data-testid="asset-criticality-select"
            {...register('criticality_rating')}
            className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <option value="">Select criticality rating (Optional)</option>
            {CRITICALITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </section>
  );
};
