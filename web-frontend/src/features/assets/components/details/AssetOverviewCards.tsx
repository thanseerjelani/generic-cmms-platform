/**
 * AssetOverviewCards — Compact Bento Grid specification cards on Asset Details.
 * Preserves structured telemetry formatting, null handling, and parent navigation links.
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
    <div className="space-y-4" data-testid="asset-overview-cards">
      {/* ── Top 2x2 Bento Grid ──────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Card 1: Equipment & Specs */}
        <section
          className="flex flex-col justify-between space-y-3.5 rounded-lg border border-border bg-card p-4 shadow-card"
          data-testid="card-equipment-details"
        >
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md border border-accent/30 bg-accent/10 text-accent">
              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-sm font-bold text-foreground">Equipment & Specs</h2>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Manufacturer</dt>
              <dd className="font-medium text-foreground text-right">
                {asset.manufacturer || <span className="italic text-muted-foreground">—</span>}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Model</dt>
              <dd className="font-medium text-foreground text-right">
                {asset.model || <span className="italic text-muted-foreground">—</span>}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Serial Number</dt>
              <dd className="font-mono text-foreground text-right">
                {asset.serial_number || (
                  <span className="italic font-sans text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Year of Manufacture</dt>
              <dd className="font-mono tabular-nums text-foreground text-right">
                {asset.year_of_manufacture || (
                  <span className="italic font-sans text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 pt-0.5">
              <dt className="text-muted-foreground">Criticality</dt>
              <dd>
                {asset.criticality_rating ? (
                  <AssetCriticalityBadge criticality={asset.criticality_rating} />
                ) : (
                  <span className="italic text-muted-foreground">Unassigned</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Card 2: Location & Hierarchy */}
        <section
          className="flex flex-col justify-between space-y-3.5 rounded-lg border border-border bg-card p-4 shadow-card"
          data-testid="card-location-org"
        >
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-sm font-bold text-foreground">
              Location & Hierarchy
            </h2>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground shrink-0">Physical Location</dt>
              <dd className="text-right font-medium text-foreground">
                {asset.location ? (
                  <div>
                    <span>{asset.location.name}</span>
                    <div className="font-mono text-[11px] text-muted-foreground">
                      Code: {asset.location.location_code}
                    </div>
                  </div>
                ) : (
                  <span className="italic text-muted-foreground">No Location Assigned</span>
                )}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-3">
              <dt className="text-muted-foreground shrink-0">Parent Asset</dt>
              <dd className="text-right font-medium text-foreground">
                {asset.parent ? (
                  <Link
                    to={`/assets/${asset.parent.id}`}
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                    data-testid="detail-parent-link"
                  >
                    <FolderTree className="h-3 w-3 shrink-0" />
                    <span>{asset.parent.name}</span>
                    <span className="font-mono text-[11px]">({asset.parent.asset_code})</span>
                  </Link>
                ) : (
                  <span className="italic text-muted-foreground">Root Asset (No Parent)</span>
                )}
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Asset Level</dt>
              <dd>
                <AssetLevelBadge level={asset.asset_level} />
              </dd>
            </div>

            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Category</dt>
              <dd className="flex items-center gap-1.5 font-medium text-foreground">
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
              </dd>
            </div>
          </dl>
        </section>

        {/* Card 3: Dates & Maintenance */}
        <section
          className="flex flex-col justify-between space-y-3.5 rounded-lg border border-border bg-card p-4 shadow-card"
          data-testid="card-dates-timeline"
        >
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md border border-success/30 bg-success/10 text-success">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-sm font-bold text-foreground">Dates & Maintenance</h2>
          </div>

          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Installation Date</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatDateOnly(asset.installation_date)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Commissioning Date</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatDateOnly(asset.commissioning_date)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Last Maintenance</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatDateOnly(asset.last_maintenance_date)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Next Maintenance</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {formatDateOnly(asset.next_maintenance_date)}
              </dd>
            </div>
            <div
              className="flex items-center justify-between gap-3 border-t border-border pt-2"
              data-testid="card-maintenance-info"
            >
              <dt className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Wrench className="h-3 w-3 text-warning" aria-hidden="true" />
                <span>Maintenance Type</span>
              </dt>
              <dd className="font-medium text-foreground">
                {asset.maintenance_type ? (
                  <span className="rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px]">
                    {asset.maintenance_type}
                  </span>
                ) : (
                  <span className="italic text-muted-foreground">Not Specified</span>
                )}
              </dd>
            </div>
          </dl>
        </section>

        {/* Card 4: Performance Metrics */}
        <section
          className="flex flex-col justify-between space-y-3.5 rounded-lg border border-border bg-card p-4 shadow-card"
          data-testid="card-performance-metrics"
        >
          <div className="flex items-center gap-2 border-b border-border pb-2.5">
            <div className="flex h-6 w-6 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
              <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-sm font-bold text-foreground">Performance Metrics</h2>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Planned Production Time</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {asset.planned_production_time_hours != null ? (
                  `${asset.planned_production_time_hours} hrs`
                ) : (
                  <span className="italic font-sans text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Ideal Cycle Time</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {asset.ideal_cycle_time_minutes != null ? (
                  `${asset.ideal_cycle_time_minutes} min`
                ) : (
                  <span className="italic font-sans text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted-foreground">Design Capacity</dt>
              <dd className="font-mono tabular-nums text-foreground">
                {asset.design_capacity != null ? (
                  `${asset.design_capacity} ${asset.capacity_unit || ''}`.trim()
                ) : (
                  <span className="italic font-sans text-muted-foreground">—</span>
                )}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-border pt-2">
              <dt className="text-muted-foreground">Operational Status</dt>
              <dd>
                <AssetStatusBadge status={asset.status} />
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* ── Compact Description & Technical Specifications Card ───────────────── */}
      <section
        className="space-y-3 rounded-lg border border-border bg-card p-4 shadow-card"
        data-testid="card-basic-info"
      >
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2.5">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-md border border-info/30 bg-info/10 text-info">
              <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <h2 className="font-display text-sm font-bold text-foreground">
              Description & Technical Specifications
            </h2>
          </div>
          <span className="font-mono text-[11px] font-semibold text-primary">
            {asset.asset_code}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <div className="text-xs font-medium text-muted-foreground">Description</div>
            <p className="mt-1 text-xs text-foreground whitespace-pre-wrap">
              {asset.description || <span className="italic text-muted-foreground">None</span>}
            </p>
          </div>

          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Technical Specifications
            </div>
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
            <div className="text-xs font-medium text-muted-foreground">Parent Asset</div>
            <div className="mt-0.5 text-sm font-medium text-foreground">
              {asset.parent ? (
                <Link
                  to={`/assets/${encodeURIComponent(asset.parent.asset_code)}`}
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
