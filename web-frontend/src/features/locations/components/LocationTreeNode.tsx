/**
 * Recursive Tree Node component supporting roving tabIndex, ARIA tree semantics,
 * expand/collapse controls, status indicators, and descendant/child node count badges.
 */

import React, { useCallback } from 'react';
import { ChevronDown, ChevronRight, Folder, FolderOpen, Layers, MapPin } from 'lucide-react';
import type { LocationStatus, LocationTreeNode as LocationTreeNodeType } from '@/features/locations/types/location.types';

export interface LocationTreeNodeProps {
  node: LocationTreeNodeType;
  depth: number;
  isExpanded: boolean;
  isSelected: boolean;
  isFocused: boolean;
  onToggleExpand: (nodeId: string, e: React.MouseEvent) => void;
  onSelect: (nodeId: string) => void;
  onViewIsometric?: (nodeId: string) => void;
  onKeyDown: (e: React.KeyboardEvent, nodeId: string) => void;
  expandedIds: Set<string>;
  selectedId: string | null;
  focusedId: string | null;
}

const statusBadgeClasses: Record<LocationStatus, string> = {
  ACTIVE: 'text-success bg-success/10 border-success/30',
  INACTIVE: 'text-warning bg-warning/10 border-warning/30',
  ARCHIVED: 'text-muted-foreground bg-muted border-border',
};

export const LocationTreeNode: React.FC<LocationTreeNodeProps> = ({
  node,
  depth,
  isExpanded,
  isSelected,
  isFocused,
  onToggleExpand,
  onSelect,
  onViewIsometric,
  onKeyDown,
  expandedIds,
  selectedId,
  focusedId,
}) => {
  const loadedChildrenCount = node.children ? node.children.length : 0;
  // Node has children loaded in tree
  const hasLoadedChildren = loadedChildrenCount > 0;
  // Node has children according to backend, but not loaded in tree due to depth limit
  const isDepthBoundaryNode = Boolean(node.has_children && !hasLoadedChildren);

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      onSelect(node.id);
    },
    [node.id, onSelect],
  );

  const handleExpandClick = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation();
      if (hasLoadedChildren) {
        onToggleExpand(node.id, e);
      }
    },
    [node.id, hasLoadedChildren, onToggleExpand],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      e.stopPropagation();
      onKeyDown(e, node.id);
    },
    [node.id, onKeyDown],
  );

  const statusClass =
    statusBadgeClasses[node.status] ??
    'text-muted-foreground bg-muted border-border';

  return (
    <li
      role="treeitem"
      id={`treeitem-${node.id}`}
      aria-expanded={hasLoadedChildren ? isExpanded : undefined}
      aria-selected={isSelected}
      aria-level={depth + 1}
      tabIndex={isFocused ? 0 : -1}
      onKeyDown={handleKeyDown}
      onClick={handleClick}
      className={`group relative flex flex-col select-none rounded-md transition-colors outline-none cursor-pointer focus-visible:ring-2 focus-visible:ring-ring ${
        isSelected
          ? 'bg-primary/10 text-primary font-medium'
          : isFocused
            ? 'bg-muted/70 text-foreground'
            : 'text-foreground hover:bg-muted/50'
      }`}
    >
      <div
        className="flex items-center gap-1.5 py-1.5 px-2 text-xs"
        style={{ paddingLeft: `${Math.max(0.5, depth * 1.1 + 0.5)}rem` }}
      >
        {/* Expand / Collapse toggle or leaf/boundary spacer */}
        {hasLoadedChildren ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={handleExpandClick}
            aria-label={isExpanded ? `Collapse ${node.name}` : `Expand ${node.name}`}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded hover:bg-muted-foreground/15 text-muted-foreground hover:text-foreground transition-colors"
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
        <span className="shrink-0 text-muted-foreground">
          {hasLoadedChildren ? (
            isExpanded ? (
              <FolderOpen className="h-4 w-4 text-primary/80" />
            ) : (
              <Folder className="h-4 w-4 text-primary/70" />
            )
          ) : (
            <MapPin className="h-3.5 w-3.5 text-muted-foreground/70" />
          )}
        </span>

        {/* Node Name */}
        <span className="truncate flex-1 font-medium">{node.name}</span>

        {/* Location Code */}
        {node.location_code && (
          <span className="font-mono text-[10px] text-muted-foreground shrink-0 hidden sm:inline">
            {node.location_code}
          </span>
        )}

        {/* Type Badge */}
        {node.type_name && (
          <span className="hidden xl:inline-block rounded px-1.5 py-0.2 text-[10px] bg-muted text-muted-foreground font-mono shrink-0">
            {node.type_name}
          </span>
        )}

        {/* Depth-Boundary Indicator: "More sub-locations" */}
        {isDepthBoundaryNode && (
          <span
            className="rounded bg-muted/80 px-1.5 py-0.2 font-mono text-[9px] text-muted-foreground border border-border/60 shrink-0"
            title="Has sub-locations beyond current tree depth. Select to view in table."
          >
            More sub-locations
          </span>
        )}

        {/* Child Count Badge (Only for nodes with direct loaded children, explicitly labeled) */}
        {hasLoadedChildren && (
          <span
            className="rounded-full bg-muted px-1.5 py-0.2 font-mono text-[10px] text-muted-foreground shrink-0"
            title={`${loadedChildrenCount} direct sub-locations`}
          >
            {loadedChildrenCount}
          </span>
        )}

        {/* Quick Isometric View icon */}
        {onViewIsometric && (
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onViewIsometric(node.id);
            }}
            data-testid={`tree-view-isometric-${node.id}`}
            title={`View ${node.name} in Isometric Floor`}
            aria-label={`View ${node.name} in Isometric Floor`}
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground opacity-70 transition-colors hover:bg-primary/15 hover:text-primary hover:opacity-100 group-hover:opacity-100"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}

        {/* Status indicator dot or pill */}
        <span
          className={`shrink-0 rounded border px-1.5 py-0.2 font-mono text-[9px] uppercase ${statusClass}`}
          title={`Status: ${node.status}`}
        >
          {node.status}
        </span>
      </div>

      {/* Recursive Children Container */}
      {hasLoadedChildren && isExpanded && node.children && (
        <ul role="group" className="w-full flex flex-col space-y-0.5">
          {node.children.map((child) => (
            <LocationTreeNode
              key={child.id}
              node={child}
              depth={depth + 1}
              isExpanded={expandedIds.has(child.id)}
              isSelected={selectedId === child.id}
              isFocused={focusedId === child.id}
              onToggleExpand={onToggleExpand}
              onSelect={onSelect}
              onViewIsometric={onViewIsometric}
              onKeyDown={onKeyDown}
              expandedIds={expandedIds}
              selectedId={selectedId}
              focusedId={focusedId}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

