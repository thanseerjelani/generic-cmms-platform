/**
 * AssetOverviewCards — Renders the structured specification sections on the Asset Details page.
 * Handles null optional fields gracefully and provides navigation links for parent assets.
 */

import React from 'react';
import { Link } from 'react-router-dom';
import {
  Boxes,
  Calendar,
  Cpu,
  FolderTree,
  Gauge,
  MapPin,
  Wrench,
} from 'lucide-react';
import {
  AssetCriticalityBadge,
  AssetLevelBadge,
  AssetStatusBadge,
} from '@/features/assets/components/AssetStatusBadge';
import { AssetDocumentsSection } from '@/features/assets/components/details/AssetDocumentsSection';
import { formatDateOnly } from '@/features/assets/utils/asset-view.utils';
import type { AssetDetail } from '@/features/assets/types/asset.types';

export interface AssetOverviewCardsProps {
  asset: AssetDetail;
}

export const AssetOverviewCards: React.FC<AssetOverviewCardsProps> = ({ asset }) => {
  return (
    <div className="space-y-5" data-testid="asset-overview-cards">
      {/* ── Section 1: Basic Information ──────────────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-basic-info"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
            <Boxes className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">Basic Information</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Asset Name</div>
            <div className="mt-0.5 text-sm font-semibold text-foreground">{asset.name}</div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Asset Code</div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-primary">
              {asset.asset_code}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Operational Status</div>
            <div className="mt-1">
              <AssetStatusBadge status={asset.status} />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Asset Level</div>
            <div className="mt-1">
              <AssetLevelBadge level={asset.asset_level} />
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Category</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-sm font-medium text-foreground">
              {asset.category ? (
                <>
                  <span>{asset.category.name}</span>
                  {asset.category.is_system_defined && (
                    <span
                      className="inline-flex items-center rounded border border-border/60 bg-muted px-1.5 py-0.2 font-mono text-[9px] font-semibold uppercase text-muted-foreground"
                      data-testid="detail-category-system-badge"
                    >
                      System
                    </span>
                  )}
                </>
              ) : (
                <span className="italic text-muted-foreground">Unassigned</span>
              )}
            </div>
          </div>
        </div>

        {/* Description & Technical Specifications */}
        <div className="grid grid-cols-1 gap-4 border-t border-border pt-3 sm:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Description</div>
            <p className="mt-1 text-xs text-foreground whitespace-pre-wrap">
              {asset.description || <span className="italic text-muted-foreground">None</span>}
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Technical Specifications</div>
            <p className="mt-1 text-xs font-mono text-foreground whitespace-pre-wrap">
              {asset.technical_specifications || (
                <span className="italic font-sans text-muted-foreground">Not specified</span>
              )}
            </p>
          </div>
        </div>
      </section>

      {/* ── Section 2: Location and Organization ───────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-location-org"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <MapPin className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">
            Location & Organization
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Physical Location</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {asset.location ? (
                <div>
                  <span>{asset.location.name}</span>
                  <div className="font-mono text-xs text-muted-foreground">
                    Code: {asset.location.location_code}
                  </div>
                </div>
              ) : (
                <span className="italic text-muted-foreground">No Location Assigned</span>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Department</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {asset.department ? (
                <span>{asset.department.name}</span>
              ) : (
                <span className="italic text-muted-foreground">No Department Assigned</span>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Parent Asset</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {asset.parent ? (
                <Link
                  to={`/assets/${asset.parent.id}`}
                  className="inline-flex items-center gap-1.5 text-primary hover:underline"
                  data-testid="detail-parent-link"
                >
                  <FolderTree className="h-3.5 w-3.5" />
                  <span>{asset.parent.name}</span>
                  <span className="font-mono text-xs">({asset.parent.asset_code})</span>
                </Link>
              ) : (
                <span className="italic text-muted-foreground">Root Asset (No Parent)</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 3: Equipment Details ───────────────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-equipment-details"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-accent/30 bg-accent/10 text-accent">
            <Cpu className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">Equipment Details</h2>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Manufacturer</div>
            <div className="mt-0.5 text-sm text-foreground">
              {asset.manufacturer || <span className="italic text-muted-foreground">—</span>}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Model</div>
            <div className="mt-0.5 text-sm text-foreground">
              {asset.model || <span className="italic text-muted-foreground">—</span>}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Serial Number</div>
            <div className="mt-0.5 font-mono text-sm text-foreground">
              {asset.serial_number || <span className="italic font-sans text-muted-foreground">—</span>}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Year of Manufacture</div>
            <div className="mt-0.5 font-mono text-sm text-foreground">
              {asset.year_of_manufacture || <span className="italic font-sans text-muted-foreground">—</span>}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Criticality</div>
            <div className="mt-1">
              {asset.criticality_rating ? (
                <AssetCriticalityBadge criticality={asset.criticality_rating} />
              ) : (
                <span className="italic text-xs text-muted-foreground">Unassigned</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 4: Dates & Timeline ────────────────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-dates-timeline"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-success/30 bg-success/10 text-success">
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">Dates & Timeline</h2>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Installation Date</div>
            <div className="mt-0.5 font-mono text-xs text-foreground">
              {formatDateOnly(asset.installation_date)}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Commissioning Date</div>
            <div className="mt-0.5 font-mono text-xs text-foreground">
              {formatDateOnly(asset.commissioning_date)}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Last Maintenance Date</div>
            <div className="mt-0.5 font-mono text-xs text-foreground">
              {formatDateOnly(asset.last_maintenance_date)}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Next Maintenance Date</div>
            <div className="mt-0.5 font-mono text-xs text-foreground">
              {formatDateOnly(asset.next_maintenance_date)}
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 5: Maintenance Information ─────────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-maintenance-info"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-warning/30 bg-warning/10 text-warning">
            <Wrench className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">
            Maintenance Information
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Maintenance Type</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {asset.maintenance_type ? (
                <span className="font-mono">{asset.maintenance_type}</span>
              ) : (
                <span className="italic text-muted-foreground">Not Specified</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 6: Performance Metrics ─────────────────────────────────── */}
      <section
        className="space-y-4 rounded-lg border border-border bg-card p-5 shadow-card"
        data-testid="card-performance-metrics"
      >
        <div className="flex items-center gap-2 border-b border-border pb-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-base font-bold text-foreground">Performance Metrics</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Planned Production Time (hrs)
            </div>
            <div className="mt-0.5 font-mono text-sm text-foreground">
              {asset.planned_production_time_hours != null ? (
                `${asset.planned_production_time_hours} hrs`
              ) : (
                <span className="italic font-sans text-muted-foreground">—</span>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Ideal Cycle Time (min)</div>
            <div className="mt-0.5 font-mono text-sm text-foreground">
              {asset.ideal_cycle_time_minutes != null ? (
                `${asset.ideal_cycle_time_minutes} min`
              ) : (
                <span className="italic font-sans text-muted-foreground">—</span>
              )}
            </div>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">Design Capacity</div>
            <div className="mt-0.5 font-mono text-sm text-foreground">
              {asset.design_capacity != null ? (
                `${asset.design_capacity} ${asset.capacity_unit || ''}`.trim()
              ) : (
                <span className="italic font-sans text-muted-foreground">—</span>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* ── Section 7: Documents (Interactive AM-4C.1) ────────────────────── */}
      <AssetDocumentsSection asset={asset} />
    </div>
  );
};
