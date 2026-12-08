/**
 * 3D Location Zone floor pad, nested Sub-Zone bays, perimeter outlines,
 * and floating Location Type + Name banners with double-click drill-down.
 */

import React, { useMemo, useState } from 'react';
import { Billboard, Html } from '@react-three/drei';
import * as THREE from 'three';
import type {
  FloorSubZone3D,
  FloorZone3D,
} from '@/features/location-3d/types/location-3d.types';

export interface LocationZoneMeshProps {
  zone: FloorZone3D;
  activeZoneId?: string | null;
  totalZones?: number;
  showLabel?: boolean;
  onSelectZone?: (locationId: string) => void;
  onDrillDownZone?: (locationId: string) => void;
}

interface SubZonePadProps {
  sub: FloorSubZone3D;
  parentZonePos: FloorZone3D['position'];
  isSubSelected: boolean;
  showSubLabel: boolean;
  onHoverChange: (id: string | null) => void;
  onSelectZone?: (locationId: string) => void;
  onDrillDownZone?: (locationId: string) => void;
}

const SubZonePad: React.FC<SubZonePadProps> = ({
  sub,
  parentZonePos,
  isSubSelected,
  showSubLabel,
  onHoverChange,
  onSelectZone,
  onDrillDownZone,
}) => {
  const borderGeometry = useMemo(
    () => new THREE.EdgesGeometry(new THREE.PlaneGeometry(sub.width, sub.depth)),
    [sub.width, sub.depth],
  );

  const relX = sub.position.x - parentZonePos.x;
  const relZ = sub.position.z - parentZonePos.z;

  return (
    <group position={[relX, 0.018, relZ]}>
      {/* Inner Sub-Zone floor pad */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelectZone?.(sub.locationId);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (sub.hasChildren && !sub.isDirectFallback) {
            onDrillDownZone?.(sub.locationId);
          }
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          onHoverChange(sub.locationId);
        }}
        onPointerOut={() => onHoverChange(null)}
      >
        <planeGeometry args={[sub.width, sub.depth]} />
        <meshStandardMaterial
          color={sub.color}
          transparent
          opacity={isSubSelected ? 0.28 : 0.14}
          roughness={0.85}
          metalness={0.05}
          depthWrite={false}
        />
      </mesh>

      {/* Crisp inner boundary outline */}
      <lineSegments
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.015, 0]}
        geometry={borderGeometry}
      >
        <lineBasicMaterial
          color={sub.color}
          transparent
          opacity={isSubSelected ? 0.98 : 0.72}
        />
      </lineSegments>

      {/* Subtle 3D corner anchor markers so sub-zone divisions read cleanly from overview */}
      {[
        [-sub.width / 2 + 0.14, -sub.depth / 2 + 0.14],
        [sub.width / 2 - 0.14, -sub.depth / 2 + 0.14],
        [-sub.width / 2 + 0.14, sub.depth / 2 - 0.14],
        [sub.width / 2 - 0.14, sub.depth / 2 - 0.14],
      ].map(([cx, cz], idx) => (
        <mesh key={idx} position={[cx, 0.08, cz]}>
          <boxGeometry args={[0.22, 0.14, 0.22]} />
          <meshStandardMaterial color={sub.color} roughness={0.4} metalness={0.3} />
        </mesh>
      ))}

      {/* Compact Sub-Zone pill anchored along front edge */}
      {showSubLabel && (
        <Billboard position={[0, 0.85, sub.depth / 2 - 0.1]} follow>
          <Html
            center
            transform
            distanceFactor={6.8}
            zIndexRange={[12, 4]}
            occlude={false}
            style={{ pointerEvents: 'none' }}
          >
            <div
              style={{
                background: 'rgba(15, 23, 42, 0.9)',
                color: '#f8fafc',
                padding: '2px 8px',
                borderRadius: 5,
                border: isSubSelected
                  ? `2px solid ${sub.color}`
                  : `1px solid ${sub.color}`,
                boxShadow: '0 4px 10px rgba(15,23,42,0.28)',
                fontFamily: 'Inter, system-ui, sans-serif',
                whiteSpace: 'nowrap',
                userSelect: 'none',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <span
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 2,
                  background: sub.color,
                  display: 'inline-block',
                  flexShrink: 0,
                }}
              />
              <span
                style={{
                  fontSize: 8,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#94a3b8',
                }}
              >
                {sub.typeName || sub.typeCode}
              </span>
              <span style={{ fontSize: 10, fontWeight: 700 }}>{sub.name}</span>
              <span
                style={{
                  fontSize: 9,
                  fontFamily: 'JetBrains Mono, monospace',
                  color: '#cbd5e1',
                }}
              >
                ({sub.assetCount})
              </span>
            </div>
          </Html>
        </Billboard>
      )}
    </group>
  );
};

