import type { StaticWorldStructureObb } from './cerriaTypes';

export type WarzoneTpsVehicleKind = 'none' | 'tank' | 'truck' | 'plane';

export interface WarzoneTpsCameraConfig {
  minPitchRad: number;
  maxPitchRad: number;
  defaultPitchRad: number;
  hipDistanceM: number;
  adsDistanceM: number;
  tankDistanceM: number;
  truckDistanceM: number;
  planeDistanceM: number;
  airborneExtraDistanceM: number;
  hipShoulderOffsetX: number;
  adsShoulderOffsetX: number;
  footPivotHeightM: number;
  adsPivotHeightM: number;
  tankPivotHeightM: number;
  truckPivotHeightM: number;
  planePivotHeightM: number;
  hipFovDeg: number;
  adsFovDeg: number;
  sprintFovBoostDeg: number;
  airborneFovBoostDeg: number;
  tankFovDeg: number;
  planeFovDeg: number;
  minGroundClearanceM: number;
  minCollisionDistanceM: number;
  wallPaddingM: number;
  lookAheadDistanceM: number;
  zoomOffsetMinM: number;
  zoomOffsetMaxM: number;
  recoilMaxPitchRad: number;
}

export const WARZONE_TPS_CAMERA_CONFIG: WarzoneTpsCameraConfig = {
  minPitchRad: -0.34,
  maxPitchRad: 0.62,
  defaultPitchRad: 0.16,
  hipDistanceM: 4.35,
  adsDistanceM: 2.35,
  tankDistanceM: 7.8,
  truckDistanceM: 8.2,
  planeDistanceM: 10.6,
  airborneExtraDistanceM: 1.85,
  hipShoulderOffsetX: 0.78,
  adsShoulderOffsetX: 0.54,
  footPivotHeightM: 1.48,
  adsPivotHeightM: 1.54,
  tankPivotHeightM: 2.15,
  truckPivotHeightM: 2.35,
  planePivotHeightM: 2.6,
  hipFovDeg: 62,
  adsFovDeg: 45,
  sprintFovBoostDeg: 4.5,
  airborneFovBoostDeg: 5.0,
  tankFovDeg: 65,
  planeFovDeg: 68,
  minGroundClearanceM: 0.58,
  minCollisionDistanceM: 0.95,
  wallPaddingM: 0.38,
  lookAheadDistanceM: 24.0,
  zoomOffsetMinM: -0.9,
  zoomOffsetMaxM: 1.8,
  recoilMaxPitchRad: 0.085,
};

export interface WarzoneTpsVec3 {
  x: number;
  y: number;
  z: number;
}

export interface WarzoneTpsCameraInput {
  focusX: number;
  footY: number;
  focusZ: number;
  yawRad: number;
  pitchRad: number;
  adsBlend01: number;
  vehicleKind: WarzoneTpsVehicleKind;
  vehicleBlend01: number;
  airborneBlend01: number;
  sprintBlend01: number;
  /** Smoothed shoulder side: +1 = right shoulder, -1 = left shoulder. */
  shoulderSide: number;
  zoomOffsetM?: number;
  recoilPitchKickRad?: number;
  sampleTerrainElevation?: (x: number, z: number) => number;
  structures?: readonly StaticWorldStructureObb[];
  config?: WarzoneTpsCameraConfig;
}

export interface WarzoneTpsCameraPose {
  cameraPos: WarzoneTpsVec3;
  lookAtPos: WarzoneTpsVec3;
  aimOrigin: WarzoneTpsVec3;
  aimDir: WarzoneTpsVec3;
  fovDeg: number;
  effectiveDistanceM: number;
  wasWallClipped: boolean;
}

