/**
 * Interactive WebGL 3D Floor Canvas for Locations and Assets.
 * Supports orbit/pan/zoom, smooth click fly-in to a specific Asset OR a specific Location Zone,
 * and keyboard 'R' overview reset.
 */

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { LocationZoneMesh } from '@/features/location-3d/components/LocationZoneMesh';
import { ProceduralAssetMesh } from '@/features/location-3d/components/ProceduralAssetMesh';
import {
  clampOrbitCamera,
  getAssetFocusPose,
  getOverviewCameraPose,
  getZoneFocusPose,
} from '@/features/location-3d/utils/floor-camera.utils';
import type {
  AssetNode3D,
  Floor3DStatusFilter,
  FloorSubZone3D,
  FloorZone3D,
} from '@/features/location-3d/types/location-3d.types';

type OrbitControlsHandle = React.ComponentRef<typeof OrbitControls>;

interface CameraAnimationState {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromFov: number;
  toFov: number;
  t: number;
}

interface SceneCameraRigProps {
  assets: AssetNode3D[];
  zones: FloorZone3D[];
  controlsRef: React.RefObject<OrbitControlsHandle | null>;
  layoutKey: string;
  resetSignal: number;
  selectedAsset: AssetNode3D | null;
  selectedZone: FloorZone3D | FloorSubZone3D | null;
  hallHalfW: number;
  hallHalfD: number;
}

const SceneCameraRig: React.FC<SceneCameraRigProps> = ({
  assets,
  zones,
  controlsRef,
  layoutKey,
  resetSignal,
  selectedAsset,
  selectedZone,
  hallHalfW,
  hallHalfD,
}) => {
  const { camera, size } = useThree();
  const framedKeyRef = useRef('');
  const lastResetSignalRef = useRef(resetSignal);
  const animRef = useRef<CameraAnimationState | null>(null);
  const lastFocusKeyRef = useRef<string>('overview');

  const applyOverview = useCallback(() => {
    const perspCam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);
    perspCam.aspect = aspect;
    const { position, target, distance, fov } = getOverviewCameraPose(assets, zones, aspect);

    perspCam.fov = fov;
    perspCam.position.copy(position);
    perspCam.lookAt(target);
    perspCam.near = Math.max(0.1, distance * 0.002);
    perspCam.far = Math.max(400, distance * 12);
    perspCam.updateProjectionMatrix();

    const controls = controlsRef.current;
    if (controls) {
      controls.target.copy(target);
      controls.enabled = true;
      controls.update();
    }

    framedKeyRef.current = layoutKey;
    animRef.current = null;
    lastFocusKeyRef.current = 'overview';
  }, [assets, camera, controlsRef, layoutKey, size.height, size.width, zones]);

  const animateCameraTo = useCallback(
    (position: THREE.Vector3, target: THREE.Vector3, fov: number) => {
      const perspCam = camera as THREE.PerspectiveCamera;
      const controls = controlsRef.current;
      if (controls) controls.enabled = false;

      animRef.current = {
        fromPos: perspCam.position.clone(),
        fromTarget: controls?.target.clone() ?? target.clone(),
        toPos: position,
        toTarget: target,
        fromFov: perspCam.fov,
        toFov: fov,
        t: 0,
      };
    },
    [camera, controlsRef],
  );

  useLayoutEffect(() => {
    if (framedKeyRef.current !== layoutKey) {
      applyOverview();
    }
  }, [applyOverview, layoutKey]);

  useEffect(() => {
    if (lastResetSignalRef.current !== resetSignal) {
      lastResetSignalRef.current = resetSignal;
      applyOverview();
    }
  }, [applyOverview, resetSignal]);

  // Smooth fly-in when either an Asset OR a Location Zone is selected
  useEffect(() => {
    const perspCam = camera as THREE.PerspectiveCamera;
    const aspect = size.width / Math.max(size.height, 1);

    if (selectedAsset) {
      const key = `asset:${selectedAsset.id}`;
      if (lastFocusKeyRef.current === key) return;
      lastFocusKeyRef.current = key;
      const { position, target, fov } = getAssetFocusPose(selectedAsset, perspCam.position);
      animateCameraTo(position, target, fov);
      return;
    }

    if (selectedZone) {
      const key = `zone:${selectedZone.locationId}`;
      if (lastFocusKeyRef.current === key) return;
      lastFocusKeyRef.current = key;
      const { position, target, fov } = getZoneFocusPose(selectedZone, aspect);
      animateCameraTo(position, target, fov);
      return;
    }

    if (lastFocusKeyRef.current !== 'overview') {
      lastFocusKeyRef.current = 'overview';
      const { position, target, fov } = getOverviewCameraPose(assets, zones, aspect);
      animateCameraTo(position, target, fov);
    }
  }, [animateCameraTo, assets, camera, selectedAsset, selectedZone, size.height, size.width, zones]);

  useFrame((_, delta) => {
    const anim = animRef.current;
    if (!anim) return;

    anim.t = Math.min(1, anim.t + delta / 0.65);
    const ease = 1 - (1 - anim.t) ** 3;

    const perspCam = camera as THREE.PerspectiveCamera;
    perspCam.position.lerpVectors(anim.fromPos, anim.toPos, ease);
    perspCam.fov = THREE.MathUtils.lerp(anim.fromFov, anim.toFov, ease);
    perspCam.updateProjectionMatrix();

    const controls = controlsRef.current;
    if (controls) {
      controls.target.lerpVectors(anim.fromTarget, anim.toTarget, ease);
      controls.update();
    } else {
      perspCam.lookAt(new THREE.Vector3().lerpVectors(anim.fromTarget, anim.toTarget, ease));
    }

    if (anim.t >= 1) {
      perspCam.position.copy(anim.toPos);
      perspCam.fov = anim.toFov;
      perspCam.updateProjectionMatrix();
      if (controls) {
        controls.target.copy(anim.toTarget);
        clampOrbitCamera(controls, hallHalfW, hallHalfD);
        controls.enabled = true;
        controls.update();
      }
      animRef.current = null;
    }
  });

  return null;
};

