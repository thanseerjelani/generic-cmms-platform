/**
 * 3D Location Zone floor pad, perimeter outline, and floating Location Type + Name banner.
 */

import React, { useMemo } from 'react';
import { Billboard, Html } from '@react-three/drei';
import * as THREE from 'three';
import type { FloorZone3D } from '@/features/location-3d/types/location-3d.types';

export interface LocationZoneMeshProps {
  zone: FloorZone3D;
  isSelected?: boolean;
  showLabel?: boolean;
  onSelectZone?: (locationId: string) => void;
}

export const LocationZoneMesh: React.FC<LocationZoneMeshProps> = ({
  zone,
  isSelected = false,
  showLabel = true,
  onSelectZone,
}) => {
  const borderGeometry = useMemo(
    () => new THREE.EdgesGeometry(new THREE.PlaneGeometry(zone.width, zone.depth)),
    [zone.width, zone.depth],
  );

  return (
    <group position={[zone.position.x, zone.position.y, zone.position.z]}>
      {/* Tinted floor pad — click to focus/zoom onto this Location zone */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={(e) => {
          e.stopPropagation();
          onSelectZone?.(zone.locationId);
        }}
      >
        <planeGeometry args={[zone.width, zone.depth]} />
        <meshStandardMaterial
          color={zone.color}
          transparent
          opacity={isSelected ? 0.16 : 0.09}
          roughness={0.9}
          metalness={0.05}
          depthWrite={false}
        />
      </mesh>

      {/* Perimeter boundary outline */}
      <lineSegments
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.025, 0]}
        geometry={borderGeometry}
      >
        <lineBasicMaterial color={zone.color} transparent opacity={isSelected ? 0.9 : 0.55} />
      </lineSegments>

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
                border: isSelected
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
            </div>
          </Html>
        </Billboard>
      )}
    </group>
  );
};
