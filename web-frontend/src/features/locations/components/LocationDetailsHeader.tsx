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
import {
  Archive,
  ArrowLeft,
  ChevronRight,
  Edit3,
  Eye,
  FolderTree,
  GitBranch,
  LayoutGrid,
  MapPin,
  Move,
  Play,
  PowerOff,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import type { LocationDetail } from '@/features/locations/types/location.types';

export interface LocationDetailsHeaderProps {
  location: LocationDetail;
  canEdit?: boolean;
  canMove?: boolean;
  canDeactivate?: boolean;
  canReactivate?: boolean;
  canArchive?: boolean;
  canDeactivateSubtree?: boolean;
  canArchiveSubtree?: boolean;
  onOpenEdit: () => void;
  onOpenMove: () => void;
  onOpenDeactivate?: () => void;
  onOpenReactivate?: () => void;
  onOpenArchive?: () => void;
  onOpenSubtreeDeactivate?: () => void;
  onOpenSubtreeArchive?: () => void;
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
  canDeactivate = false,
  canReactivate = false,
  canArchive = false,
  canDeactivateSubtree = false,
  canArchiveSubtree = false,
  onOpenEdit,
  onOpenMove,
  onOpenDeactivate,
  onOpenReactivate,
  onOpenArchive,
  onOpenSubtreeDeactivate,
  onOpenSubtreeArchive,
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
                        onClick={() => navigate(`/locations/${encodeURIComponent(crumb.location_code)}`)}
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
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`/locations/${encodeURIComponent(location.location_code)}/3d`)}
            leftIcon={<Eye className="h-3.5 w-3.5" />}
            data-testid="header-view-3d-btn"
            title="View this location and its assets in 3D"
          >
            3D View
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate(`/locations/${location.id}/isometric`)}
            leftIcon={<LayoutGrid className="h-3.5 w-3.5" />}
            data-testid="header-isometric-view-btn"
            title="Open Isometric Shopfloor View for this location"
          >
            Isometric View
          </Button>

          {/* Subtree actions */}
          {location.status === 'ACTIVE' && canDeactivateSubtree && onOpenSubtreeDeactivate && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenSubtreeDeactivate}
              leftIcon={<GitBranch className="h-3.5 w-3.5" />}
              data-testid="header-deactivate-subtree-btn"
              title="Deactivate this location and its entire eligible subtree"
            >
              Deactivate Subtree
            </Button>
          )}

          {location.status === 'INACTIVE' && canArchiveSubtree && onOpenSubtreeArchive && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenSubtreeArchive}
              leftIcon={<GitBranch className="h-3.5 w-3.5" />}
              data-testid="header-archive-subtree-btn"
              title="Archive this location and its entire eligible inactive subtree"
            >
              Archive Subtree
            </Button>
          )}

          {/* Individual lifecycle actions */}
          {location.status === 'ACTIVE' && canDeactivate && onOpenDeactivate && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenDeactivate}
              leftIcon={<PowerOff className="h-3.5 w-3.5 text-warning" />}
              data-testid="header-deactivate-btn"
              title="Transition location from ACTIVE to INACTIVE"
            >
              Deactivate
            </Button>
          )}

          {location.status === 'INACTIVE' && canReactivate && onOpenReactivate && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenReactivate}
              leftIcon={<Play className="h-3.5 w-3.5 text-success" />}
              data-testid="header-reactivate-btn"
              title="Transition location from INACTIVE to ACTIVE"
            >
              Reactivate
            </Button>
          )}

          {location.status === 'INACTIVE' && canArchive && onOpenArchive && (
            <Button
              variant="destructive"
              size="sm"
              onClick={onOpenArchive}
              leftIcon={<Archive className="h-3.5 w-3.5" />}
              data-testid="header-archive-btn"
              title="Permanently archive this inactive location"
            >
              Archive
            </Button>
          )}

          {canMove && (
            <Button
              variant="outline"
              size="sm"
              onClick={onOpenMove}
              disabled={isArchived}
              leftIcon={<Move className="h-3.5 w-3.5" />}
              data-testid="header-move-btn"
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
              data-testid="header-edit-btn"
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