interface FloorEnvironmentProps {
  hallWidth: number;
  hallDepth: number;
  isDark: boolean;
}

const FloorEnvironment: React.FC<FloorEnvironmentProps> = ({
  hallWidth,
  hallDepth,
  isDark,
}) => {
  const floorColor = isDark ? '#1e293b' : '#b8b3a8';
  const gridColor = isDark ? '#334155' : '#9c968b';

  return (
    <group>
      <ambientLight intensity={isDark ? 1.4 : 1.85} color="#eef2f7" />
      <hemisphereLight args={['#ffffff', isDark ? '#334155' : '#cbd5e1', 1.0]} />
      <directionalLight
        position={[24, 42, 24]}
        intensity={2.4}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-hallWidth / 2}
        shadow-camera-right={hallWidth / 2}
        shadow-camera-top={hallDepth / 2}
        shadow-camera-bottom={-hallDepth / 2}
        shadow-camera-far={160}
        color="#fff8eb"
      />
      <directionalLight position={[-22, 24, -16]} intensity={0.85} color="#e2e8f0" />

      {/* Factory floor slab */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[hallWidth, hallDepth]} />
        <meshStandardMaterial color={floorColor} roughness={0.88} metalness={0.05} />
      </mesh>

      {/* Subtle architectural floor grid */}
      <gridHelper
        args={[Math.max(hallWidth, hallDepth), 24, gridColor, gridColor]}
        position={[0, 0.008, 0]}
      />

      {/* Perimeter safety aisle stripe */}
      <mesh position={[0, 0.012, hallDepth / 2 - 1.5]}>
        <boxGeometry args={[hallWidth - 3, 0.01, 0.25]} />
        <meshStandardMaterial color="#f5c518" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.012, -hallDepth / 2 + 1.5]}>
        <boxGeometry args={[hallWidth - 3, 0.01, 0.25]} />
        <meshStandardMaterial color="#f5c518" roughness={0.5} />
      </mesh>
    </group>
  );
};

