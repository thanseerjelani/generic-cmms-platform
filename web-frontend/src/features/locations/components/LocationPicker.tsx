/**
 * LocationPicker Component.
 * Accessible hierarchical modal tree selector for choosing a parent Location.
 * - Filters eligible parents dynamically based on permitted parent-child type transitions.
 * - Prevents circular hierarchy selection (source node and its descendants are disabled).
 * - Preserves roving keyboard navigation and search filter.
 * - Uses existing shared Modal primitive.
 */

import React, { useMemo, useState, useCallback } from 'react';
import {
  Building2,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  Factory,
  Layers3,
  Map as MapIcon,
  MapPin,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { useLocationTreeQuery } from '@/features/locations/hooks/useLocationTreeQuery';
import type { LocationStatus, LocationTreeNode } from '@/features/locations/types/location.types';

export interface LocationPickerProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (
    location: {
      id: string;
      name: string;
      location_code: string;
      type_code: string;
      status?: LocationStatus;
    } | null,
  ) => void;
  selectedParentId?: string | null;
  /** Allowed parent type IDs derived from backend transition data */
  allowedParentTypeIds?: string[] | null;
  /** Disallowed location IDs (e.g. source location and its descendants during Move) */
  disallowedLocationIds?: Set<string> | string[];
  /** Whether selecting "Root (No Parent)" is permitted */
  allowRootSelection?: boolean;
  /** Specific statuses allowed for selection. Defaults to ['ACTIVE']. */
  allowedStatuses?: LocationStatus[];
  /** If true, permits selecting locations of any status (ACTIVE, INACTIVE, ARCHIVED). Defaults to false. */
  allowAnyStatus?: boolean;
  /**
   * If true, only leaf locations (no child locations) can be selected.
   * Parent/root nodes remain visible for navigation but are not selectable.
   */
  leafOnly?: boolean;
  title?: string;
}

function getPickerTypeBadgeClass(typeCode?: string, typeName?: string): string {
  const key = (typeCode || typeName || '').toUpperCase();
  if (key.includes('PLANT') || key.includes('SITE')) {
    return 'bg-primary/10 text-primary';
  }
  if (key.includes('AREA') || key.includes('ZONE')) {
    return 'bg-info/10 text-info';
  }
  if (key.includes('BUILDING') || key.includes('FLOOR')) {
    return 'bg-warning/10 text-warning';
  }
  return 'bg-muted text-muted-foreground';
}

function renderPickerTypeIcon(typeCode?: string, typeName?: string): React.ReactNode {
  const key = (typeCode || typeName || '').toUpperCase();
  if (key.includes('PLANT') || key.includes('SITE')) {
    return <Factory className="h-4 w-4 text-primary" aria-hidden="true" />;
  }
  if (key.includes('AREA')) {
    return <MapIcon className="h-4 w-4 text-info" aria-hidden="true" />;
  }
  if (key.includes('BUILDING')) {
    return <Building2 className="h-4 w-4 text-warning" aria-hidden="true" />;
  }
  if (key.includes('FLOOR')) {
    return <Layers3 className="h-4 w-4 text-warning" aria-hidden="true" />;
  }
  if (key.includes('ZONE')) {
    return <MapPin className="h-4 w-4 text-info" aria-hidden="true" />;
  }
  if (key.includes('ROOM')) {
    return <DoorOpen className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
  }
  return <MapPin className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
}

