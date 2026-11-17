/**
 * Breadcrumbs indicating the ancestor hierarchy of the selected location.
 * Derives paths strictly from the verified recursive tree data.
 */

import React from 'react';
import { ChevronRight, Home, MapPin } from 'lucide-react';
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import { findPathInTree } from '@/features/locations/utils/treeTraversal';

export interface LocationBreadcrumbsProps {
  selectedLocationId: string | null;
  treeData: LocationTreeNode[] | undefined;
  onSelectLocation?: (locationId: string | null) => void;
  className?: string;
}

export const LocationBreadcrumbs: React.FC<LocationBreadcrumbsProps> = ({
  selectedLocationId,
  treeData,
  onSelectLocation,
  className = '',
}) => {
  const path = selectedLocationId ? findPathInTree(treeData, selectedLocationId) : null;

  return (
    <nav
      aria-label="Location hierarchy breadcrumb"
      className={`flex items-center flex-wrap gap-1.5 text-xs text-muted-foreground ${className}`}
    >
      <button
        type="button"
        onClick={() => onSelectLocation?.(null)}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition-colors ${
          !selectedLocationId
            ? 'font-semibold text-foreground bg-muted/60'
            : 'hover:text-foreground hover:bg-muted/40'
        }`}
        title="View all accessible locations"
      >
        <Home className="h-3.5 w-3.5" />
        <span>All Locations</span>
      </button>

      {path && path.length > 0 && (
        <>
          {path.map((item, index) => {
            const isLast = index === path.length - 1;
            return (
              <React.Fragment key={item.id}>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
                {isLast ? (
                  <span
                    className="inline-flex items-center gap-1 font-semibold text-foreground bg-primary/10 text-primary px-2 py-0.5 rounded border border-primary/20"
                    aria-current="location"
                  >
                    <MapPin className="h-3 w-3" />
                    <span>{item.name}</span>
                    <span className="font-mono text-[10px] opacity-80">({item.location_code})</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectLocation?.(item.id)}
                    className="inline-flex items-center gap-1 hover:text-foreground hover:underline px-1 py-0.5 rounded transition-colors"
                    title={`Filter by ${item.name} (${item.location_code})`}
                  >
                    <span>{item.name}</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      ({item.location_code})
                    </span>
                  </button>
                )}
              </React.Fragment>
            );
          })}
        </>
      )}

      {selectedLocationId && !path && (
        <>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
          <span className="italic text-muted-foreground">Selected Location (id: {selectedLocationId.slice(0, 8)}...)</span>
        </>
      )}
    </nav>
  );
};