export interface Floor3DCanvasProps {
  zones: FloorZone3D[];
  assets: AssetNode3D[];
  hallWidth: number;
  hallDepth: number;
  statusFilter: Floor3DStatusFilter;
  selectedAssetId: string | null;
  activeZoneId: string | null;
  onSelectAsset: (assetId: string) => void;
  onSelectZone?: (locationId: string) => void;
  onDrillDownZone?: (locationId: string) => void;
  layoutKey: string;
  resetSignal: number;
  isDark?: boolean;
}

export const Floor3DCanvas: React.FC<Floor3DCanvasProps> = ({
  zones,
  assets,
  hallWidth,
  hallDepth,
  statusFilter,
  selectedAssetId,
  activeZoneId,
  onSelectAsset,
  onSelectZone,
  onDrillDownZone,
  layoutKey,
  resetSignal,
  isDark = false,
}) => {
  const controlsRef = useRef<OrbitControlsHandle | null>(null);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId],
  );

  const selectedZone = useMemo<FloorZone3D | FloorSubZone3D | null>(() => {
    if (!activeZoneId) return null;
    for (const z of zones) {
      if (z.locationId === activeZoneId) return z;
      const sub = z.subZones.find((s) => s.locationId === activeZoneId);
      if (sub) return sub;
    }
    return null;
  }, [zones, activeZoneId]);

  const initialPreset = useMemo(
    () => getOverviewCameraPose(assets, zones, 1.77),
    // Initial mount camera preset only; SceneCameraRig manages updates afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const hallHalfW = hallWidth / 2 + 8;
  const hallHalfD = hallDepth / 2 + 8;

  const handleOrbitChange = useCallback(() => {
    clampOrbitCamera(controlsRef.current, hallHalfW, hallHalfD);
  }, [hallHalfD, hallHalfW]);

  return (
    <div
      className="relative h-full w-full cursor-grab active:cursor-grabbing"
      data-testid="floor-3d-canvas-container"
    >
      <Canvas
        shadows
        camera={{
          position: [initialPreset.position.x, initialPreset.position.y, initialPreset.position.z],
          fov: initialPreset.fov,
          near: 0.1,
          far: 400,
        }}
        style={{ width: '100%', height: '100%' }}
        gl={{
          antialias: true,
          logarithmicDepthBuffer: true,
          toneMapping: THREE.ACESFilmicToneMapping,
          toneMappingExposure: 1.05,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
      >
        <color attach="background" args={[isDark ? '#0f172a' : '#e2e8f0']} />
        <FloorEnvironment hallWidth={hallWidth} hallDepth={hallDepth} isDark={isDark} />

        {zones.map((zone) => (
          <LocationZoneMesh
            key={zone.locationId}
            zone={zone}
            activeZoneId={activeZoneId}
            totalZones={zones.length}
            showLabel={!selectedAssetId}
            onSelectZone={onSelectZone}
            onDrillDownZone={onDrillDownZone}
          />
        ))}

        {assets.map((asset) => {
          const isVisible = statusFilter === 'ALL' || asset.status === statusFilter;
          return (
            <ProceduralAssetMesh
              key={asset.id}
              asset={asset}
              isSelected={selectedAssetId === asset.id}
              visible={isVisible}
              showLabel={!selectedAssetId}
              onSelect={onSelectAsset}
            />
          );
        })}

        <SceneCameraRig
          assets={assets}
          zones={zones}
          controlsRef={controlsRef}
          layoutKey={layoutKey}
          resetSignal={resetSignal}
          selectedAsset={selectedAsset}
          selectedZone={selectedZone}
          hallHalfW={hallHalfW}
          hallHalfD={hallHalfD}
        />

        <OrbitControls
          ref={controlsRef}
          makeDefault
          enablePan
          enableZoom
          enableRotate
          minPolarAngle={0.2}
          maxPolarAngle={Math.PI / 2.05}
          minDistance={5}
          maxDistance={Math.max(110, Math.max(hallWidth, hallDepth) * 1.8)}
          dampingFactor={0.08}
          enableDamping
          onChange={handleOrbitChange}
        />
      </Canvas>
    </div>
  );
};
