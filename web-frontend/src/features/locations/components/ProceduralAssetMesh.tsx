/**
 * Procedural 3D Asset / Machine unit with status-driven Andon tower,
 * equipment silhouette matching Category/Level, and floating label.
 */

import { memo, useMemo, useState } from 'react';
import { Billboard, Html } from '@react-three/drei';
import * as THREE from 'three';
import { ASSET_STATUS_3D_CONFIG } from '@/features/locations/utils/floor-layout.utils';
import type {
  AssetModelKind,
  AssetNode3D,
} from '@/features/locations/types/location-3d.types';
import type { AssetStatus } from '@/features/assets/types/asset.types';

export interface ProceduralAssetMeshProps {
  asset: AssetNode3D;
  isSelected: boolean;
  visible: boolean;
  showLabel?: boolean;
  onSelect: (assetId: string) => void;
}

export function EquipmentBody({
  kind,
  accentColor,
  emissiveColor,
}: {
  kind: AssetModelKind;
  accentColor: string;
  emissiveColor: string;
}) {
  if (kind === 'rotary') {
    // Pump / Motor / Rotary Unit
    return (
      <group>
        <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.2, 0.5, 1.5]} />
          <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.6} />
        </mesh>
        <mesh position={[-0.25, 0.95, 0]} rotation={[0, 0, Math.PI / 2]} castShadow>
          <cylinderGeometry args={[0.45, 0.45, 1.4, 24]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.3} metalness={0.7} />
        </mesh>
        {/* Dark cooling fin / seam bands */}
        <mesh position={[-0.5, 0.95, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.46, 0.035, 10, 24]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
        </mesh>
        <mesh position={[0.0, 0.95, 0]} rotation={[0, Math.PI / 2, 0]}>
          <torusGeometry args={[0.46, 0.035, 10, 24]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.5} />
        </mesh>
        <mesh position={[0.65, 0.9, 0]} castShadow>
          <cylinderGeometry args={[0.42, 0.42, 0.8, 20]} />
          <meshStandardMaterial color="#334155" roughness={0.35} metalness={0.65} />
        </mesh>
        {/* Wrap-around status accent band */}
        <mesh position={[0, 0.52, 0]}>
          <boxGeometry args={[2.24, 0.1, 1.54]} />
          <meshStandardMaterial color={accentColor} emissive={emissiveColor} emissiveIntensity={0.65} />
        </mesh>
      </group>
    );
  }

  if (kind === 'vessel') {
    // Compressor / Tank / Boiler / Press Vessel
    return (
      <group>
        <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
          <boxGeometry args={[2.1, 0.5, 2.1]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} metalness={0.55} />
        </mesh>
        <mesh position={[-0.2, 1.3, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.62, 0.62, 1.7, 24]} />
          <meshStandardMaterial color="#e2e8f0" roughness={0.35} metalness={0.45} />
        </mesh>
        {/* Dark structural collar bands */}
        <mesh position={[-0.2, 0.72, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.63, 0.04, 12, 28]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} />
        </mesh>
        <mesh position={[-0.2, 2.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.63, 0.04, 12, 28]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} />
        </mesh>
        <mesh position={[0.65, 1.0, 0]} castShadow>
          <boxGeometry args={[0.55, 1.1, 1.1]} />
          <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.55} />
        </mesh>
        {/* Glowing status ring around vessel */}
        <mesh position={[-0.2, 1.4, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.64, 0.065, 12, 28]} />
          <meshStandardMaterial color={accentColor} emissive={emissiveColor} emissiveIntensity={0.75} />
        </mesh>
      </group>
    );
  }

  if (kind === 'cabinet') {
    // Electrical Panel / Control Cabinet / Component Station
    return (
      <group>
        <mesh position={[0, 0.12, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.7, 0.24, 1.2]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} />
        </mesh>
        <mesh position={[0, 1.18, 0]} castShadow receiveShadow>
          <boxGeometry args={[1.6, 1.9, 1.1]} />
          <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.4} />
        </mesh>
        {/* Dark cabinet door seam */}
        <mesh position={[0, 1.18, 0.555]}>
          <boxGeometry args={[0.04, 1.75, 0.02]} />
          <meshStandardMaterial color="#0f172a" roughness={0.6} />
        </mesh>
        <mesh position={[0, 1.55, 0.56]}>
          <planeGeometry args={[1.1, 0.65]} />
          <meshBasicMaterial color="#0f172a" />
        </mesh>
        <mesh position={[0, 1.55, 0.57]}>
          <planeGeometry args={[0.95, 0.5]} />
          <meshBasicMaterial color="#0284c7" />
        </mesh>
        {/* Status strip */}
        <mesh position={[0, 0.26, 0]}>
          <boxGeometry args={[1.64, 0.1, 1.14]} />
          <meshStandardMaterial color={accentColor} emissive={emissiveColor} emissiveIntensity={0.7} />
        </mesh>
      </group>
    );
  }

  // Default: CNC / Machining Enclosure
  return (
    <group>
      <mesh position={[0, 0.5, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.4, 1.0, 2.0]} />
        <meshStandardMaterial color="#0f172a" roughness={0.4} metalness={0.6} />
      </mesh>
      <mesh position={[0, 1.5, -0.1]} castShadow receiveShadow>
        <boxGeometry args={[2.3, 1.1, 1.7]} />
        <meshStandardMaterial color="#e2e8f0" roughness={0.3} metalness={0.4} />
      </mesh>
      {/* Dark top trim cap */}
      <mesh position={[0, 2.08, -0.1]}>
        <boxGeometry args={[2.34, 0.08, 1.74]} />
        <meshStandardMaterial color="#0f172a" roughness={0.45} metalness={0.5} />
      </mesh>
      {/* Wrap-around status accent stripe */}
      <mesh position={[0, 1.03, -0.02]}>
        <boxGeometry args={[2.38, 0.11, 1.88]} />
        <meshStandardMaterial color={accentColor} emissive={emissiveColor} emissiveIntensity={0.7} />
      </mesh>
      <mesh position={[-0.2, 1.45, 0.77]}>
        <boxGeometry args={[1.2, 0.85, 0.05]} />
        <meshStandardMaterial color="#38bdf8" transparent opacity={0.45} roughness={0.1} />
      </mesh>
      <mesh position={[-0.2, 1.45, 0.2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.2, 0.2, 0.4, 16]} />
        <meshStandardMaterial color="#94a3b8" metalness={0.9} roughness={0.2} />
      </mesh>
      <group position={[0.88, 1.45, 0.85]} rotation={[0, -0.3, 0]}>
        <mesh position={[0, 0.1, 0]}>
          <boxGeometry args={[0.52, 0.42, 0.08]} />
          <meshStandardMaterial color="#0f172a" roughness={0.5} />
        </mesh>
        <mesh position={[0, 0.11, 0.045]}>
          <planeGeometry args={[0.42, 0.3]} />
          <meshBasicMaterial color="#0284c7" />
        </mesh>
      </group>
    </group>
  );
}

