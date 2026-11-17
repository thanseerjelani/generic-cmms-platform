/**
 * LocationDetailsHeader Component.
 * Surfaces:
 * - Location name, code, type badge, status pill, and resolved site.
 * - Interactive breadcrumbs trail to ancestor locations.
 * - Primary actions: Edit Location (guarded by locations.update),
 *   Move Location (guarded by locations.move), and Back to Locations.
 */

import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Edit3, FolderTree, MapPin, Move } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { LocationDetail } from '@/features/locations/types/location.types';

export interface LocationDetailsHeaderProps {
  location: LocationDetail;
  canEdit?: boolean;
  canMove?: boolean;
  onOpenEdit: () => void;
  onOpenMove: () => void;
}

const statusBadgeClasses: Record<string, string> = {
  ACTIVE: 'text-success bg-success/10 border-success/30',
  INACTIVE: 'text-warning bg-warning/10 border-warning/30',
  ARCHIVED: 'text-destructive bg-destructive/10 border-destructive/30',
};

export const LocationDetailsHeader: React.FC<LocationDetailsHeaderProps> = ({
  location,
  canEdit = false,
  canMove = false,
  onOpenEdit,
  onOpenMove,
}) => {
  const navigate = useNavigate();

  const statusClass =
    statusBadgeClasses[location.status] ??
    'text-muted-foreground bg-muted border-border';

  const isArchived = location.status === 'ARCHIVED';

  return (
    <div className="border-b border-border bg-card px-4 py-4 sm:px-6 shadow-sm">
      {/* Top row: Navigation breadcrumbs & Back link */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
        {/* Breadcrumbs Trail */}
        <nav
          aria-label="Location hierarchy breadcrumbs"
          className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
        >
          <button
            type="button"
            onClick={() => navigate('/locations')}
            className="hover:text-foreground hover:underline transition-colors flex items-center gap-1"
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Locations</span>
          </button>

          {location.breadcrumbs && location.breadcrumbs.length > 0 && (
            <>
              {location.breadcrumbs.map((crumb) => {
                const isCurrent = crumb.id === location.id;
                return (
                  <React.Fragment key={crumb.id}>
                    <ChevronRight className="h-3 w-3 text-muted-foreground/60 shrink-0" />
                    {isCurrent ? (
                      <span className="font-semibold text-foreground truncate max-w-[200px]">
                        {crumb.name}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => navigate(`/locations/${crumb.id}`)}
                        className="hover:text-foreground hover:underline transition-colors truncate max-w-[160px]"
                        title={`${crumb.name} (${crumb.location_code})`}
                      >
                        {crumb.name}
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </>
          )}
        </nav>

        {/* Back Button */}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/locations')}
          className="h-8 text-xs text-muted-foreground hover:text-foreground"
          leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}
        >
          Back to Explorer
        </Button>
      </div>

      {/* Main Title & Action Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        {/* Identity & Badges */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <MapPin className="h-5 w-5 text-primary shrink-0" />
              <span>{location.name}</span>
            </h1>

            {/* Status Pill */}
            <span
              className={`inline-flex items-center rounded-md border px-2.5 py-0.5 font-mono text-xs uppercase font-semibold tracking-wide ${statusClass}`}
            >
              {location.status}
            </span>

            {/* Type Badge */}
            <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2.5 py-0.5 font-mono text-xs text-foreground font-medium">
              {location.type_name || location.type_code}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {/* Code */}
            <span className="flex items-center gap-1">
              <span className="text-muted-foreground/70">Code:</span>
              <span className="font-mono font-semibold text-foreground">
                {location.location_code}
              </span>
            </span>

            {/* Resolved Site */}
            {location.resolved_site_name && (
              <span className="flex items-center gap-1 border-l border-border pl-3">
                <span className="text-muted-foreground/70">Site:</span>
                <span className="font-medium text-foreground">
                  {location.resolved_site_name}
                </span>
                {location.resolved_site_code && (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    ({location.resolved_site_code})
                  </span>
                )}
              </span>
            )}

            {/* Version */}
            <span className="flex items-center gap-1 border-l border-border pl-3">
              <span className="text-muted-foreground/70">Version:</span>
              <span className="font-mono text-foreground font-semibold">
                v{location.version}
              </span>
            </span>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2">
          {canMove && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenMove}
              disabled={isArchived}
              leftIcon={<Move className="h-3.5 w-3.5" />}
              title={
                isArchived
                  ? 'Cannot move an archived location'
                  : 'Reparent this location to another node or root'
              }
            >
              Move Location
            </Button>
          )}

          {canEdit && (
            <Button
              variant="primary"
              size="sm"
              onClick={onOpenEdit}
              disabled={isArchived}
              leftIcon={<Edit3 className="h-3.5 w-3.5" />}
              title={
                isArchived
                  ? 'Cannot edit an archived location'
                  : 'Edit location metadata'
              }
            >
              Edit Details
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};