export interface WarzoneTpsAimPointInput {
  cameraPos: WarzoneTpsVec3;
  aimDir: WarzoneTpsVec3;
  playerX: number;
  playerFootY: number;
  playerZ: number;
  aimPlaneHeightOffsetM?: number;
  minForwardDistanceM?: number;
  maxAimDistanceM?: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clampWarzoneTpsPitch(
  pitchRad: number,
  config: WarzoneTpsCameraConfig = WARZONE_TPS_CAMERA_CONFIG,
): number {
  return clamp(pitchRad, config.minPitchRad, config.maxPitchRad);
}

export function clampWarzoneTpsZoomOffset(
  zoomOffsetM: number,
  config: WarzoneTpsCameraConfig = WARZONE_TPS_CAMERA_CONFIG,
): number {
  return clamp(zoomOffsetM, config.zoomOffsetMinM, config.zoomOffsetMaxM);
}

/**
 * Converts a player facing yaw (`atan2(-dz, dx)`) into the matching outdoor camera yaw
 * so the TPS camera immediately looks in the same forward direction behind the player.
 *
 * Player forward from unit yaw `u`: `(cos(u), -sin(u))`.
 * Camera forward from outdoor yaw `c`: `(-sin(c), -cos(c))`.
 * Matching the two gives `c = atan2(-cos(u), sin(u)) = u - PI/2`.
 */
export function playerFacingYawToWarzoneCamYaw(playerYawRad: number): number {
  const raw = playerYawRad - Math.PI * 0.5;
  return Math.atan2(Math.sin(raw), Math.cos(raw));
}

/**
 * Intersects a 3D line segment from `origin` to `end` against an oriented bounding box (OBB)
 * resting on `terrainBaseY` with vertical extent `[terrainBaseY, terrainBaseY + heightY]`.
 * Returns normalized hit parameter `t` in `[0, 1]` or `null` if no intersection.
 */
function intersectSegmentWithStructureObb(
  origin: WarzoneTpsVec3,
  end: WarzoneTpsVec3,
  obb: StaticWorldStructureObb,
  baseY: number,
  paddingM: number,
): number | null {
  const dx = end.x - origin.x;
  const dy = end.y - origin.y;
  const dz = end.z - origin.z;

  const segLenSq = dx * dx + dy * dy + dz * dz;
  if (segLenSq < 1e-8) return null;

  // Quick 2D broad-phase reject
  const maxHalf = Math.max(obb.halfX, obb.halfZ) + paddingM + 1.0;
  const midX = (origin.x + end.x) * 0.5;
  const midZ = (origin.z + end.z) * 0.5;
  const halfSegXZ = Math.hypot(dx, dz) * 0.5 + maxHalf;
  if (Math.abs(midX - obb.x) > halfSegXZ || Math.abs(midZ - obb.z) > halfSegXZ) {
    return null;
  }

  // Transform segment into OBB local space (inverse rotation by -rotY)
  const cosR = Math.cos(obb.rotY);
  const sinR = Math.sin(obb.rotY);

  const relOx = origin.x - obb.x;
  const relOz = origin.z - obb.z;
  const localOx = relOx * cosR - relOz * sinR;
  const localOz = relOx * sinR + relOz * cosR;
  const localDx = dx * cosR - dz * sinR;
  const localDz = dx * sinR + dz * cosR;

  const minX = -(obb.halfX + paddingM);
  const maxX = obb.halfX + paddingM;
  const minZ = -(obb.halfZ + paddingM);
  const maxZ = obb.halfZ + paddingM;
  const minY = baseY - 0.5;
  const maxY = baseY + Math.max(1.2, obb.heightY) + paddingM * 0.5;

  let tMin = 0;
  let tMax = 1;

  // X slab
  if (Math.abs(localDx) < 1e-7) {
    if (localOx < minX || localOx > maxX) return null;
  } else {
    let t1 = (minX - localOx) / localDx;
    let t2 = (maxX - localOx) / localDx;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Y slab
  if (Math.abs(dy) < 1e-7) {
    if (origin.y < minY || origin.y > maxY) return null;
  } else {
    let t1 = (minY - origin.y) / dy;
    let t2 = (maxY - origin.y) / dy;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  // Z slab
  if (Math.abs(localDz) < 1e-7) {
    if (localOz < minZ || localOz > maxZ) return null;
  } else {
    let t1 = (minZ - localOz) / localDz;
    let t2 = (maxZ - localOz) / localDz;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }

  if (tMin > 0 && tMin <= 1) {
    return tMin;
  }
  return null;
}

export function clipWarzoneCameraAgainstStructures(
  anchor: WarzoneTpsVec3,
  desiredCamPos: WarzoneTpsVec3,
  structures: readonly StaticWorldStructureObb[],
  sampleTerrainElevation: ((x: number, z: number) => number) | undefined,
  config: WarzoneTpsCameraConfig = WARZONE_TPS_CAMERA_CONFIG,
): { cameraPos: WarzoneTpsVec3; clipped: boolean } {
  const dx = desiredCamPos.x - anchor.x;
  const dy = desiredCamPos.y - anchor.y;
  const dz = desiredCamPos.z - anchor.z;
  const totalDist = Math.hypot(dx, dy, dz);
  if (totalDist < 1e-5 || structures.length === 0) {
    return { cameraPos: { ...desiredCamPos }, clipped: false };
  }

  let bestT = 1.0;
  let clipped = false;
  for (let i = 0; i < structures.length; i++) {
    const obb = structures[i];
    if (obb.heightY < 0.75) continue;
    const baseY = sampleTerrainElevation ? sampleTerrainElevation(obb.x, obb.z) : 0;
    const hitT = intersectSegmentWithStructureObb(
      anchor,
      desiredCamPos,
      obb,
      baseY,
      config.wallPaddingM,
    );
    if (hitT !== null && hitT < bestT) {
      bestT = hitT;
      clipped = true;
    }
  }

  if (!clipped) {
    return { cameraPos: { ...desiredCamPos }, clipped: false };
  }

  const minT = Math.min(1, config.minCollisionDistanceM / totalDist);
  const clampedT = clamp(bestT, minT, 1);
  return {
    cameraPos: {
      x: anchor.x + dx * clampedT,
      y: anchor.y + dy * clampedT,
      z: anchor.z + dz * clampedT,
    },
    clipped: true,
  };
}

/**
 * Computes a complete Third-Person Over-the-Shoulder (TPS) camera pose for Warzone Arena.
 *
 * Yaw basis matches CerriaArena's WASD camera-relative rotation:
 * - Forward XZ: `(-sin(yaw), -cos(yaw))`
 * - Right XZ:   `(+cos(yaw), -sin(yaw))`
 */
export function computeWarzoneTpsCameraPose(
  input: WarzoneTpsCameraInput,
): WarzoneTpsCameraPose {
  const cfg = input.config ?? WARZONE_TPS_CAMERA_CONFIG;
  const ads = clamp(input.adsBlend01, 0, 1);
  const vehBlend = clamp(input.vehicleBlend01, 0, 1);
  const airBlend = clamp(input.airborneBlend01, 0, 1);
  const sprintBlend = clamp(input.sprintBlend01, 0, 1) * (1 - ads);
  const shoulderSign = clamp(input.shoulderSide, -1, 1);
  const zoomOffset = clampWarzoneTpsZoomOffset(input.zoomOffsetM ?? 0, cfg);
  const recoilKick = clamp(input.recoilPitchKickRad ?? 0, 0, cfg.recoilMaxPitchRad);

  const effectivePitch = clampWarzoneTpsPitch(input.pitchRad - recoilKick, cfg);
  const cosYaw = Math.cos(input.yawRad);
  const sinYaw = Math.sin(input.yawRad);
  const cosPitch = Math.cos(effectivePitch);
  const sinPitch = Math.sin(effectivePitch);

  // Horizontal basis aligned 1:1 with CerriaArena WASD movement
  const fwdX = -sinYaw;
  const fwdZ = -cosYaw;
  const rightX = cosYaw;
  const rightZ = -sinYaw;

  // 3D forward aim direction
  const aimDir: WarzoneTpsVec3 = {
    x: fwdX * cosPitch,
    y: -sinPitch,
    z: fwdZ * cosPitch,
  };

  // On-foot vs Vehicle target distance, pivot height, shoulder offset & FOV
  const vehicleTargetDist =
    input.vehicleKind === 'plane'
      ? cfg.planeDistanceM
      : input.vehicleKind === 'truck'
        ? cfg.truckDistanceM
        : cfg.tankDistanceM;
  const vehiclePivotH =
    input.vehicleKind === 'plane'
      ? cfg.planePivotHeightM
      : input.vehicleKind === 'truck'
        ? cfg.truckPivotHeightM
        : cfg.tankPivotHeightM;
  const vehicleTargetFov =
    input.vehicleKind === 'plane' ? cfg.planeFovDeg : cfg.tankFovDeg;

  const onFootDist =
    lerp(cfg.hipDistanceM, cfg.adsDistanceM, ads) +
    airBlend * cfg.airborneExtraDistanceM +
    zoomOffset * (1 - ads * 0.65);
  const targetDistance = lerp(onFootDist, vehicleTargetDist + zoomOffset * 0.85, vehBlend);

  const onFootPivotH = lerp(cfg.footPivotHeightM, cfg.adsPivotHeightM, ads);
  const pivotHeight = lerp(onFootPivotH, vehiclePivotH, vehBlend);

  const onFootShoulder = lerp(cfg.hipShoulderOffsetX, cfg.adsShoulderOffsetX, ads) * shoulderSign;
  // Pull shoulder gently toward center when mounted in a wide tank/truck/plane
  const shoulderOffset = lerp(onFootShoulder, 0, vehBlend);

  const onFootFov =
    lerp(cfg.hipFovDeg, cfg.adsFovDeg, ads) +
    sprintBlend * cfg.sprintFovBoostDeg +
    airBlend * cfg.airborneFovBoostDeg * (1 - ads * 0.5);
  const vehicleFov = lerp(vehicleTargetFov, cfg.adsFovDeg + 6, ads * 0.75);
  const fovDeg = lerp(onFootFov, vehicleFov, vehBlend);

  // Shoulder-offset anchor point (center-screen ray passes cleanly through this axis!)
  const anchor: WarzoneTpsVec3 = {
    x: input.focusX + rightX * shoulderOffset,
    y: input.footY + pivotHeight,
    z: input.focusZ + rightZ * shoulderOffset,
  };

  const desiredCamPos: WarzoneTpsVec3 = {
    x: anchor.x - aimDir.x * targetDistance,
    y: anchor.y - aimDir.y * targetDistance,
    z: anchor.z - aimDir.z * targetDistance,
  };

  // Prevent wall clipping via analytical OBB pullback
  const wallResolved =
    input.structures && input.structures.length > 0
      ? clipWarzoneCameraAgainstStructures(
          anchor,
          desiredCamPos,
          input.structures,
          input.sampleTerrainElevation,
          cfg,
        )
      : { cameraPos: desiredCamPos, clipped: false };

  const finalCamPos = { ...wallResolved.cameraPos };

  // Prevent camera from dipping below terrain surface when looking steeply upward
  const camTerrainY = input.sampleTerrainElevation
    ? input.sampleTerrainElevation(finalCamPos.x, finalCamPos.z)
    : 0;
  const minAllowedCamY = camTerrainY + cfg.minGroundClearanceM;
  const groundLiftY = finalCamPos.y < minAllowedCamY ? minAllowedCamY - finalCamPos.y : 0;
  if (groundLiftY > 0) {
    finalCamPos.y = minAllowedCamY;
  }

  const lookAtPos: WarzoneTpsVec3 = {
    x: anchor.x + aimDir.x * cfg.lookAheadDistanceM,
    y: anchor.y + aimDir.y * cfg.lookAheadDistanceM + groundLiftY * 0.35,
    z: anchor.z + aimDir.z * cfg.lookAheadDistanceM,
  };

  // Recompute normalized aim ray from final camera position toward lookAtPos
  const rx = lookAtPos.x - finalCamPos.x;
  const ry = lookAtPos.y - finalCamPos.y;
  const rz = lookAtPos.z - finalCamPos.z;
  const rLen = Math.hypot(rx, ry, rz) || 1;

  const effectiveDistanceM = Math.hypot(
    finalCamPos.x - anchor.x,
    finalCamPos.y - anchor.y,
    finalCamPos.z - anchor.z,
  );

  return {
    cameraPos: finalCamPos,
    lookAtPos,
    aimOrigin: finalCamPos,
    aimDir: { x: rx / rLen, y: ry / rLen, z: rz / rLen },
    fovDeg,
    effectiveDistanceM,
    wasWallClipped: wallResolved.clipped,
  };
}

/**
 * Resolves the world-space point under the Warzone TPS center crosshair.
 * Guarantees the aim point always lies strictly downrange ahead of the player so the
 * character never spins backward toward the camera when looking steeply down or upward.
 */
export function computeWarzoneTpsAimPoint(input: WarzoneTpsAimPointInput): WarzoneTpsVec3 {
  const planeOffset = input.aimPlaneHeightOffsetM ?? 1.05;
  const minForward = input.minForwardDistanceM ?? 4.5;
  const maxDist = input.maxAimDistanceM ?? 85.0;
  const targetPlaneY = input.playerFootY + planeOffset;

  const { cameraPos, aimDir } = input;
  let t = 58.0;
  if (aimDir.y < -0.025) {
    const planeT = (targetPlaneY - cameraPos.y) / aimDir.y;
    if (Number.isFinite(planeT) && planeT > 0) {
      t = clamp(planeT, minForward, maxDist);
    }
  }

  let px = cameraPos.x + aimDir.x * t;
  let py = cameraPos.y + aimDir.y * t;
  let pz = cameraPos.z + aimDir.z * t;

  // Verify the resolved aim point stays strictly ahead of the player on XZ
  const horizLen = Math.hypot(aimDir.x, aimDir.z);
  if (horizLen > 1e-4) {
    const hFwdX = aimDir.x / horizLen;
    const hFwdZ = aimDir.z / horizLen;
    const relX = px - input.playerX;
    const relZ = pz - input.playerZ;
    const forwardProj = relX * hFwdX + relZ * hFwdZ;
    if (forwardProj < minForward) {
      const push = minForward - forwardProj;
      px += hFwdX * push;
      pz += hFwdZ * push;
      py = targetPlaneY;
    }
  }

  return { x: px, y: py, z: pz };
}
