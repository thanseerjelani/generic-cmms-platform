/**
 * LocationTree component implementing full WAI-ARIA Treeview pattern.
 * Supports multiple roots, recursive hierarchy, roving tabIndex keyboard navigation,
 * expand/collapse all, loading and empty states.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronsDown, ChevronsUp, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { LocationTreeNode } from './LocationTreeNode';
import type {
  LocationLifecycleAction,
  LocationTreeNode as LocationTreeNodeType,
  LocationType,
} from '@/features/locations/types/location.types';

export interface LocationTreeProps {
  treeData: LocationTreeNodeType[] | undefined;
  isLoading: boolean;
  isError?: boolean;
  selectedLocationId: string | null;
  onSelectLocation: (locationId: string | null) => void;
  onView3D?: (locationId: string) => void;
  onRefresh?: () => void;
  className?: string;
  locationTypes?: LocationType[];
  canCreate?: boolean;
  canUpdate?: boolean;
  canMove?: boolean;
  onAddChildLocation?: (parentNode: LocationTreeNodeType, childType: LocationType) => void;
  onViewDetails?: (node: LocationTreeNodeType) => void;
  onEditLocation?: (node: LocationTreeNodeType) => void;
  onMoveLocation?: (node: LocationTreeNodeType) => void;
  onLifecycleAction?: (node: LocationTreeNodeType, action: LocationLifecycleAction) => void;
}

interface VisibleNodeInfo {
  id: string;
  hasChildren: boolean;
  parentId: string | null;
  childrenIds: string[];
}

/**
 * Collect all node IDs in the hierarchy that have children.
 */
function getAllExpandableIds(nodes: LocationTreeNodeType[] | undefined): string[] {
  if (!nodes || nodes.length === 0) return [];
  const ids: string[] = [];

  function traverse(list: LocationTreeNodeType[]) {
    for (const node of list) {
      if (node.children && node.children.length > 0) {
        ids.push(node.id);
        traverse(node.children);
      }
    }
  }

  traverse(nodes);
  return ids;
}

/**
 * Traverse the tree and return only the currently visible nodes in top-to-bottom visual order.
 */
function getVisibleNodes(
  nodes: LocationTreeNodeType[] | undefined,
  expandedIds: Set<string>,
): VisibleNodeInfo[] {
  if (!nodes || nodes.length === 0) return [];
  const result: VisibleNodeInfo[] = [];

  function traverse(list: LocationTreeNodeType[], parentId: string | null) {
    for (const node of list) {
      const hasLoadedChildren = Boolean(node.children && node.children.length > 0);
      const childrenIds = node.children ? node.children.map((c) => c.id) : [];

      result.push({
        id: node.id,
        hasChildren: hasLoadedChildren,
        parentId,
        childrenIds,
      });

      if (hasLoadedChildren && expandedIds.has(node.id) && node.children) {
        traverse(node.children, node.id);
      }
    }
  }

  traverse(nodes, null);
  return result;
}

