/**
 * Location Scope Filter dropdown for Maintenance Calendar.
 * Integrates with the real Location hierarchy tree (when permitted) and
 * also lists any ad-hoc location labels present on scheduled events.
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
import type { LocationTreeNode } from '@/features/locations/types/location.types';
import type { CalendarLocationSelection } from '@/features/calendar/types/calendar.types';

export interface CalendarLocationFilterProps {
  locationTree: LocationTreeNode[] | undefined;
  isTreeLoading: boolean;
  adHocLocations: string[];
  selection: CalendarLocationSelection;
  includeDescendants: boolean;
  onSelect: (selection: CalendarLocationSelection) => void;
  onToggleDescendants: (include: boolean) => void;
  onClear: () => void;
}

function buildFlatNameMap(nodes: LocationTreeNode[] | undefined): Map<string, LocationTreeNode> {
  const map = new Map<string, LocationTreeNode>();
  if (!nodes) return map;
  const walk = (list: LocationTreeNode[]) => {
    for (const n of list) {
      map.set(n.id, n);
      if (n.children?.length) walk(n.children);
    }
  };
  walk(nodes);
  return map;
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
  return (node.children ?? []).some((c) => nodeMatchesSearch(c, term));
}

export const CalendarLocationFilter: React.FC<CalendarLocationFilterProps> = ({
  locationTree,
  isTreeLoading,
  adHocLocations,
  selection,
  includeDescendants,
  onSelect,
  onToggleDescendants,
  onClear,
}) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!locationTree?.length) return;
    setExpandedIds((prev) => (prev.size > 0 ? prev : new Set(locationTree.map((n) => n.id))));
  }, [locationTree]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  const locationMap = useMemo(() => buildFlatNameMap(locationTree), [locationTree]);

  const triggerLabel = useMemo(() => {
    if (selection.mode === 'unassigned') return 'No Location';
    if (selection.mode === 'location') {
      return locationMap.get(selection.locationId)?.name ?? selection.locationId;
    }
    return 'All Locations';
  }, [selection, locationMap]);

  const isFiltered = selection.mode !== 'all';
  const normalizedSearch = search.trim().toLowerCase();

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNodes = (nodes: LocationTreeNode[], depth = 0): React.ReactNode => {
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
                <span className="w-4 shrink-0" />
              )}

              <button
                type="button"
                onClick={() => {
                  onSelect({ mode: 'location', locationId: node.id });
                  setOpen(false);
                }}
                className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
              >
                <span className="truncate">{node.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                  {node.location_code}
                </span>
              </button>

              {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
            </div>

            {hasChildren && isExpanded && renderNodes(node.children, depth + 1)}
          </div>
        );
      });
  };

  const filteredAdHoc = useMemo(() => {
    const knownNames = new Set(Array.from(locationMap.values()).map((n) => n.name));
    return adHocLocations
      .filter((name) => !knownNames.has(name))
      .filter((name) => !normalizedSearch || name.toLowerCase().includes(normalizedSearch));
  }, [adHocLocations, locationMap, normalizedSearch]);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        data-testid="calendar-location-filter-btn"
        className={`inline-flex h-8 items-center gap-1.5 rounded border px-2.5 text-xs font-medium transition-colors ${
          isFiltered
            ? 'border-primary/40 bg-primary/10 text-primary'
            : 'border-border bg-card text-foreground hover:bg-muted'
        }`}
      >
        {selection.mode === 'unassigned' ? (
          <MapPinOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
        <span className="max-w-[150px] truncate">{triggerLabel}</span>
        {isFiltered ? (
          <span
            role="button"
            tabIndex={0}
            aria-label="Clear location filter"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
                onClear();
              }
            }}
            className="ml-0.5 rounded p-0.5 hover:bg-primary/20"
          >
            <X className="h-3 w-3" />
          </span>
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
        )}
      </button>

      {open && (
        <div
          data-testid="calendar-location-dropdown"
          className="absolute right-0 z-40 mt-1.5 w-72 rounded-xl border border-border bg-popover p-2 shadow-card-elevated animate-fade-in-fast"
        >
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter locations..."
              className="h-8 w-full rounded-md border border-input bg-background pl-8 pr-2 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
            <button
              type="button"
              onClick={() => {
                onSelect({ mode: 'all' });
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                selection.mode === 'all'
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <span className="flex items-center gap-2">
                <Globe className="h-3.5 w-3.5" />
                All Locations
              </span>
              {selection.mode === 'all' && <Check className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelect({ mode: 'unassigned' });
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                selection.mode === 'unassigned'
                  ? 'bg-primary/10 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted'
              }`}
            >
              <span className="flex items-center gap-2">
                <MapPinOff className="h-3.5 w-3.5" />
                No Location Assigned
              </span>
              {selection.mode === 'unassigned' && <Check className="h-3.5 w-3.5" />}
            </button>

            <div className="my-1 border-t border-border" />

            {isTreeLoading ? (
              <div className="px-2 py-3 text-center text-xs text-muted-foreground">
                Loading location hierarchy...
              </div>
            ) : locationTree && locationTree.length > 0 ? (
              renderNodes(locationTree)
            ) : null}

            {filteredAdHoc.length > 0 && (
              <>
                <div className="px-2 pt-1.5 pb-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                  Schedule Locations
                </div>
                {filteredAdHoc.map((locName) => {
                  const isSelected =
                    selection.mode === 'location' && selection.locationId === locName;
                  return (
                    <button
                      key={locName}
                      type="button"
                      onClick={() => {
                        onSelect({ mode: 'location', locationId: locName });
                        setOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs ${
                        isSelected
                          ? 'bg-primary/10 font-semibold text-primary'
                          : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">{locName}</span>
                      </span>
                      {isSelected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </>
            )}
          </div>

          {locationTree && locationTree.length > 0 && (
            <div className="mt-2 border-t border-border pt-2">
              <label className="flex cursor-pointer items-center gap-2 px-1 text-[11px] text-muted-foreground hover:text-foreground">
                <input
                  type="checkbox"
                  checked={includeDescendants}
                  onChange={(e) => onToggleDescendants(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-input accent-primary"
                />
                <FolderTree className="h-3.5 w-3.5" />
                <span>Include sub-locations</span>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
