/**
 * LocationTypeSelect Component.
 * Dynamically renders Location Types from backend catalogue with root capability badges.
 * Never hardcodes type list or transition rules.
 */

import React from 'react';
import type { LocationType } from '@/features/locations/types/location.types';

export interface LocationTypeSelectProps {
  id?: string;
  name?: string;
  value: string;
  onChange: (value: string) => void;
  locationTypes: LocationType[] | undefined;
  isLoading?: boolean;
  disabled?: boolean;
  error?: string;
  className?: string;
}

export const LocationTypeSelect: React.FC<LocationTypeSelectProps> = ({
  id = 'location-type-select',
  value,
  onChange,
  locationTypes,
  isLoading,
  disabled,
  error,
  className = '',
}) => {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between">
        <label
          htmlFor={id}
          className="text-xs font-semibold text-foreground flex items-center gap-1"
        >
          <span>Location Type</span>
          <span className="text-destructive">*</span>
        </label>
      </div>

      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled || isLoading}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`h-9 w-full rounded-md border bg-background px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 ${
          error ? 'border-destructive' : 'border-border'
        }`}
      >
        <option value="">
          {isLoading ? 'Loading location types...' : '— Select Location Type —'}
        </option>
        {locationTypes
          ?.filter((t) => t.is_active)
          .map((type) => (
            <option key={type.id} value={type.id}>
              {type.name} ({type.code}) {type.is_root_type ? '• [Root Capable]' : ''}
            </option>
          ))}
      </select>

      {error && (
        <p id={`${id}-error`} className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
};
