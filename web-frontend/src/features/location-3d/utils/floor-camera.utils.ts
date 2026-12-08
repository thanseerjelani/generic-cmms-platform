/**
 * Camera framing, machine focus fly-in, and orbit bounds clamping for the 3D Location Floor.
 */

import * as THREE from 'three';
import type {
  AssetNode3D,
  FloorSubZone3D,
  FloorZone3D,
} from '@/features/location-3d/types/location-3d.types';

const ASSET_HALF = 2.4;
const ZONE_PAD = 1.2;
const FLAG_HEIGHT = 5.5;
const MIN_RADIUS = 10;

export function computeContentBox(
  assets: AssetNode3D[] = [],
  zones: FloorZone3D[] = [],
): THREE.Box3 {
  const box = new THREE.Box3();
  let hasPoints = false;

  for (const asset of assets) {
    const ax = asset.position.x;
    const az = asset.position.z;
    box.expandByPoint(new THREE.Vector3(ax - ASSET_HALF, 0, az - ASSET_HALF));
    box.expandByPoint(new THREE.Vector3(ax + ASSET_HALF, 4.5, az + ASSET_HALF));
    hasPoints = true;
  }

  for (const zone of zones) {
    const zx = zone.position.x;
    const zz = zone.position.z;
    const hw = zone.width / 2 + ZONE_PAD;
    const hd = zone.depth / 2 + ZONE_PAD;
    box.expandByPoint(new THREE.Vector3(zx - hw, 0, zz - hd));
    box.expandByPoint(new THREE.Vector3(zx + hw, FLAG_HEIGHT, zz + hd));
    hasPoints = true;
  }

  if (!hasPoints) {
    box.setFromCenterAndSize(
      new THREE.Vector3(0, 2, 0),
      new THREE.Vector3(MIN_RADIUS * 2, 6, MIN_RADIUS * 2),
    );
  }

  return box;
}

export function getOverviewCameraPose(
  assets: AssetNode3D[] = [],
  zones: FloorZone3D[] = [],
  aspect = 1.77,
) {
  const box = computeContentBox(assets, zones);
  const target = box.getCenter(new THREE.Vector3());
  target.y = 1.0;

  const size = box.getSize(new THREE.Vector3());
  const fov = 44;
  const fovRad = (fov * Math.PI) / 180;
  const aspectClamped = Math.max(aspect, 0.7);
  const hFovRad = 2 * Math.atan(Math.tan(fovRad / 2) * aspectClamped);

  const distV = (size.z * 1.15) / (2 * Math.tan(fovRad / 2));
  const distH = (size.x * 1.05) / (2 * Math.tan(hFovRad / 2));
  const reqDist = Math.max(distV, distH, 24);

  const pitchRad = (24 * Math.PI) / 180;
  const yawRad = (22 * Math.PI) / 180;

  const camY = target.y + reqDist * Math.sin(pitchRad);
  const horizDist = reqDist * Math.cos(pitchRad);
  const camZ = target.z + horizDist * Math.cos(yawRad);
  const camX = target.x + horizDist * Math.sin(yawRad);

  const position = new THREE.Vector3(camX, camY, camZ);
  return {
    position,
    target,
    distance: position.distanceTo(target),
    fov,
  };
}

export function getAssetFocusPose(
  asset: AssetNode3D,
  fromCameraPos: THREE.Vector3 | null = null,
) {
  const px = asset.position.x;
  const pz = asset.position.z;
  const target = new THREE.Vector3(px, 1.5, pz);

  const dir = new THREE.Vector3(0, 0, 1);
  if (fromCameraPos) {
    dir.set(fromCameraPos.x - px, 0, fromCameraPos.z - pz);
    if (dir.lengthSq() < 0.25) {
      dir.set(0, 0, 1);
    }
    dir.normalize();
  }

  const position = new THREE.Vector3(px + dir.x * 6.5, 4.5, pz + dir.z * 6.5);
  return {
    position,
    target,
    fov: 42,
    distance: position.distanceTo(target),
  };
}

/**
 * Smooth framing pose when a specific Location Zone is clicked — zooms the camera
 * directly onto that zone and the machines inside it while keeping the hall context intact.
 */
export function getZoneFocusPose(
  zone: FloorZone3D | FloorSubZone3D,
  aspect = 1.77,
) {
  const target = new THREE.Vector3(zone.position.x, 1.0, zone.position.z);
  const fov = 44;
  const fovRad = (fov * Math.PI) / 180;
  const aspectClamped = Math.max(aspect, 0.7);
  const hFovRad = 2 * Math.atan(Math.tan(fovRad / 2) * aspectClamped);

  const distV = ((zone.depth + 4) * 1.15) / (2 * Math.tan(fovRad / 2));
  const distH = ((zone.width + 4) * 1.1) / (2 * Math.tan(hFovRad / 2));
  const reqDist = Math.max(distV, distH, 14);

  const pitchRad = (28 * Math.PI) / 180;
  const yawRad = (18 * Math.PI) / 180;

  const camY = target.y + reqDist * Math.sin(pitchRad);
  const horizDist = reqDist * Math.cos(pitchRad);
  const camZ = target.z + horizDist * Math.cos(yawRad);
  const camX = target.x + horizDist * Math.sin(yawRad);

  const position = new THREE.Vector3(camX, camY, camZ);
  return {
    position,
    target,
    fov,
    distance: position.distanceTo(target),
  };
}

export function clampOrbitCamera(
  controls: { target: THREE.Vector3; object: THREE.Camera } | null,
  hallHalfW = 70,
  hallHalfD = 60,
) {
  if (!controls) return;

  const target = controls.target;
  target.x = THREE.MathUtils.clamp(target.x, -hallHalfW, hallHalfW);
  target.y = THREE.MathUtils.clamp(target.y, 0.8, 45);
  target.z = THREE.MathUtils.clamp(target.z, -hallHalfD, hallHalfD);

  const camera = controls.object;
  camera.position.x = THREE.MathUtils.clamp(camera.position.x, -hallHalfW - 20, hallHalfW + 20);
  camera.position.y = THREE.MathUtils.clamp(camera.position.y, 3.5, 65);
  camera.position.z = THREE.MathUtils.clamp(camera.position.z, -hallHalfD - 20, hallHalfD + 20);

  const offset = camera.position.clone().sub(target);
  const dist = offset.length();
  const minDist = 5;
  const maxDist = Math.max(110, Math.max(hallHalfW, hallHalfD) * 2.2);

  if (dist > maxDist) {
    offset.multiplyScalar(maxDist / dist);
    camera.position.copy(target).add(offset);
  } else if (dist < minDist) {
    offset.multiplyScalar(minDist / Math.max(dist, 0.001));
    camera.position.copy(target).add(offset);
  }
}