export const LocationPicker: React.FC<LocationPickerProps> = ({
  isOpen,
  onClose,
  onSelect,
  selectedParentId,
  allowedParentTypeIds,
  disallowedLocationIds,
  allowRootSelection = false,
  allowedStatuses,
  allowAnyStatus = false,
  leafOnly = false,
  title = 'Select Parent Location',
}) => {
  const { data: treeData, isLoading } = useLocationTreeQuery({
    params: { max_depth: 10 },
    enabled: isOpen,
  });

  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState('');
  const [tempSelectedId, setTempSelectedId] = useState<string | null>(
    selectedParentId || null,
  );

  const disallowedSet = useMemo(() => {
    if (!disallowedLocationIds) return new Set<string>();
    if (disallowedLocationIds instanceof Set) return disallowedLocationIds;
    return new Set(disallowedLocationIds);
  }, [disallowedLocationIds]);

  // Auto-expand roots on initial load
  React.useEffect(() => {
    if (treeData && treeData.length > 0) {
      setExpandedIds((prev) => {
        const next = new Set(prev);
        for (const root of treeData) {
          if (root.children && root.children.length > 0) {
            next.add(root.id);
          }
        }
        return next;
      });
    }
  }, [treeData]);

  // Sync tempSelectedId when modal opens with selectedParentId
  React.useEffect(() => {
    if (isOpen) {
      setTempSelectedId(selectedParentId || null);
      setSearchTerm('');
    }
  }, [isOpen, selectedParentId]);

  const handleToggleExpand = useCallback((id: string, e: React.MouseEvent) => {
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
  }, []);

  // Map to quickly find node details by ID
  const nodeMap = useMemo(() => {
    const map = new Map<string, LocationTreeNode>();
    function traverse(nodes: LocationTreeNode[]) {
      for (const node of nodes) {
        map.set(node.id, node);
        if (node.children) {
          traverse(node.children);
        }
      }
    }
    if (treeData) {
      traverse(treeData);
    }
    return map;
  }, [treeData]);

  // Determine if a node matches the active search term
  const matchesSearch = useCallback(
    (node: LocationTreeNode, term: string): boolean => {
      if (!term.trim()) return true;
      const lower = term.toLowerCase();
      if (
        node.name.toLowerCase().includes(lower) ||
        node.location_code.toLowerCase().includes(lower) ||
        node.type_name.toLowerCase().includes(lower)
      ) {
        return true;
      }
      if (node.children) {
        return node.children.some((child) => matchesSearch(child, term));
      }
      return false;
    },
    [],
  );

  // Evaluate if a node is selectable based on backend rules:
  // 1. Status eligibility (must match allowedStatuses or allowAnyStatus)
  // 2. Must not be in disallowedLocationIds (self or descendant)
  // 3. Must match permitted parent types (if allowedParentTypeIds is provided)
  // 4. Optionally must be a leaf (no child locations) when leafOnly is set
  const isNodeSelectable = useCallback(
    (node?: LocationTreeNode | null): { selectable: boolean; reason?: string } => {
      if (!node) {
        return { selectable: false };
      }
      if (!allowAnyStatus) {
        const permitted = allowedStatuses ?? ['ACTIVE'];
        if (!permitted.includes(node.status)) {
          return { selectable: false, reason: `Location is ${node.status}` };
        }
      }
      if (disallowedSet.has(node.id)) {
        return { selectable: false, reason: 'Cannot select self or descendant location' };
      }
      if (
        allowedParentTypeIds !== undefined &&
        allowedParentTypeIds !== null &&
        !allowedParentTypeIds.includes(node.location_type_id)
      ) {
        return {
          selectable: false,
          reason: `Incompatible parent type (${node.type_name})`,
        };
      }
      if (leafOnly && node.has_children) {
        return {
          selectable: false,
          reason: 'Assets can only be linked to leaf locations (no child locations)',
        };
      }
      return { selectable: true };
    },
    [allowAnyStatus, allowedStatuses, allowedParentTypeIds, disallowedSet, leafOnly],
  );

  const handleConfirm = () => {
    if (tempSelectedId === null) {
      if (allowRootSelection) {
        onSelect(null);
        onClose();
      }
      return;
    }
    const selectedNode = nodeMap.get(tempSelectedId);
    if (selectedNode) {
      const { selectable } = isNodeSelectable(selectedNode);
      if (selectable) {
        onSelect({
          id: selectedNode.id,
          name: selectedNode.name,
          location_code: selectedNode.location_code,
          type_code: selectedNode.type_code,
          status: selectedNode.status,
        });
        onClose();
      }
    }
  };

  const renderPickerNode = (node: LocationTreeNode, depth: number) => {
    if (searchTerm.trim() && !matchesSearch(node, searchTerm)) {
      return null;
    }

    const loadedChildrenCount = node.children ? node.children.length : 0;
    const hasLoadedChildren = loadedChildrenCount > 0;
    const isDepthBoundaryNode = Boolean(node.has_children && !hasLoadedChildren);
    const isExpanded = (expandedIds.has(node.id) || Boolean(searchTerm.trim())) && hasLoadedChildren;
    const isSelected = tempSelectedId === node.id;
    const { selectable, reason } = isNodeSelectable(node);
    const isLeafOnlyBlocked = Boolean(leafOnly && node.has_children && !selectable);
    // Non-leaf parents stay fully visible so users can expand/navigate the tree.
    const looksDisabled = !selectable && !isLeafOnlyBlocked;

    return (
      <li
        key={node.id}
        role="treeitem"
        aria-selected={isSelected}
        aria-expanded={hasLoadedChildren ? isExpanded : undefined}
        aria-level={depth + 1}
        className="select-none"
      >
        <div
          onClick={() => {
            if (selectable) {
              setTempSelectedId(node.id);
              return;
            }
            // Parent/non-leaf: expand/collapse instead of looking "broken"
            if (hasLoadedChildren) {
              setExpandedIds((prev) => {
                const next = new Set(prev);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                return next;
              });
            }
          }}
          style={{ paddingLeft: `${Math.max(0.5, depth * 1.1 + 0.5)}rem` }}
          className={`flex items-center gap-1.5 py-1.5 px-2 rounded-md text-xs transition-colors ${
            isSelected
              ? 'bg-primary/10 text-primary font-medium'
              : looksDisabled
                ? 'opacity-50 cursor-not-allowed text-muted-foreground'
                : 'hover:bg-muted/60 text-foreground cursor-pointer'
          }`}
          title={
            isLeafOnlyBlocked
              ? 'Expand to choose a leaf location (assets cannot be linked here)'
              : reason || undefined
          }
        >
          {/* Chevron or spacer */}
          {hasLoadedChildren ? (
            <button
              type="button"
              onClick={(e) => handleToggleExpand(node.id, e)}
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground"
            >
              {isExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>
          ) : (
            <span className="h-5 w-5 shrink-0 flex items-center justify-center">
              <span className="h-1 w-1 rounded-full bg-muted-foreground/40" />
            </span>
          )}

          {/* Node Icon */}
          <span className="shrink-0">
            {renderPickerTypeIcon(node.type_code, node.type_name)}
          </span>

          {/* Location Name & Code */}
          <span className="truncate flex-1 font-medium">{node.name}</span>
          <span className="font-mono text-[10px] text-muted-foreground shrink-0">
            {node.location_code}
          </span>

          {/* Type Badge */}
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide shrink-0 ${getPickerTypeBadgeClass(
              node.type_code,
              node.type_name,
            )}`}
          >
            {node.type_name}
          </span>

          {/* Status badge if not ACTIVE */}
          {node.status !== 'ACTIVE' && (
            <span
              className={`rounded px-1.5 py-0.2 text-[9px] font-mono shrink-0 uppercase ${
                node.status === 'ARCHIVED'
                  ? 'bg-destructive/10 text-destructive'
                  : 'bg-muted text-muted-foreground'
              }`}
            >
              {node.status}
            </span>
          )}

          {/* Depth boundary indicator */}
          {isDepthBoundaryNode && (
            <span
              className="rounded bg-muted/80 px-1.5 py-0.2 font-mono text-[9px] text-muted-foreground border border-border/60 shrink-0"
              title="Has sub-locations beyond current tree depth."
            >
              More sub-locations
            </span>
          )}

          {/* Ineligible reason — keep subtle for leaf-only parents; show alert only for hard blocks */}
          {isLeafOnlyBlocked ? (
            <span className="shrink-0 rounded border border-border bg-muted/50 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
              Expand
            </span>
          ) : (
            !selectable &&
            reason && (
              <span className="shrink-0 rounded bg-destructive/10 px-1 py-0.2 font-mono text-[9px] text-destructive">
                {reason}
              </span>
            )
          )}
        </div>

        {/* Recursive Children */}
        {hasLoadedChildren && isExpanded && node.children && (
          <ul role="group" className="w-full space-y-0.5">
            {node.children.map((child) => renderPickerNode(child, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} className="max-w-xl">
      <div className="flex items-center justify-between border-b border-border pb-3">
        <h3 className="text-base font-bold text-foreground flex items-center gap-2">
          <MapPin className="h-4 w-4 text-primary" />
          {title}
        </h3>
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-3">
        {/* Search bar */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search hierarchy by name or code..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="h-9 w-full rounded-md border border-border bg-background pl-8 pr-8 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2 top-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Root selection option if permitted */}
        {allowRootSelection && (
          <div
            role="button"
            tabIndex={0}
            aria-label="No Parent (Create as Root Location)"
            onClick={() => setTempSelectedId(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setTempSelectedId(null);
              }
            }}
            className={`flex items-center justify-between p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
              tempSelectedId === null
                ? 'border-primary bg-primary/5 text-primary font-semibold'
                : 'border-border hover:bg-muted/50 text-foreground'
            }`}
          >
            <div className="flex items-center gap-2">
              <XCircle className="h-4 w-4 text-muted-foreground" />
              <div>
                <p className="font-medium">No Parent (Create as Root Location)</p>
                <p className="text-[11px] text-muted-foreground">
                  Places this location at the top organizational level
                </p>
              </div>
            </div>
            {tempSelectedId === null && (
              <span className="font-mono text-[10px] bg-primary/20 text-primary px-1.5 py-0.5 rounded">
                Selected
              </span>
            )}
          </div>
        )}

        {/* Tree Container */}
        <div className="h-[380px] overflow-y-auto rounded-md border border-border bg-card p-2">
          {isLoading ? (
            <div className="space-y-2 p-3">
              <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
              <div className="ml-4 h-4 w-2/3 animate-pulse rounded bg-muted" />
              <div className="ml-8 h-4 w-1/2 animate-pulse rounded bg-muted" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
            </div>
          ) : !treeData || treeData.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              No accessible locations available.
            </div>
          ) : (
            <ul role="tree" aria-label="Hierarchy Picker" className="space-y-0.5">
              {treeData.map((root) => renderPickerNode(root, 0))}
            </ul>
          )}
        </div>

        {/* Dialog Actions */}
        <div className="flex items-center justify-between border-t border-border pt-3">
          <div className="text-xs text-muted-foreground truncate max-w-xs">
            {tempSelectedId ? (
              <span>Selected: {nodeMap.get(tempSelectedId)?.name}</span>
            ) : allowRootSelection ? (
              <span>Selected: Root Location</span>
            ) : (
              <span>Select an eligible parent location</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirm}
              disabled={
                tempSelectedId === null
                  ? !allowRootSelection
                  : !nodeMap.has(tempSelectedId) || !isNodeSelectable(nodeMap.get(tempSelectedId)).selectable
              }
            >
              Select Location
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
