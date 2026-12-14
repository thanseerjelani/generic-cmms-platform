/**
 * Recursive Tree Node component supporting roving tabIndex, ARIA tree semantics,
 * expand/collapse controls, status indicators, and descendant/child node count badges.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  Archive,
  ArrowRightLeft,
  Building2,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  Edit3,
  Eye,
  Factory,
  FileText,
  FolderPlus,
  Layers3,
  Map,
  MapPin,
  MoreVertical,
  Power,
  RotateCcw,
} from 'lucide-react';
import type {
  LocationLifecycleAction,
  LocationTreeNode as LocationTreeNodeType,
  LocationType,
} from '@/features/locations/types/location.types';

export interface LocationTreeNodeProps {
  node: LocationTreeNodeType;
  depth: number;
  isExpanded: boolean;
  isSelected: boolean;
  isFocused: boolean;
  onToggleExpand: (nodeId: string, e: React.MouseEvent) => void;
  onSelect: (nodeId: string) => void;
  onView3D?: (nodeId: string) => void;
  onKeyDown: (e: React.KeyboardEvent, nodeId: string) => void;
  expandedIds: Set<string>;
  selectedId: string | null;
  focusedId: string | null;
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

function getLocationTypeBadgeClass(typeCode?: string, typeName?: string): string {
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

function renderLocationTypeIcon(typeCode?: string, typeName?: string): React.ReactNode {
  const key = (typeCode || typeName || '').toUpperCase();
  if (key.includes('PLANT') || key.includes('SITE')) {
    return <Factory className="h-4 w-4 text-primary" aria-hidden="true" />;
  }
  if (key.includes('AREA')) {
    return <Map className="h-4 w-4 text-info" aria-hidden="true" />;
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

export const LocationTreeNode: React.FC<LocationTreeNodeProps> = ({
  node,
  depth,
  isExpanded,
  isSelected,
  isFocused,
  onToggleExpand,
  onSelect,
  onView3D,
  onKeyDown,
  expandedIds,
  selectedId,
  focusedId,
  locationTypes,
  canCreate = false,
  canUpdate = false,
  canMove = false,
  onAddChildLocation,
  onViewDetails,
  onEditLocation,
  onMoveLocation,
  onLifecycleAction,
}) => {
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    openUpward: boolean;
  } | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuBtnRef = useRef<HTMLButtonElement | null>(null);

  const allowedChildTypes = useMemo(() => {
    if (!locationTypes || locationTypes.length === 0 || !canCreate || !onAddChildLocation) {
      return [];
    }
    const currentType = locationTypes.find(
      (t) => t.id === node.location_type_id || t.code === node.type_code,
    );
    if (!currentType || !currentType.allowed_child_type_ids?.length) return [];
    const allowedSet = new Set(currentType.allowed_child_type_ids);
    return locationTypes
      .filter((t) => t.is_active && allowedSet.has(t.id))
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [locationTypes, canCreate, onAddChildLocation, node.location_type_id, node.type_code]);

  const hasViewDetailsAction = Boolean(onViewDetails);
  const hasEditAction = Boolean(canUpdate && onEditLocation);
  const hasMoveAction = Boolean(canMove && onMoveLocation && node.status !== 'ARCHIVED');
  const hasLifecycleAction = Boolean(canUpdate && onLifecycleAction && node.status !== 'ARCHIVED');
  const hasAnyMenuAction =
    hasViewDetailsAction ||
    allowedChildTypes.length > 0 ||
    hasEditAction ||
    hasMoveAction ||
    hasLifecycleAction;

  useEffect(() => {
    if (!menuPos) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuPos(null);
    };
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        menuRef.current &&
        !menuRef.current.contains(target) &&
        (!menuBtnRef.current || !menuBtnRef.current.contains(target))
      ) {
        setMenuPos(null);
      }
    };
    const handleScrollOrResize = () => setMenuPos(null);

    window.addEventListener('keydown', handleKey);
    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [menuPos]);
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
        className="flex items-center justify-between gap-2 py-2 px-2 text-xs"
        style={{ paddingLeft: `${Math.max(0.5, depth * 1.1 + 0.5)}rem` }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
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
          <span className="shrink-0">
            {renderLocationTypeIcon(node.type_code, node.type_name)}
          </span>

          {/* Node Name + Status Dot + Code stacked cleanly */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="truncate font-semibold text-foreground">{node.name}</span>
              <Tooltip title={`Status: ${node.status}`}>
                <span
                  aria-label={`Status: ${node.status}`}
                  data-testid={`tree-status-dot-${node.id}`}
                  className={`h-2 w-2 shrink-0 rounded-full ring-2 ${
                    node.status === 'ACTIVE'
                      ? 'bg-success ring-success/20'
                      : node.status === 'INACTIVE'
                        ? 'bg-warning ring-warning/20'
                        : 'bg-muted-foreground ring-muted-foreground/20'
                  }`}
                />
              </Tooltip>
            </div>
            {node.location_code && (
              <div className="truncate font-mono text-[10px] text-muted-foreground">
                {node.location_code}
              </div>
            )}
          </div>
        </div>

        {/* Right-aligned compact badges & kebab */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Compact Type Badge */}
          {node.type_name && (
            <span
              className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide shrink-0 ${getLocationTypeBadgeClass(
                node.type_code,
                node.type_name,
              )}`}
            >
              {node.type_name}
            </span>
          )}

          {/* Compact Child Count Pill (e.g. 01, 02, or —) */}
          {isDepthBoundaryNode ? (
            <Tooltip title="Has sub-locations beyond current tree depth">
              <span className="rounded bg-muted/80 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-muted-foreground shrink-0">
                +More
              </span>
            </Tooltip>
          ) : hasLoadedChildren ? (
            <Tooltip title={`${loadedChildrenCount} direct sub-location${loadedChildrenCount === 1 ? '' : 's'}`}>
              <span className="min-w-[24px] text-center rounded bg-info/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold tabular-nums text-info shrink-0">
                {String(loadedChildrenCount).padStart(2, '0')}
              </span>
            </Tooltip>
          ) : (
            <Tooltip title="0 sub-locations">
              <span className="min-w-[24px] text-center rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-muted-foreground shrink-0">
                —
              </span>
            </Tooltip>
          )}

          {/* 3D Floor View Quick Button */}
          {onView3D && (
            <Tooltip title="View 3D">
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onView3D(node.id);
                }}
                aria-label={`Open 3D view for ${node.name}`}
                data-testid={`tree-view-3d-${node.id}`}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-primary/15 hover:text-primary transition-colors"
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </Tooltip>
          )}

          {/* Kebab Menu Trigger */}
          {hasAnyMenuAction && (
            <Tooltip title="Actions">
              <button
                ref={menuBtnRef}
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  if (menuPos) {
                    setMenuPos(null);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  const openUpward = rect.bottom + 180 > window.innerHeight;
                  setMenuPos({
                    top: openUpward ? rect.top - 4 : rect.bottom + 4,
                    left: Math.min(rect.left, window.innerWidth - 208),
                    openUpward,
                  });
                }}
                aria-label={`Actions for ${node.name}`}
                aria-expanded={Boolean(menuPos)}
                aria-haspopup="menu"
                data-testid={`location-tree-kebab-${node.id}`}
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors hover:bg-muted-foreground/15 text-muted-foreground hover:text-foreground ${
                  menuPos ? 'bg-muted-foreground/15 text-foreground' : ''
                }`}
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      {menuPos &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            data-testid={`location-tree-menu-${node.id}`}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              transform: menuPos.openUpward ? 'translateY(-100%)' : undefined,
            }}
            className="z-50 w-48 origin-top animate-dropdown-in rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-card-elevated"
          >
            {allowedChildTypes.map((childType) => (
              <button
                key={childType.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  onAddChildLocation?.(node, childType);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
              >
                <FolderPlus className="h-3.5 w-3.5 text-primary" />
                <span>Add {childType.name}</span>
              </button>
            ))}

            {allowedChildTypes.length > 0 &&
              (hasViewDetailsAction || hasEditAction || hasMoveAction || hasLifecycleAction) && (
                <div className="my-1 border-t border-border" />
              )}

            {hasViewDetailsAction && (
              <button
                type="button"
                role="menuitem"
                data-testid={`location-tree-view-details-${node.id}`}
                onClick={() => {
                  setMenuPos(null);
                  onViewDetails?.(node);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
              >
                <FileText className="h-3.5 w-3.5 text-muted-foreground" />
                <span>View Details</span>
              </button>
            )}

            {hasEditAction && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  onEditLocation?.(node);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
              >
                <Edit3 className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Edit</span>
              </button>
            )}

            {hasMoveAction && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  onMoveLocation?.(node);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-muted"
              >
                <ArrowRightLeft className="h-3.5 w-3.5 text-muted-foreground" />
                <span>Move</span>
              </button>
            )}

            {hasLifecycleAction && node.status === 'ACTIVE' && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuPos(null);
                  onLifecycleAction?.(node, 'DEACTIVATE');
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-warning transition-colors hover:bg-warning/10"
              >
                <Power className="h-3.5 w-3.5" />
                <span>Deactivate</span>
              </button>
            )}

            {hasLifecycleAction && node.status === 'INACTIVE' && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPos(null);
                    onLifecycleAction?.(node, 'REACTIVATE');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-success transition-colors hover:bg-success/10"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reactivate</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuPos(null);
                    onLifecycleAction?.(node, 'ARCHIVE');
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-destructive transition-colors hover:bg-destructive/10"
                >
                  <Archive className="h-3.5 w-3.5" />
                  <span>Archive</span>
                </button>
              </>
            )}
          </div>,
          document.body,
        )}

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
              onView3D={onView3D}
              onKeyDown={onKeyDown}
              expandedIds={expandedIds}
              selectedId={selectedId}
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
    </li>
  );
};