export const LocationTree: React.FC<LocationTreeProps> = ({
  treeData,
  isLoading,
  isError,
  selectedLocationId,
  onSelectLocation,
  onView3D,
  onRefresh,
  className = '',
  locationTypes,
  canCreate,
  canUpdate,
  canMove,
  onAddChildLocation,
  onViewDetails,
  onEditLocation,
  onMoveLocation,
  onLifecycleAction,
}) => {
  const treeContainerRef = useRef<HTMLUListElement>(null);

  // Expanded nodes state (defaults to expanding top-level roots)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    if (treeData) {
      for (const root of treeData) {
        if (root.children && root.children.length > 0) {
          initial.add(root.id);
        }
      }
    }
    return initial;
  });

  // Track initial auto-expansion when treeData first loads
  const hasInitializedRef = useRef(false);
  useEffect(() => {
    if (treeData && treeData.length > 0 && !hasInitializedRef.current) {
      hasInitializedRef.current = true;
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

  // Focused node ID for roving tabIndex
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Compute visible nodes in sequential order for keyboard navigation
  const visibleNodes = useMemo(
    () => getVisibleNodes(treeData, expandedIds),
    [treeData, expandedIds],
  );

  // Ensure focusedId is valid and points to a visible item
  useEffect(() => {
    if (visibleNodes.length > 0) {
      if (!focusedId || !visibleNodes.some((n) => n.id === focusedId)) {
        if (selectedLocationId && visibleNodes.some((n) => n.id === selectedLocationId)) {
          setFocusedId(selectedLocationId);
        } else {
          setFocusedId(visibleNodes[0].id);
        }
      }
    } else {
      setFocusedId(null);
    }
  }, [visibleNodes, focusedId, selectedLocationId]);

  // Toggle single node expansion
  const handleToggleExpand = useCallback((nodeId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(nodeId)) {
        next.delete(nodeId);
      } else {
        next.add(nodeId);
      }
      return next;
    });
  }, []);

  // Expand all nodes
  const handleExpandAll = useCallback(() => {
    const all = getAllExpandableIds(treeData);
    setExpandedIds(new Set(all));
  }, [treeData]);

  // Collapse all nodes
  const handleCollapseAll = useCallback(() => {
    setExpandedIds(new Set());
  }, []);

  // Select node callback
  const handleSelect = useCallback(
    (nodeId: string) => {
      setFocusedId(nodeId);
      onSelectLocation(nodeId);
    },
    [onSelectLocation],
  );

  // Focus a specific node and scroll it into view if needed
  const focusNode = useCallback((nodeId: string) => {
    setFocusedId(nodeId);
    const el = document.getElementById(`treeitem-${nodeId}`);
    if (el) {
      el.focus();
    }
  }, []);

  // WAI-ARIA Treeview Keyboard Navigation handler
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, currentId: string) => {
      const currentIndex = visibleNodes.findIndex((n) => n.id === currentId);
      if (currentIndex === -1) return;

      const currentNode = visibleNodes[currentIndex];

      switch (e.key) {
        case 'ArrowDown': {
          e.preventDefault();
          if (currentIndex < visibleNodes.length - 1) {
            focusNode(visibleNodes[currentIndex + 1].id);
          }
          break;
        }

        case 'ArrowUp': {
          e.preventDefault();
          if (currentIndex > 0) {
            focusNode(visibleNodes[currentIndex - 1].id);
          }
          break;
        }

        case 'ArrowRight': {
          e.preventDefault();
          if (currentNode.hasChildren) {
            if (!expandedIds.has(currentId)) {
              // Expand collapsed node
              handleToggleExpand(currentId);
            } else if (currentNode.childrenIds.length > 0) {
              // Already expanded: move to first child
              focusNode(currentNode.childrenIds[0]);
            }
          }
          break;
        }

        case 'ArrowLeft': {
          e.preventDefault();
          if (currentNode.hasChildren && expandedIds.has(currentId)) {
            // Collapse expanded node
            handleToggleExpand(currentId);
          } else if (currentNode.parentId) {
            // Move focus to parent node
            focusNode(currentNode.parentId);
          }
          break;
        }

        case 'Home': {
          e.preventDefault();
          if (visibleNodes.length > 0) {
            focusNode(visibleNodes[0].id);
          }
          break;
        }

        case 'End': {
          e.preventDefault();
          if (visibleNodes.length > 0) {
            focusNode(visibleNodes[visibleNodes.length - 1].id);
          }
          break;
        }

        case 'Enter':
        case ' ': {
          e.preventDefault();
          handleSelect(currentId);
          break;
        }

        default:
          break;
      }
    },
    [visibleNodes, expandedIds, handleToggleExpand, handleSelect, focusNode],
  );

  return (
    <div
      className={`flex flex-col h-full rounded-md border border-border bg-card overflow-hidden ${className}`}
    >
      {/* Tree Header Controls */}
      <div className="flex items-center justify-between border-b border-border bg-muted/40 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <span className="font-display text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Hierarchy Explorer
          </span>
          {treeData && (
            <span className="font-mono text-[10px] text-muted-foreground">
              ({treeData.length} {treeData.length === 1 ? 'root' : 'roots'})
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleExpandAll}
            title="Expand all locations"
            aria-label="Expand all locations"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <ChevronsDown className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCollapseAll}
            title="Collapse all locations"
            aria-label="Collapse all locations"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <ChevronsUp className="h-3.5 w-3.5" />
          </button>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh hierarchy tree"
              aria-label="Refresh hierarchy tree"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Clear Scope Button if a node is currently selected */}
      {selectedLocationId && (
        <div className="flex items-center justify-between bg-primary/5 px-3 py-1.5 border-b border-border text-xs">
          <span className="text-muted-foreground font-medium">Filtering by tree selection</span>
          <button
            type="button"
            onClick={() => onSelectLocation(null)}
            className="inline-flex items-center gap-1 font-medium text-primary hover:underline hover:text-primary/90"
          >
            <XCircle className="h-3.5 w-3.5" />
            Clear selection
          </button>
        </div>
      )}

      {/* Tree Content Area */}
      <div className="flex-1 overflow-y-auto p-2">
        {isLoading ? (
          <div className="space-y-2 p-2">
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="ml-4 h-4 w-2/3 animate-pulse rounded bg-muted" />
            <div className="ml-8 h-4 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-4 w-4/5 animate-pulse rounded bg-muted" />
            <div className="ml-4 h-4 w-3/5 animate-pulse rounded bg-muted" />
          </div>
        ) : isError ? (
          <div className="p-4 text-center text-xs text-destructive">
            <p className="font-semibold">Failed to load hierarchy tree.</p>
            {onRefresh && (
              <Button
                variant="outline"
                size="sm"
                onClick={onRefresh}
                className="mt-2 text-xs"
              >
                Retry
              </Button>
            )}
          </div>
        ) : !treeData || treeData.length === 0 ? (
          <div className="p-6 text-center text-xs text-muted-foreground">
            <p className="font-medium">No locations in scope.</p>
            <p className="mt-1 text-[11px] text-muted-foreground/80">
              Create a location or contact your administrator for scope access.
            </p>
          </div>
        ) : (
          <ul
            ref={treeContainerRef}
            role="tree"
            aria-label="Location Hierarchy"
            className="space-y-0.5"
          >
            {treeData.map((root) => (
              <LocationTreeNode
                key={root.id}
                node={root}
                depth={0}
                isExpanded={expandedIds.has(root.id)}
                isSelected={selectedLocationId === root.id}
                isFocused={focusedId === root.id}
                onToggleExpand={handleToggleExpand}
                onSelect={handleSelect}
                onView3D={onView3D}
                onKeyDown={handleKeyDown}
                expandedIds={expandedIds}
                selectedId={selectedLocationId}
                focusedId={focusedId}
                locationTypes={locationTypes}
                canCreate={canCreate}
                canUpdate={canUpdate}
                canMove={canMove}
                onAddChildLocation={onAddChildLocation}
                onViewDetails={onViewDetails}
                onEditLocation={onEditLocation}
                onMoveLocation={onMoveLocation}
                onLifecycleAction={onLifecycleAction}
              />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

