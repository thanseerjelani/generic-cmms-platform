/**
 * Collapsible Location Zone Filter panel overlaid on the 3D Floor viewport.
 * Clicking any zone smoothly zooms the 3D camera onto that location group.
 */

import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import type { FloorZone3D } from '@/features/location-3d/types/location-3d.types';

export interface Floor3DZoneLegendProps {
  zones: FloorZone3D[];
  activeZoneId: string | null;
  totalAssets: number;
  onSelectZone: (zoneLocationId: string | null) => void;
}

export const Floor3DZoneLegend: React.FC<Floor3DZoneLegendProps> = ({
  zones,
  activeZoneId,
  totalAssets,
  onSelectZone,
}) => {
  const [isOpen, setIsOpen] = useState(true);

  if (zones.length === 0) return null;

  return (
    <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-start gap-2">
      {isOpen && (
        <div
          className="pointer-events-auto w-60 max-h-[60vh] overflow-y-auto rounded-lg border border-border bg-card/95 p-3 shadow-card-elevated backdrop-blur-sm space-y-2"
          data-testid="floor-3d-zone-legend"
        >
          <div className="flex items-center justify-between border-b border-border pb-1.5">
            <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Location Zones ({zones.length})
            </span>
          </div>

          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectZone(null)}
              data-testid="zone-filter-all"
              className={`flex w-full items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                activeZoneId === null
                  ? 'border-primary bg-primary/10 text-primary font-semibold'
                  : 'border-transparent bg-muted/40 text-foreground hover:bg-muted'
              }`}
            >
              <span className="truncate">All Visible Zones</span>
              <span className="font-mono tabular-nums text-[11px] font-bold">{totalAssets}</span>
            </button>

            {zones.map((zone) => {
              const isSelected = activeZoneId === zone.locationId;
              return (
                <button
                  key={zone.locationId}
                  type="button"
                  onClick={() =>
                    onSelectZone(isSelected ? null : zone.locationId)
                  }
                  data-testid={`zone-filter-${zone.locationId}`}
                  title={`Zoom to ${zone.name} (${zone.assetCount} assets)`}
                  className={`flex w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? 'border-primary bg-primary/10 text-foreground font-semibold'
                      : 'border-transparent bg-muted/40 text-foreground hover:bg-muted'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: zone.color }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="truncate leading-tight">{zone.name}</p>
                      <p className="font-mono text-[10px] uppercase text-muted-foreground">
                        {zone.typeName || zone.typeCode}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-[11px] font-bold shrink-0 text-muted-foreground">
                    {zone.assetCount}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={isOpen ? 'Collapse location zones panel' : 'Expand location zones panel'}
        className="pointer-events-auto inline-flex items-center gap-1 rounded-md border border-border bg-card/95 px-2.5 py-1.5 text-xs font-medium text-foreground shadow-card backdrop-blur-sm hover:bg-muted transition-colors"
      >
        {isOpen ? (
          <>
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Hide</span>
          </>
        ) : (
          <>
            <span>Zones ({zones.length})</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </>
        )}
      </button>
    </div>
  );
};
