/**
 * LocationOverviewTab Component.
 * High-density metadata layout surfacing:
 * - Identification & Categorization
 * - Hierarchical Context & Resolved Site
 * - Operational & Departmental Attributes
 * - Audit Trail & Concurrency Metadata
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Barcode,
  Building,
  FileText,
  FolderTree,
  ShieldCheck,
  Tag,
} from 'lucide-react';
import type { LocationDetail } from '@/features/locations/types/location.types';

export interface LocationOverviewTabProps {
  location: LocationDetail;
}

export const LocationOverviewTab: React.FC<LocationOverviewTabProps> = ({
  location,
}) => {
  const navigate = useNavigate();

  const formatDate = (isoString?: string | null) => {
    if (!isoString) return '—';
    try {
      const d = new Date(isoString);
      return d.toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return isoString;
    }
  };

  // Find parent breadcrumb if exists
  const parentCrumb =
    location.breadcrumbs && location.breadcrumbs.length > 1
      ? location.breadcrumbs[location.breadcrumbs.length - 2]
      : null;

  return (
    <div className="space-y-6">
      {/* Description Callout if present */}
      {location.description && (
        <div className="rounded-lg border border-border bg-card p-4 shadow-xs">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground font-mono flex items-center gap-1.5 mb-2">
            <FileText className="h-4 w-4 text-primary" />
            Description & Notes
          </h3>
          <p className="text-sm text-foreground whitespace-pre-wrap leading-relaxed">
            {location.description}
          </p>
        </div>
      )}

      {/* Grid of Key Metadata Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Card 1: Core Identification */}
        <div className="rounded-lg border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground font-mono flex items-center gap-2 border-b border-border/80 pb-2">
            <Tag className="h-4 w-4 text-primary" />
            Identification & Type
          </h3>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Location Name</dt>
              <dd className="mt-0.5 font-medium text-foreground">{location.name}</dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Location Code</dt>
              <dd className="mt-0.5 font-mono font-semibold text-foreground">
                {location.location_code}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Type Name</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {location.type_name || location.type_code}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Type Code</dt>
              <dd className="mt-0.5 font-mono text-muted-foreground">
                {location.type_code}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Lifecycle Status</dt>
              <dd className="mt-0.5 font-mono font-semibold text-foreground">
                {location.status}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Record Version</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                v{location.version}
              </dd>
            </div>
          </dl>
        </div>

        {/* Card 2: Hierarchy & Location Context */}
        <div className="rounded-lg border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground font-mono flex items-center gap-2 border-b border-border/80 pb-2">
            <FolderTree className="h-4 w-4 text-primary" />
            Hierarchy & Location Context
          </h3>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
            <div className="col-span-2">
              <dt className="text-muted-foreground">Parent Location</dt>
              <dd className="mt-0.5">
                {parentCrumb ? (
                  <button
                    type="button"
                    onClick={() => navigate(`/locations/${parentCrumb.id}`)}
                    className="font-medium text-primary hover:underline flex items-center gap-1.5"
                  >
                    <span>{parentCrumb.name}</span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      ({parentCrumb.location_code})
                    </span>
                  </button>
                ) : (
                  <span className="font-mono text-muted-foreground">
                    None (Root Level Location)
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Resolved Site</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {location.resolved_site_name || 'No Site ancestor'}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Resolved Site Code</dt>
              <dd className="mt-0.5 font-mono text-muted-foreground">
                {location.resolved_site_code || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Configured Timezone</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {location.timezone || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Effective Resolved Timezone</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {location.resolved_timezone || location.timezone || '—'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Card 3: Operational & Department Attributes */}
        <div className="rounded-lg border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground font-mono flex items-center gap-2 border-b border-border/80 pb-2">
            <Building className="h-4 w-4 text-primary" />
            Operations & Department
          </h3>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
            <div className="col-span-2">
              <dt className="text-muted-foreground">Owning Department</dt>
              <dd className="mt-0.5 font-medium text-foreground">
                {location.department_name || (
                  <span className="text-muted-foreground">Not assigned</span>
                )}
              </dd>
            </div>

            <div className="col-span-2">
              <dt className="text-muted-foreground">Physical Address</dt>
              <dd className="mt-0.5 text-foreground leading-relaxed whitespace-pre-line">
                {location.address || (
                  <span className="text-muted-foreground">None provided</span>
                )}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Barcode / RFID Tag</dt>
              <dd className="mt-0.5 font-mono font-medium text-foreground flex items-center gap-1.5">
                <Barcode className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span>{location.barcode_value || '—'}</span>
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Sort Order</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {location.sort_order}
              </dd>
            </div>
          </dl>
        </div>

        {/* Card 4: Audit & Concurrency Provenance */}
        <div className="rounded-lg border border-border bg-card p-5 shadow-xs space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground font-mono flex items-center gap-2 border-b border-border/80 pb-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            Audit & System Metadata
          </h3>

          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Created At</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {formatDate(location.created_at)}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Last Updated</dt>
              <dd className="mt-0.5 font-mono text-foreground">
                {formatDate(location.updated_at)}
              </dd>
            </div>

            {location.archived_at && (
              <div className="col-span-2">
                <dt className="text-muted-foreground text-destructive">
                  Archived Timestamp
                </dt>
                <dd className="mt-0.5 font-mono text-destructive">
                  {formatDate(location.archived_at)}
                </dd>
              </div>
            )}

            <div>
              <dt className="text-muted-foreground">Created By User ID</dt>
              <dd className="mt-0.5 font-mono text-muted-foreground text-[11px] truncate">
                {location.created_by_user_id || 'System'}
              </dd>
            </div>

            <div>
              <dt className="text-muted-foreground">Updated By User ID</dt>
              <dd className="mt-0.5 font-mono text-muted-foreground text-[11px] truncate">
                {location.updated_by_user_id || 'System'}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
};