export const LocationZoneMesh: React.FC<LocationZoneMeshProps> = ({
  zone,
  activeZoneId = null,
  totalZones = 1,
  showLabel = true,
  onSelectZone,
  onDrillDownZone,
}) => {
  const [hoveredSubId, setHoveredSubId] = useState<string | null>(null);

  const borderGeometry = useMemo(
    () => new THREE.EdgesGeometry(new THREE.PlaneGeometry(zone.width, zone.depth)),
    [zone.width, zone.depth],
  );

  const isSelected = activeZoneId === zone.locationId;
  const hasSelectedSub = zone.subZones.some((s) => s.locationId === activeZoneId);
  const isZoneOrSubSelected = isSelected || hasSelectedSub;

  return (
    <group position={[zone.position.x, zone.position.y, zone.position.z]}>
      {/* Outer tinted floor pad — click to zoom, double-click to step inside */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelectZone?.(zone.locationId);
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (zone.hasChildren && !zone.isDirectFallback) {
            onDrillDownZone?.(zone.locationId);
          }
        }}
      >
        <planeGeometry args={[zone.width, zone.depth]} />
        <meshStandardMaterial
          color={zone.color}
          transparent
          opacity={isZoneOrSubSelected ? 0.14 : 0.08}
          roughness={0.9}
          metalness={0.05}
          depthWrite={false}
        />
      </mesh>

      {/* Outer perimeter boundary outline */}
      <lineSegments
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.025, 0]}
        geometry={borderGeometry}
      >
        <lineBasicMaterial
          color={zone.color}
          transparent
          opacity={isZoneOrSubSelected ? 0.95 : 0.6}
        />
      </lineSegments>

      {/* Nested child Sub-Zones (rooms / areas / lines / floors) inside this Location */}
      {zone.subZones.map((sub) => {
        const isSubSelected = activeZoneId === sub.locationId;
        const showSubLabel =
          showLabel &&
          (isZoneOrSubSelected || totalZones <= 3 || hoveredSubId === sub.locationId);

        return (
          <SubZonePad
            key={sub.locationId}
            sub={sub}
            parentZonePos={zone.position}
            isSubSelected={isSubSelected}
            showSubLabel={showSubLabel}
            onHoverChange={setHoveredSubId}
            onSelectZone={onSelectZone}
            onDrillDownZone={onDrillDownZone}
          />
        );
      })}

      {/* Floating Location Type + Name Banner */}
      {showLabel && (
        <Billboard position={[0, 5.2, -zone.depth / 2 + 0.6]} follow>
          <Html
            center
            transform
            distanceFactor={8.5}
            zIndexRange={[15, 5]}
            occlude={false}
            style={{ pointerEvents: 'none' }}
          >
            <div
              style={{
                background: zone.color,
                color: '#ffffff',
                padding: '5px 14px',
                borderRadius: 6,
                border: isZoneOrSubSelected
                  ? '2px solid #ffffff'
                  : '1.5px solid rgba(255,255,255,0.4)',
                boxShadow: '0 6px 14px rgba(15,23,42,0.28)',
                fontFamily: 'Inter, system-ui, sans-serif',
                textAlign: 'center',
                whiteSpace: 'nowrap',
                userSelect: 'none',
              }}
            >
              <div
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  opacity: 0.92,
                }}
              >
                {zone.typeName || zone.typeCode} • {zone.assetCount}{' '}
                {zone.assetCount === 1 ? 'Asset' : 'Assets'}
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  letterSpacing: '0.03em',
                  lineHeight: 1.2,
                }}
              >
                {zone.name}
              </div>
              {zone.subZones.length > 0 && !zone.isDirectFallback && (
                <div
                  style={{
                    fontSize: 8.5,
                    fontWeight: 600,
                    opacity: 0.88,
                    marginTop: 2,
                  }}
                >
                  {zone.subZones.length}{' '}
                  {zone.subZones.length === 1 ? 'Sub-zone' : 'Sub-zones'} • Double-click to open
                </div>
              )}
            </div>
          </Html>
        </Billboard>
      )}
    </group>
  );
};
