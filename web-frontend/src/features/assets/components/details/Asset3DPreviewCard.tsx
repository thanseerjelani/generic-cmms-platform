/**
 * Asset3DPreviewCard — Right-side sticky Interactive 3D Preview panel for Asset Details.
 * Reuses the platform's procedural 3D equipment models, status lighting, and orbit controls.
 */

import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { Box, RotateCcw } from 'lucide-react';
import { AssetStatusBadge } from '@/features/assets/components/AssetStatusBadge';
import {
  AndonTower,
  EquipmentBody,
  StatusBeacon,
} from '@/features/locations/components/ProceduralAssetMesh';
import {
  ASSET_STATUS_3D_CONFIG,
  resolveAssetModelKind,
} from '@/features/locations/utils/floor-layout.utils';
import type { AssetModelKind } from '@/features/locations/types/location-3d.types';
import type { AssetDetail } from '@/features/assets/types/asset.types';
import { useUIStore } from '@/store/ui.store';

export interface Asset3DPreviewCardProps {
  asset: AssetDetail;
}

type OrbitControlsHandle = React.ComponentRef<typeof OrbitControls>;

const MODEL_KIND_LABELS: Record<AssetModelKind, string> = {
  enclosure: 'CNC / Enclosure',
  vessel: 'Compressor / Vessel',
  rotary: 'Pump / Rotary',
  cabinet: 'Control Cabinet',
};

const INITIAL_CAMERA_POS: [number, number, number] = [5.5, 4.6, 5.9];
const INITIAL_TARGET: [number, number, number] = [0, 1.25, 0];
const BASE_FOV = 42;
const BOUNDING_RADIUS = 2.65;