export function StatusBeacon({ status }: { status: AssetStatus }) {
  const cfg = ASSET_STATUS_3D_CONFIG[status] ?? ASSET_STATUS_3D_CONFIG.INACTIVE;

  return (
    <group position={[0, 2.7, 0]}>
      {/* Dark metallic collar */}
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.38, 0.09, 16, 36]} />
        <meshStandardMaterial color="#0f172a" roughness={0.35} metalness={0.65} />
      </mesh>
      {/* Glowing status core */}
      {status === 'UNDER_MAINTENANCE' || status === 'DECOMMISSIONED' ? (
        <mesh rotation={[0, Math.PI / 4, 0]}>
          <octahedronGeometry args={[0.28, 0]} />
          <meshStandardMaterial
            color={cfg.color}
            emissive={cfg.emissive}
            emissiveIntensity={1.1}
            roughness={0.2}
          />
        </mesh>
      ) : (
        <mesh>
          <sphereGeometry args={[0.28, 24, 24]} />
          <meshStandardMaterial
            color={cfg.color}
            emissive={cfg.emissive}
            emissiveIntensity={status === 'ACTIVE' ? 1.1 : 0.35}
            roughness={0.2}
          />
        </mesh>
      )}
    </group>
  );
}

export function AndonTower({ status, x = 1.35, z = -1.35 }: { status: AssetStatus; x?: number; z?: number }) {
  const cfg = ASSET_STATUS_3D_CONFIG[status] ?? ASSET_STATUS_3D_CONFIG.INACTIVE;

  return (
    <group position={[x, 0, z]}>
      {/* Pole */}
      <mesh position={[0, 1.65, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.7, 8]} />
        <meshStandardMaterial color="#94a3b8" roughness={0.4} metalness={0.7} />
      </mesh>
      {/* Decommissioned / Fault Light (Red) */}
      <mesh position={[0, 2.02, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.12, 12]} />
        <meshStandardMaterial
          color="#ef4444"
          emissive="#dc2626"
          emissiveIntensity={status === 'DECOMMISSIONED' ? 1.2 : 0.05}
          roughness={0.2}
        />
      </mesh>
      {/* Under Maintenance Light (Amber) */}
      <mesh position={[0, 2.17, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.12, 12]} />
        <meshStandardMaterial
          color="#f59e0b"
          emissive="#d97706"
          emissiveIntensity={status === 'UNDER_MAINTENANCE' ? 1.2 : 0.05}
          roughness={0.2}
        />
      </mesh>
      {/* Active / Inactive Top Light */}
      <mesh position={[0, 2.32, 0]}>
        <cylinderGeometry args={[0.08, 0.08, 0.12, 12]} />
        <meshStandardMaterial
          color={cfg.color}
          emissive={cfg.emissive}
          emissiveIntensity={status === 'ACTIVE' ? 1.1 : status === 'INACTIVE' ? 0.35 : 0.05}
          roughness={0.2}
        />
      </mesh>
      {/* Cap */}
      <mesh position={[0, 2.41, 0]}>
        <cylinderGeometry args={[0.08, 0.05, 0.06, 12]} />
        <meshStandardMaterial color="#475569" roughness={0.5} />
      </mesh>
      {/* Status floor glow */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
        <circleGeometry args={[0.5, 24]} />
        <meshBasicMaterial
          color={cfg.color}
          transparent
          opacity={0.28}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
    </group>
  );
}

export const ProceduralAssetMesh = memo<ProceduralAssetMeshProps>(function ProceduralAssetMesh({
  asset,
  isSelected,
  visible,
  showLabel = true,
  onSelect,
}) {
  const [hovered, setHovered] = useState(false);
  const statusCfg = ASSET_STATUS_3D_CONFIG[asset.status] ?? ASSET_STATUS_3D_CONFIG.INACTIVE;

  const cageGeometry = useMemo(() => new THREE.BoxGeometry(3.6, 3.3, 3.6), []);
  const pedestalGeometry = useMemo(() => new THREE.BoxGeometry(3.55, 0.12, 3.55), []);
  const posArray = useMemo<[number, number, number]>(
    () => [asset.position.x, asset.position.y, asset.position.z],
    [asset.position.x, asset.position.y, asset.position.z],
  );

  return (
    <group
      visible={visible}
      position={posArray}
      onClick={(e) => {
        e.stopPropagation();
        onSelect(asset.id);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
    >
      {/* Status-tinted floor glow pad (instantly visible at overview distance) */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.014, 0]}>
        <planeGeometry args={[4.1, 4.1]} />
        <meshBasicMaterial
          color={statusCfg.color}
          transparent
          opacity={hovered || isSelected ? 0.34 : 0.2}
          depthWrite={false}
        />
      </mesh>

      {/* Bold square status perimeter outline */}
      <mesh rotation={[-Math.PI / 2, 0, Math.PI / 4]} position={[0, 0.018, 0]}>
        <ringGeometry args={[2.55, 2.78, 4]} />
        <meshBasicMaterial
          color={hovered ? '#38bdf8' : statusCfg.color}
          transparent
          opacity={hovered || isSelected ? 0.98 : 0.85}
          depthWrite={false}
        />
      </mesh>

      {/* Dark charcoal foundation pedestal with crisp dark border trim */}
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <boxGeometry args={[3.55, 0.12, 3.55]} />
        <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.25} />
      </mesh>
      <lineSegments position={[0, 0.06, 0]}>
        <edgesGeometry args={[pedestalGeometry]} />
        <lineBasicMaterial color="#020617" />
      </lineSegments>

      {/* Inner steel deck pad */}
      <mesh position={[0, 0.125, 0]} receiveShadow>
        <boxGeometry args={[3.05, 0.03, 3.05]} />
        <meshStandardMaterial color="#475569" roughness={0.55} metalness={0.35} />
      </mesh>

      {/* Selection highlight rings & cage */}
      {isSelected && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
            <ringGeometry args={[2.15, 2.42, 48]} />
            <meshBasicMaterial color={statusCfg.color} transparent opacity={0.85} depthWrite={false} />
          </mesh>
          <lineSegments position={[0, 1.65, 0]}>
            <edgesGeometry args={[cageGeometry]} />
            <lineBasicMaterial color={statusCfg.color} />
          </lineSegments>
        </>
      )}

      {/* Procedural 3D equipment silhouette */}
      <group position={[0, 0.14, 0]}>
        <EquipmentBody
          kind={asset.modelKind}
          accentColor={statusCfg.color}
          emissiveColor={statusCfg.emissive}
        />
      </group>

      {/* Status Andon Light Tower & Overhead Status Beacon */}
      <AndonTower status={asset.status} />
      <StatusBeacon status={asset.status} />

      {/* Floating Asset Code + Name Badge (hidden when modal is open so details stay unobstructed) */}
      {showLabel && (
        <Billboard position={[0, 3.6, 0]} follow>
          <Html
            center
            transform
            distanceFactor={7.2}
            zIndexRange={[10, 1]}
            occlude={false}
            style={{ pointerEvents: 'none' }}
          >
            <div
              style={{
                background: '#0f172a',
                color: '#f8fafc',
                border: `1.5px solid ${statusCfg.color}`,
                borderRadius: 6,
                padding: '3px 9px',
                fontFamily: 'Inter, system-ui, sans-serif',
                whiteSpace: 'nowrap',
                boxShadow: '0 4px 10px rgba(0,0,0,0.3)',
                userSelect: 'none',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: statusCfg.color,
                    display: 'inline-block',
                  }}
                />
                <span style={{ fontFamily: 'monospace', fontSize: 9, color: '#94a3b8' }}>
                  {asset.assetCode}
                </span>
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1.2 }}>
                {asset.name}
              </div>
            </div>
          </Html>
        </Billboard>
      )}
    </group>
  );
});
