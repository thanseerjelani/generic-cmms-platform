/**
 * Global Location Selector for Asset Master.
 * Supports:
 * - All Locations
 * - Hierarchical Location selection (with include_descendant_locations=true by default)
 * - No Location (is_location_unassigned=true)
 * Reuses Location Management tree data and respects backend Location Scope.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Globe,
  MapPin,
  MapPinOff,
  Search,
  X,
} from 'lucide-react';
import { buildLocationIndex } from '@/features/assets/utils/asset-view.utils';
import type { AssetLocationSelection } from '@/features/assets/types/asset.types';
import type { LocationTreeNode } from '@/features/locations/types/location.types';

export interface AssetLocationFilterProps {
  locationTree: LocationTreeNode[] | undefined;
  isTreeLoading: boolean;
  isTreeError: boolean;
  canReadLocations: boolean;
  selection: AssetLocationSelection;
  includeDescendants: boolean;
  onSelect: (selection: AssetLocationSelection) => void;
  onToggleDescendants: (include: boolean) => void;
  onClear: () => void;
}

function nodeMatchesSearch(node: LocationTreeNode, term: string): boolean {
  if (!term) return true;
  if (
    node.name.toLowerCase().includes(term) ||
    node.location_code.toLowerCase().includes(term) ||
    node.type_name.toLowerCase().includes(term)
  ) {
    return true;
  }
  return (node.children ?? []).some((child) => nodeMatchesSearch(child, term));
}

export const AssetLocationFilter: React.FC<AssetLocationFilterProps> = ({
  locationTree,
  isTreeLoading,
  isTreeError,
  canReadLocations,
  selection,
  includeDescendants,
  onSelect,
  onToggleDescendants,
  onClear,
}) => {
  const [open, setOpen] = useState(false);
  const [treeSearch, setTreeSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  // Pre-expand root locations on initial load
  useEffect(() => {
    if (!locationTree || locationTree.length === 0) return;
    setExpandedIds((prev) => {
      if (prev.size > 0) return prev;
      return new Set(locationTree.map((n) => n.id));
    });
  }, [locationTree]);

  // Dismiss on Escape key or outside click
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [open]);

  const locationIndex = useMemo(() => buildLocationIndex(locationTree), [locationTree]);

  const triggerLabel = useMemo(() => {
    if (selection.mode === 'unassigned') return 'No Location';
    if (selection.mode === 'location') {
      const entry = locationIndex.get(selection.locationId);
      return entry ? entry.node.name : 'Selected Location';
    }
    return 'All Locations';
  }, [selection, locationIndex]);

  const isFiltered = selection.mode !== 'all';
  const normalizedSearch = treeSearch.trim().toLowerCase();

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const renderTreeNodes = (nodes: LocationTreeNode[], depth = 0): React.ReactNode => {
    return nodes
      .filter((n) => nodeMatchesSearch(n, normalizedSearch))
      .map((node) => {
        const hasChildren = (node.children?.length ?? 0) > 0;
        const isExpanded = normalizedSearch.length > 0 || expandedIds.has(node.id);
        const isSelected = selection.mode === 'location' && selection.locationId === node.id;

        return (
          <div key={node.id}>
            <div
              className={`flex items-center gap-1 rounded-md px-2 py-1.5 text-xs transition-colors ${
                isSelected
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted'
              }`}
              style={{ paddingLeft: `${depth * 14 + 8}px` }}
            >
              {hasChildren ? (
                <button
                  type="button"
                  onClick={(e) => toggleExpand(node.id, e)}
                  className="rounded p-0.5 text-muted-foreground hover:bg-muted-foreground/15"
                  aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
                >
                  {isExpanded ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4.5 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => {
                  onSelect({ mode: 'location', locationId: node.id });
                  setOpen(false);
                }}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{node.name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {node.location_code}
                  </span>
                  {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
                </span>
              </button>
            </div>

            {hasChildren && isExpanded && <div>{renderTreeNodes(node.children, depth + 1)}</div>}
          </div>
        );
      });
  };

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <div
        className={`inline-flex items-center rounded-md border text-xs font-medium shadow-sm transition-colors ${
          isFiltered
            ? 'border-primary/40 bg-primary/10 text-primary'
            : 'border-border bg-card text-foreground hover:bg-muted'
        }`}
      >
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={`Global Location Filter: ${triggerLabel}`}
          data-testid="global-location-trigger"
          className="inline-flex h-8 items-center gap-1.5 rounded-l-md px-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {selection.mode === 'unassigned' ? (
            <MapPinOff className="h-3.5 w-3.5 shrink-0" />
          ) : selection.mode === 'location' ? (
            <MapPin className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="max-w-[170px] truncate">{triggerLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-70" />
        </button>

        {isFiltered && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            aria-label="Clear location filter"
            data-testid="clear-location-btn"
            className="inline-flex h-8 items-center justify-center rounded-r-md border-l border-primary/20 px-2 hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="dialog"
          aria-label="Select Physical Location Scope"
          data-testid="location-filter-popover"
          className="absolute right-0 top-full z-40 mt-2 w-80 origin-top-right animate-dropdown-in rounded-lg border border-border bg-popover text-popover-foreground shadow-card-elevated sm:w-96"
        >
          <div className="space-y-2 border-b border-border p-3">
            <div className="flex items-center justify-between">
              <span className="font-display text-xs font-semibold text-foreground">
                Global Location Filter
              </span>
              {isFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    onClear();
                    setOpen(false);
                  }}
                  className="text-[11px] font-medium text-primary hover:underline"
                >
                  Reset to All
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                value={treeSearch}
                onChange={(e) => setTreeSearch(e.target.value)}
                placeholder="Search locations by name or code..."
                aria-label="Search locations"
                className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <div className="space-y-1 border-b border-border p-2">
            <button
              type="button"
              onClick={() => {
                onSelect({ mode: 'all' });
                setOpen(false);
              }}
              data-testid="location-option-all"
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs transition-colors ${
                selection.mode === 'all'
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <span className="flex items-center gap-2">
                <Globe className="h-3.5 w-3.5 shrink-0" />
                <span>All Locations</span>
              </span>
              {selection.mode === 'all' && <Check className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelect({ mode: 'unassigned' });
                setOpen(false);
              }}
              data-testid="location-option-unassigned"
              className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-xs transition-colors ${
                selection.mode === 'unassigned'
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <div className="flex items-start gap-2 text-left">
                <MapPinOff className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <div>No Location</div>
                  <div className="text-[10px] font-normal text-muted-foreground">
                    Assets without an assigned physical location
                  </div>
                </div>
              </div>
              {selection.mode === 'unassigned' && <Check className="h-3.5 w-3.5 shrink-0" />}
            </button>
          </div>

          <div className="max-h-60 space-y-0.5 overflow-y-auto p-2">
            {!canReadLocations ? (
              <div className="px-2 py-4 text-center text-xs text-muted-foreground">
                Location tree browsing requires <span className="font-mono">locations.read</span>{' '}
                permission.
              </div>
            ) : isTreeLoading ? (
              <div className="space-y-2 p-2">
                <div className="h-6 animate-pulse rounded bg-muted" />
                <div className="h-6 w-5/6 animate-pulse rounded bg-muted" />
                <div className="h-6 w-4/6 animate-pulse rounded bg-muted" />
              </div>
            ) : isTreeError ? (
              <div className="px-2 py-4 text-center text-xs text-destructive">
                Unable to load location hierarchy.
              </div>
            ) : !locationTree || locationTree.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 px-2 py-4 text-center text-xs text-muted-foreground">
                <FolderTree className="h-4 w-4 opacity-60" />
                <span>No locations available in your scope.</span>
              </div>
            ) : (
              renderTreeNodes(locationTree)
            )}
          </div>

          <div className="rounded-b-lg border-t border-border bg-muted/40 p-2.5">
            <label className="flex cursor-pointer select-none items-center gap-2 text-xs text-foreground">
              <input
                type="checkbox"
                checked={includeDescendants}
                onChange={(e) => onToggleDescendants(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-input text-primary focus:ring-ring"
              />
              <span>Include descendant locations</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
};
