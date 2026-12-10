/**
 * Interactive SVG Isometric Machine & Location Floor Canvas.
 * Preserves the exact isometric projection, beveled status platforms, dashed
 * lane header pills, depth-sorted machine sprites, cursor-anchored wheel zoom,
 * pan controls, and bottom-left Zoom/Fit/Legend HUD.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { AssetStatus } from '@/features/assets/types/asset.types';
import {
  ANCHOR_Y,
  computeFitViewBox,
  getCellCentre,
  getGroupBannerStyle,
  getMachineImageFilter,
  getMachineTooltipLayout,
  getMachineTooltipPath,
  getMachineX,
  getMachineY,
  getPlatformColors,
  ISOMETRIC_CONFIG,
  isoToScreen,
} from '@/features/locations/utils/isometric-layout.utils';
import type { Floor3DStatusFilter } from '@/features/locations/types/location-3d.types';
import type {
  IsometricLineLabel,
  IsometricMachineNode,
  IsometricViewBox,
} from '@/features/locations/types/isometric.types';

const STATUS_LEGEND: ReadonlyArray<{
  key: AssetStatus;
  label: string;
  color: string;
  glow: string;
}> = [
  { key: 'ACTIVE', label: 'Active', color: '#10b981', glow: 'rgba(16,185,129,0.45)' },
  {
    key: 'UNDER_MAINTENANCE',
    label: 'Maintenance',
    color: '#f59e0b',
    glow: 'rgba(245,158,11,0.45)',
  },
  { key: 'INACTIVE', label: 'Inactive', color: '#9ca3af', glow: 'rgba(156,163,175,0.45)' },
  {
    key: 'DECOMMISSIONED',
    label: 'Decomm.',
    color: '#ef4444',
    glow: 'rgba(239,68,68,0.45)',
  },
];

function doesMachineMatchZone(
  machine: IsometricMachineNode,
  activeZoneId: string | null,
  activeZoneLocationIds: Set<string> | null,
): boolean {
  if (!activeZoneId || !activeZoneLocationIds) return false;
  if (activeZoneId === '__unassigned__') return !machine.locationId;
  if (activeZoneId.endsWith('__direct')) {
    const baseId = activeZoneId.slice(0, -'__direct'.length);
    return machine.locationId === baseId;
  }
  return (
    Boolean(machine.locationId && activeZoneLocationIds.has(machine.locationId)) ||
    machine.lineLocationId === activeZoneId
  );
}

const MachinePlatform: React.FC<{
  machine: IsometricMachineNode;
  isHighlighted?: boolean;
}> = ({ machine, isHighlighted = false }) => {
  const col = getPlatformColors(machine.status);
  const cx = getMachineX(machine.gridU, machine.gridV) + ISOMETRIC_CONFIG.machineWidth / 2;
  const ay = getMachineY(machine.gridU, machine.gridV) + ANCHOR_Y;
  const { rx, ry, platformHeight: h } = ISOMETRIC_CONFIG;

  const topFace = `${cx - rx},${ay} ${cx},${ay - ry} ${cx + rx},${ay} ${cx},${ay + ry}`;
  const leftWall = `M ${cx - rx} ${ay} L ${cx} ${ay + ry} L ${cx} ${ay + ry + h} L ${cx - rx} ${ay + h} Z`;
  const rightWall = `M ${cx} ${ay + ry} L ${cx + rx} ${ay} L ${cx + rx} ${ay + h} L ${cx} ${ay + ry + h} Z`;
  const glowPts = `${cx - rx - 4},${ay + h + 1} ${cx},${ay + ry + 3} ${cx + rx + 4},${ay + h + 1} ${cx},${ay - ry - 2}`;
  const highlightPts = `${cx - rx - 5},${ay} ${cx},${ay - ry - 2.5} ${cx + rx + 5},${ay} ${cx},${ay + ry + 2.5}`;

  return (
    <g>
      {col.hasGlow && (
        <polygon
          points={glowPts}
          fill={col.glow}
          opacity={isHighlighted ? 0.9 : 0.65}
          filter="url(#iso-base-glow-filter)"
        />
      )}
      <path d={leftWall} fill={col.sideLeft} stroke={col.stroke} strokeWidth={0.8} />
      <path d={rightWall} fill={col.sideRight} stroke={col.stroke} strokeWidth={0.8} />
      <polygon points={topFace} fill={col.top} stroke={col.stroke} strokeWidth={0.8} />
      {isHighlighted && (
        <polygon
          points={highlightPts}
          fill="none"
          stroke="#2563eb"
          strokeWidth={2.4}
          data-testid={`iso-machine-highlight-${machine.id}`}
        />
      )}
    </g>
  );
};

export interface IsometricFloorSvgProps {
  machines: IsometricMachineNode[];
  lineLabels: IsometricLineLabel[];
  layoutKey: string;
  fitSignal: number;
  isDark: boolean;
  showAllLabels?: boolean;
  statusFilter?: Floor3DStatusFilter;
  activeZoneId?: string | null;
  activeZoneLocationIds?: Set<string> | null;
  onSelectMachine: (machine: IsometricMachineNode) => void;
  onDrillDownLocation?: (locationId: string) => void;
}

export const IsometricFloorSvg: React.FC<IsometricFloorSvgProps> = ({
  machines,
  lineLabels,
  layoutKey,
  fitSignal,
  isDark,
  showAllLabels = false,
  statusFilter = 'ALL',
  activeZoneId = null,
  activeZoneLocationIds = null,
  onSelectMachine,
  onDrillDownLocation,
}) => {
  const [viewBox, setViewBox] = useState<IsometricViewBox>({
    x: 0,
    y: 0,
    w: ISOMETRIC_CONFIG.viewportBaseWidth,
    h: ISOMETRIC_CONFIG.viewportBaseHeight,
  });
  const [zoomScale, setZoomScale] = useState<number>(ISOMETRIC_CONFIG.defaultZoom);
  const [hoveredMachineId, setHoveredMachineId] = useState<string | null>(null);
  const [activeLineKey, setActiveLineKey] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const panStartRef = useRef<{ x: number; y: number } | null>(null);
  const didDragRef = useRef(false);
  const lastLayoutKeyRef = useRef('');
  const lastFitSignalRef = useRef(fitSignal);
  const lastActiveZoneRef = useRef<string | null>(activeZoneId);

  const fitView = useCallback(() => {
    const { vb, scale } = computeFitViewBox(machines, ISOMETRIC_CONFIG.defaultZoom);
    setViewBox(vb);
    setZoomScale(scale);
  }, [machines]);

  useEffect(() => {
    if (lastLayoutKeyRef.current !== layoutKey) {
      lastLayoutKeyRef.current = layoutKey;
      setActiveLineKey(null);
      setHoveredMachineId(null);
      fitView();
    }
  }, [layoutKey, fitView]);

  useEffect(() => {
    if (lastFitSignalRef.current !== fitSignal) {
      lastFitSignalRef.current = fitSignal;
      fitView();
    }
  }, [fitSignal, fitView]);

  // Smoothly fit/zoom onto the selected Location Zone's machines when picked in Location Zones panel
  useEffect(() => {
    if (lastActiveZoneRef.current === activeZoneId) return;
    lastActiveZoneRef.current = activeZoneId;

    if (!activeZoneId || !activeZoneLocationIds) {
      fitView();
      return;
    }

    const zoneMachines = machines.filter((m) =>
      doesMachineMatchZone(m, activeZoneId, activeZoneLocationIds),
    );
    if (zoneMachines.length > 0) {
      const { vb, scale } = computeFitViewBox(zoneMachines, 1.05);
      setViewBox(vb);
      setZoomScale(scale);
    }
  }, [activeZoneId, activeZoneLocationIds, machines, fitView]);

  // Cursor-anchored mouse wheel zoom
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = svg.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const svgMouseX = viewBox.x + (mouseX / rect.width) * viewBox.w;
      const svgMouseY = viewBox.y + (mouseY / rect.height) * viewBox.h;

      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const newScale = Math.max(
        ISOMETRIC_CONFIG.minZoom,
        Math.min(ISOMETRIC_CONFIG.maxZoom, zoomScale * factor),
      );
      if (newScale === zoomScale) return;

      const nw = ISOMETRIC_CONFIG.viewportBaseWidth / newScale;
      const nh = ISOMETRIC_CONFIG.viewportBaseHeight / newScale;

      setViewBox({
        x: svgMouseX - (mouseX / rect.width) * nw,
        y: svgMouseY - (mouseY / rect.height) * nh,
        w: nw,
        h: nh,
      });
      setZoomScale(newScale);
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [viewBox, zoomScale]);

  const zoomToScale = useCallback(
    (target: number) => {
      const s = Math.max(
        ISOMETRIC_CONFIG.minZoom,
        Math.min(ISOMETRIC_CONFIG.maxZoom, target),
      );
      if (s === zoomScale) return;
      const cx = viewBox.x + viewBox.w / 2;
      const cy = viewBox.y + viewBox.h / 2;
      const nw = ISOMETRIC_CONFIG.viewportBaseWidth / s;
      const nh = ISOMETRIC_CONFIG.viewportBaseHeight / s;
      setViewBox({ x: cx - nw / 2, y: cy - nh / 2, w: nw, h: nh });
      setZoomScale(s);
    },
    [viewBox, zoomScale],
  );

  // Filter + painter's algorithm depth sort
  const sortedMachines = useMemo(() => {
    const filtered =
      statusFilter === 'ALL'
        ? machines
        : machines.filter((m) => m.status === statusFilter);
    return [...filtered].sort((a, b) => a.gridU + a.gridV - (b.gridU + b.gridV));
  }, [machines, statusFilter]);

  // Dynamically cover visible isometric grid
  const { gridUValues, gridVValues } = useMemo(() => {
    const tw = ISOMETRIC_CONFIG.tileWidth / 2;
    const th = ISOMETRIC_CONFIG.tileHeight / 2;
    const ox = ISOMETRIC_CONFIG.originX;
    const oy = ISOMETRIC_CONFIG.originY;
    const corners = [
      { sx: viewBox.x, sy: viewBox.y },
      { sx: viewBox.x + viewBox.w, sy: viewBox.y },
      { sx: viewBox.x, sy: viewBox.y + viewBox.h },
      { sx: viewBox.x + viewBox.w, sy: viewBox.y + viewBox.h },
    ];
    const us = corners.map(({ sx, sy }) => ((sx - ox) / tw + (sy - oy) / th) / 2);
    const vs = corners.map(({ sx, sy }) => ((sy - oy) / th - (sx - ox) / tw) / 2);
    const pad = 4;
    const uMin = Math.floor(Math.min(...us)) - pad;
    const uMax = Math.ceil(Math.max(...us)) + pad;
    const vMin = Math.floor(Math.min(...vs)) - pad;
    const vMax = Math.ceil(Math.max(...vs)) + pad;

    const uArr: number[] = [];
    for (let u = uMin; u <= uMax; u += 1) uArr.push(u);
    const vArr: number[] = [];
    for (let v = vMin; v <= vMax; v += 1) vArr.push(v);
    return { gridUValues: uArr, gridVValues: vArr };
  }, [viewBox]);

  // Support left-drag or middle-drag panning without swallowing click events
  const handleMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.button === 1) e.preventDefault();
    panStartRef.current = { x: e.clientX, y: e.clientY };
    didDragRef.current = false;
    setIsPanning(true);
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!isPanning || !panStartRef.current) return;
    const dx = e.clientX - panStartRef.current.x;
    const dy = e.clientY - panStartRef.current.y;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      didDragRef.current = true;
    }
    panStartRef.current = { x: e.clientX, y: e.clientY };

    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    setViewBox((vb) => ({
      ...vb,
      x: vb.x - dx * (vb.w / rect.width),
      y: vb.y - dy * (vb.h / rect.height),
    }));
  };

  const stopPan = () => {
    setIsPanning(false);
    panStartRef.current = null;
  };

  const stageBg = isDark ? '#0f172a' : '#eef2f6';
  const gridStroke = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(71,85,105,0.34)';

  return (
    <div
      className="relative flex-1 min-h-0 w-full overflow-hidden"
      style={{ background: stageBg }}
      data-testid="iso-stage"
    >
      {/* Isometric SVG Canvas */}
      <svg
        ref={svgRef}
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.w} ${viewBox.h}`}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopPan}
        onMouseLeave={stopPan}
        preserveAspectRatio="xMidYMid meet"
        className={`h-full w-full select-none outline-none ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        data-testid="iso-svg-canvas"
      >
        <defs>
          <filter id="iso-base-glow-filter" x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feColorMatrix
              type="matrix"
              values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0"
            />
          </filter>
        </defs>

        {/* 1. Dynamic Isometric Grid Lines */}
        <g stroke={gridStroke} strokeWidth={ISOMETRIC_CONFIG.gridLineWidth} fill="none">
          {gridUValues.map((u) => {
            const vMin = gridVValues[0];
            const vMax = gridVValues[gridVValues.length - 1];
            const s = isoToScreen(u, vMin);
            const e = isoToScreen(u, vMax);
            return <line key={`gu-${u}`} x1={s.x} y1={s.y} x2={e.x} y2={e.y} />;
          })}
          {gridVValues.map((v) => {
            const uMin = gridUValues[0];
            const uMax = gridUValues[gridUValues.length - 1];
            const s = isoToScreen(uMin, v);
            const e = isoToScreen(uMax, v);
            return <line key={`gv-${v}`} x1={s.x} y1={s.y} x2={e.x} y2={e.y} />;
          })}
        </g>

        {/* 2. Group Header Pills & Vertical Dashed Leader Lines */}
        {lineLabels.map((label) => {
          const style = getGroupBannerStyle(label.name, isDark);
          const text = label.name;
          const bw = Math.max(text.length * 7.4 + 28, 92);
          const bh = 22;
          const bx = label.bannerX;
          const by = label.bannerY;
          const baseZoneId = activeZoneId?.endsWith('__direct')
            ? activeZoneId.slice(0, -'__direct'.length)
            : activeZoneId;
          const isLineActive =
            activeLineKey === label.key ||
            Boolean(
              baseZoneId &&
                label.locationId &&
                (label.locationId === baseZoneId || activeZoneLocationIds?.has(label.locationId)),
            );

          return (
            <g
              key={`${label.key}-${label.lineIndex}`}
              style={{
                cursor: 'pointer',
                opacity:
                  (activeLineKey && activeLineKey !== label.key) ||
                  (baseZoneId &&
                    label.locationId &&
                    activeZoneLocationIds &&
                    label.locationId !== baseZoneId &&
                    !activeZoneLocationIds.has(label.locationId))
                    ? 0.25
                    : 1,
              }}
              onClick={() => {
                if (didDragRef.current) return;
                setActiveLineKey((prev) => (prev === label.key ? null : label.key));
              }}
              onDoubleClick={() => {
                if (label.locationId && label.hasChildren && onDrillDownLocation) {
                  onDrillDownLocation(label.locationId);
                }
              }}
              data-testid={`iso-lane-label-${label.key}`}
            >
              <line
                x1={bx}
                y1={label.machineTopY}
                x2={bx}
                y2={by + bh}
                stroke={style.accent}
                strokeWidth={isLineActive ? 1.8 : 1.2}
                strokeDasharray="5,4"
                opacity={isLineActive ? 0.85 : 0.45}
              />
              <rect
                x={bx - bw / 2}
                y={by}
                width={bw}
                height={bh}
                rx={3}
                ry={3}
                fill={style.bg}
                stroke={isLineActive ? style.accent : style.border}
                strokeWidth={isLineActive ? 2 : 1.2}
              />
              <text
                x={bx}
                y={by + bh / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fill={style.text}
                fontSize={10}
                fontWeight="800"
                letterSpacing="1.1px"
                fontFamily={ISOMETRIC_CONFIG.fontFamily}
              >
                {text}
              </text>
            </g>
          );
        })}

        {/* 3. Depth-Sorted Isometric Machines (Painter's Algorithm) */}
        {sortedMachines.map((machine) => {
          const mx = getMachineX(machine.gridU, machine.gridV);
          const my = getMachineY(machine.gridU, machine.gridV);
          const { x: cx, y: cy } = getCellCentre(machine.gridU, machine.gridV);
          const isHovered = hoveredMachineId === machine.id;
          const matchesZone = doesMachineMatchZone(
            machine,
            activeZoneId,
            activeZoneLocationIds,
          );
          const isHighlighted = Boolean(
            (activeLineKey && activeLineKey === machine.lineKey) ||
              (activeZoneId && matchesZone),
          );
          const dimmed = Boolean(
            (activeLineKey && activeLineKey !== machine.lineKey) ||
              (activeZoneId && activeZoneLocationIds && !matchesZone),
          );
          const showTip = isHovered || showAllLabels;
          const tipLayout = showTip ? getMachineTooltipLayout(machine) : null;

          return (
            <g
              key={machine.id}
              style={{ cursor: 'pointer', opacity: dimmed ? 0.18 : 1 }}
              onMouseEnter={() => setHoveredMachineId(machine.id)}
              onMouseLeave={() => setHoveredMachineId(null)}
              onClick={() => {
                if (didDragRef.current) return;
                onSelectMachine(machine);
              }}
              data-testid={`iso-machine-${machine.id}`}
            >
              <MachinePlatform machine={machine} isHighlighted={isHighlighted} />

              <g
                style={{
                  transformOrigin: `${cx}px ${cy}px`,
                  transform: isHovered ? `scale(${ISOMETRIC_CONFIG.hoverScale})` : 'scale(1)',
                  transition: 'transform 0.2s cubic-bezier(0.34,1.56,0.64,1)',
                }}
              >
                <image
                  href={machine.imageUrl}
                  x={mx}
                  y={my}
                  width={ISOMETRIC_CONFIG.machineWidth}
                  height={ISOMETRIC_CONFIG.machineHeight}
                  style={{ filter: getMachineImageFilter(machine.status) }}
                />

                {showTip && tipLayout && (
                  <g>
                    <path
                      d={getMachineTooltipPath(tipLayout)}
                      fill="rgba(15,23,42,0.96)"
                      stroke="#6b7280"
                      strokeWidth={1.6}
                      opacity={0.98}
                    />
                    <text
                      x={tipLayout.cx}
                      y={tipLayout.top + tipLayout.h / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#ffffff"
                      fontSize={10}
                      fontWeight={800}
                      fontFamily={ISOMETRIC_CONFIG.fontFamily}
                    >
                      {machine.name}
                    </text>
                  </g>
                )}
              </g>
            </g>
          );
        })}
      </svg>

      {/* Bottom-Left Zoom + Fit + Status Legend HUD */}
      <div
        className="absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card/95 px-3 py-1.5 shadow-card-elevated backdrop-blur-sm"
        data-testid="iso-hud-controls"
      >
        <button
          type="button"
          onClick={() => zoomToScale(zoomScale / 1.25)}
          title="Zoom Out"
          aria-label="Zoom Out"
          data-testid="iso-zoom-out-btn"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>

        <span
          className="min-w-[44px] text-center font-mono text-xs font-bold text-foreground tabular-nums"
          data-testid="iso-zoom-percent"
        >
          {Math.round(zoomScale * 100)}%
        </span>

        <button
          type="button"
          onClick={() => zoomToScale(zoomScale * 1.25)}
          title="Zoom In"
          aria-label="Zoom In"
          data-testid="iso-zoom-in-btn"
          className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
        </button>

        <div className="h-4 w-px bg-border" />

        <button
          type="button"
          onClick={fitView}
          data-testid="iso-fit-btn"
          className="rounded bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary hover:bg-primary/20 transition-colors"
        >
          Fit
        </button>

        <div className="hidden sm:block h-4 w-px bg-border" />

        <div className="hidden sm:flex items-center gap-3">
          {STATUS_LEGEND.map((item) => (
            <div key={item.key} className="flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-sm"
                style={{
                  backgroundColor: item.color,
                  boxShadow: `0 0 0 2px ${item.glow}`,
                }}
              />
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                {item.label}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Bottom-Right Subtle Hint */}
      <div className="pointer-events-none absolute bottom-3 right-3 z-10 hidden md:flex items-center gap-2 rounded-md border border-border bg-card/90 px-3 py-1.5 text-[11px] text-muted-foreground shadow-card backdrop-blur-sm">
        <span>Drag: Pan</span>
        <span>•</span>
        <span>Scroll: Zoom</span>
        <span>•</span>
        <span>Click Lane: Highlight</span>
        <span>•</span>
        <span>Click Machine: Inspect</span>
      </div>
    </div>
  );
};