function hasWebGLSupport(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  if (!window.WebGLRenderingContext) return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

const SingleAssetStage: React.FC<{
  asset: AssetDetail;
  modelKind: AssetModelKind;
  isDark: boolean;
  controlsRef: React.RefObject<OrbitControlsHandle>;
}> = ({ asset, modelKind, isDark, controlsRef }) => {
  const statusCfg = ASSET_STATUS_3D_CONFIG[asset.status] ?? ASSET_STATUS_3D_CONFIG.INACTIVE;
  const { camera, size } = useThree();
  const pedestalGeo = useMemo(() => new THREE.BoxGeometry(3.4, 0.14, 3.4), []);
  const bgColor = isDark ? '#0f172a' : '#f1f5f9';
  const gridMain = isDark ? '#334155' : '#94a3b8';
  const gridSub = isDark ? '#1e293b' : '#cbd5e1';

  const applyFittedCamera = useCallback(() => {
    const persp = camera as THREE.PerspectiveCamera;
    const aspect = Math.max(size.width, 1) / Math.max(size.height, 1);
    const halfV = THREE.MathUtils.degToRad(BASE_FOV / 2);
    const distV = BOUNDING_RADIUS / Math.tan(halfV);
    const distH = BOUNDING_RADIUS / (Math.tan(halfV) * Math.min(aspect, 1));
    const fitDistance = Math.max(distV, distH) * 1.16;

    const targetVec = new THREE.Vector3(...INITIAL_TARGET);
    const dirVec = new THREE.Vector3(...INITIAL_CAMERA_POS).sub(targetVec).normalize();

    persp.fov = BASE_FOV;
    persp.aspect = aspect;
    persp.position.copy(targetVec).addScaledVector(dirVec, fitDistance);
    persp.lookAt(targetVec);
    persp.updateProjectionMatrix();

    const controls = controlsRef.current;
    if (controls) {
      controls.target.copy(targetVec);
      controls.update();
      controls.saveState();
    }
  }, [camera, controlsRef, size.height, size.width]);

  useLayoutEffect(() => {
    applyFittedCamera();
  }, [applyFittedCamera, asset.id]);

  return (
    <>
      <color attach="background" args={[bgColor]} />
      <ambientLight intensity={isDark ? 0.65 : 0.85} />
      <hemisphereLight
        args={[isDark ? '#cbd5e1' : '#ffffff', isDark ? '#1e293b' : '#cbd5e1', 0.65]}
      />
      <directionalLight
        position={[6, 9, 5]}
        intensity={isDark ? 1.15 : 1.3}
        castShadow
        shadow-mapSize={[512, 512]}
      />
      <directionalLight position={[-5, 4, -4]} intensity={0.45} />

      <gridHelper args={[14, 14, gridMain, gridSub]} position={[0, 0, 0]} />

      <group position={[0, 0, 0]}>
        {/* Status Floor Glow Ring */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[2.1, 2.38, 48]} />
          <meshBasicMaterial
            color={statusCfg.color}
            transparent
            opacity={0.75}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <circleGeometry args={[2.35, 48]} />
          <meshBasicMaterial
            color={statusCfg.color}
            transparent
            opacity={0.14}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>

        {/* Charcoal Pedestal */}
        <mesh position={[0, 0.07, 0]} receiveShadow>
          <boxGeometry args={[3.4, 0.14, 3.4]} />
          <meshStandardMaterial color="#1e293b" roughness={0.65} metalness={0.25} />
        </mesh>
        <lineSegments position={[0, 0.07, 0]}>
          <edgesGeometry args={[pedestalGeo]} />
          <lineBasicMaterial color="#020617" />
        </lineSegments>

        {/* Steel Deck */}
        <mesh position={[0, 0.15, 0]} receiveShadow>
          <boxGeometry args={[2.95, 0.03, 2.95]} />
          <meshStandardMaterial color="#475569" roughness={0.55} metalness={0.35} />
        </mesh>

        {/* Procedural Machine Model */}
        <group position={[0, 0.16, 0]}>
          <EquipmentBody
            kind={modelKind}
            accentColor={statusCfg.color}
            emissiveColor={statusCfg.emissive}
          />
        </group>

        <AndonTower status={asset.status} />
        <StatusBeacon status={asset.status} />
      </group>

      <OrbitControls
        ref={controlsRef}
        target={INITIAL_TARGET}
        enablePan={false}
        autoRotate
        autoRotateSpeed={0.9}
        minDistance={3.2}
        maxDistance={14}
        maxPolarAngle={Math.PI / 2 - 0.08}
      />
    </>
  );
};

export const Asset3DPreviewCard: React.FC<Asset3DPreviewCardProps> = ({ asset }) => {
  const controlsRef = useRef<OrbitControlsHandle>(null);
  const [renderKey, setRenderKey] = useState(0);
  const webglSupported = useMemo(() => hasWebGLSupport(), []);

  const theme = useUIStore((s) => s.theme);
  const isDark =
    theme === 'dark' ||
    (typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  const modelKind = useMemo(() => resolveAssetModelKind(asset), [asset]);
  const modelLabel = MODEL_KIND_LABELS[modelKind];

  const handleResetView = () => {
    const controls = controlsRef.current;
    if (controls) {
      controls.reset();
    } else {
      setRenderKey((k) => k + 1);
    }
  };

  return (
    <aside
      className="rounded-lg border border-border bg-card shadow-card overflow-hidden"
      data-testid="asset-3d-preview-card"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-primary">
            <Box className="h-4 w-4" aria-hidden="true" />
          </div>
          <h2 className="font-display text-sm font-bold text-foreground truncate">
            Interactive 3D Preview
          </h2>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="hidden sm:inline-flex items-center rounded border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
            Drag to Rotate
          </span>
          <button
            type="button"
            onClick={handleResetView}
            title="Reset 3D camera"
            aria-label="Reset 3D camera"
            data-testid="asset-3d-reset-btn"
            className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 3D Viewport */}
      <div
        className="relative h-[280px] sm:h-[310px] w-full bg-muted/40 border-b border-border"
        data-testid="asset-3d-viewport"
      >
        {webglSupported ? (
          <Canvas
            key={renderKey}
            shadows
            dpr={[1, 2]}
            camera={{ position: INITIAL_CAMERA_POS, fov: BASE_FOV }}
            className="h-full w-full"
          >
            <SingleAssetStage
              asset={asset}
              modelKind={modelKind}
              isDark={isDark}
              controlsRef={controlsRef}
            />
          </Canvas>
        ) : (
          <div
            className="flex h-full w-full flex-col items-center justify-center gap-2.5 p-6 text-center bg-muted/30"
            data-testid="asset-3d-fallback"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
              <Box className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-foreground">{asset.name}</p>
              <p className="font-mono text-[11px] text-muted-foreground">
                3D Model: {modelLabel}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Status & Model Metadata Chips */}
      <div className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <AssetStatusBadge status={asset.status} />
          <span
            className="inline-flex items-center rounded-md border border-border bg-muted/50 px-2 py-0.5 font-mono text-[11px] font-medium text-foreground"
            data-testid="asset-3d-model-chip"
          >
            Model: {modelLabel}
          </span>
        </div>
      </div>
    </aside>
  );
};
