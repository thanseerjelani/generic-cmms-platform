/**
 * Collapsible Location Zone Filter panel overlaid on the 3D Floor viewport.
 * Clicking any zone or nested sub-zone smoothly zooms the camera onto that group;
 * clicking "Open" steps into its deeper hierarchy levels.
 */

import React, { useState } from 'react';
import { ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Layers } from 'lucide-react';
import type { FloorZone3D } from '@/features/location-3d/types/location-3d.types';

export interface Floor3DZoneLegendProps {
  zones: FloorZone3D[];
  activeZoneId: string | null;
  totalAssets: number;
  onSelectZone: (zoneLocationId: string | null) => void;
  onDrillDownZone?: (zoneLocationId: string) => void;
  onStepUp?: () => void;
}

export const Floor3DZoneLegend: React.FC<Floor3DZoneLegendProps> = ({
  zones,
  activeZoneId,
  totalAssets,
  onSelectZone,
  onDrillDownZone,
  onStepUp,
}) => {
  const [isOpen, setIsOpen] = useState(true);

  if (zones.length === 0) return null;

  return (
    <div className="pointer-events-none absolute top-3 left-3 z-20 flex items-start gap-2">
      {isOpen && (
        <div
          className="pointer-events-auto w-64 max-h-[62vh] overflow-y-auto rounded-lg border border-border bg-card/95 p-3 shadow-card-elevated backdrop-blur-sm space-y-2"
          data-testid="floor-3d-zone-legend"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border pb-1.5">
            <span className="inline-flex items-center gap-1.5 font-display text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              <Layers className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              Location Zones ({zones.length})
            </span>

            {onStepUp && (
              <button
                type="button"
                onClick={onStepUp}
                data-testid="zone-step-up"
                title="Go up one hierarchy level"
                className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[10px] font-medium text-foreground hover:bg-muted transition-colors"
              >
                <ArrowUp className="h-3 w-3" aria-hidden="true" />
                Up
              </button>
            )}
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
              const hasSelectedSub = zone.subZones.some((s) => s.locationId === activeZoneId);
              const showSubList =
                zone.subZones.length > 0 &&
                (isSelected || hasSelectedSub || zones.length <= 2);

              return (
                <div key={zone.locationId} className="space-y-1">
                  <div
                    className={`flex items-center gap-1 rounded-md border transition-colors ${
                      isSelected
                        ? 'border-primary bg-primary/10 text-foreground font-semibold'
                        : 'border-transparent bg-muted/40 text-foreground hover:bg-muted'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectZone(isSelected ? null : zone.locationId)}
                      data-testid={`zone-filter-${zone.locationId}`}
                      title={`Zoom to ${zone.name} (${zone.assetCount} assets)`}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2.5 py-1.5 text-left text-xs"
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
                            {zone.subZones.length > 0 && !zone.isDirectFallback
                              ? ` • ${zone.subZones.length} sub`
                              : ''}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-[11px] font-bold shrink-0 text-muted-foreground">
                        {zone.assetCount}
                      </span>
                    </button>

                    {zone.hasChildren && !zone.isDirectFallback && onDrillDownZone && (
                      <button
                        type="button"
                        onClick={() => onDrillDownZone(zone.locationId)}
                        data-testid={`zone-drill-${zone.locationId}`}
                        title={`Step inside ${zone.name}`}
                        aria-label={`Step inside ${zone.name}`}
                        className="mr-1.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border border-border/70 bg-background/80 text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                      >
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {showSubList && (
                    <div className="ml-3 space-y-1 border-l border-border pl-2">
                      {zone.subZones.map((sub) => {
                        const isSubSelected = activeZoneId === sub.locationId;
                        return (
                          <div
                            key={sub.locationId}
                            className={`flex items-center gap-1 rounded border transition-colors ${
                              isSubSelected
                                ? 'border-primary bg-primary/10 font-semibold text-foreground'
                                : 'border-transparent bg-muted/25 text-foreground hover:bg-muted/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                onSelectZone(isSubSelected ? zone.locationId : sub.locationId)
                              }
                              data-testid={`zone-filter-${sub.locationId}`}
                              title={`Zoom to ${sub.name} (${sub.assetCount} assets)`}
                              className="flex min-w-0 flex-1 items-center justify-between gap-1.5 px-2 py-1 text-left text-[11px]"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-sm"
                                  style={{ backgroundColor: sub.color }}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <p className="truncate leading-tight">{sub.name}</p>
                                  <p className="font-mono text-[9px] uppercase text-muted-foreground">
                                    {sub.typeName || sub.typeCode}
                                  </p>
                                </div>
                              </div>
                              <span className="font-mono tabular-nums text-[10px] font-bold shrink-0 text-muted-foreground">
                                {sub.assetCount}
                              </span>
                            </button>

                            {sub.hasChildren && !sub.isDirectFallback && onDrillDownZone && (
                              <button
                                type="button"
                                onClick={() => onDrillDownZone(sub.locationId)}
                                data-testid={`zone-drill-${sub.locationId}`}
                                title={`Step inside ${sub.name}`}
                                aria-label={`Step inside ${sub.name}`}
                                className="mr-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-border/70 bg-background/80 text-muted-foreground hover:border-primary hover:text-primary transition-colors"
                              >
                                <ArrowRight className="h-3 w-3" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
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
