import {
  computeWarzoneTpsCameraPose,
  type WarzoneTpsCameraConfig,
  type WarzoneTpsCameraPose,
  type WarzoneTpsVec3,
} from './cerriaWarzoneTpsCamera';
import type { StaticWorldStructureObb } from './cerriaTypes';

export type MainMapCameraMode = 'classic' | 'third_person';

export const DEFAULT_MAIN_MAP_CAMERA_MODE: MainMapCameraMode = 'classic';

export const MAIN_MAP_CAMERA_MODE_STORAGE_KEY = 'bb_main_map_camera_mode_v1';
export const MAIN_MAP_CAMERA_MODE_CHANGED_EVENT = 'bb-main-map-camera-mode-changed';

export function sanitizeMainMapCameraMode(raw: unknown): MainMapCameraMode {
  return raw === 'third_person' ? 'third_person' : 'classic';
}

export function readStoredMainMapCameraMode(): MainMapCameraMode {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_MAIN_MAP_CAMERA_MODE;
  }
  try {
    const raw = window.localStorage.getItem(MAIN_MAP_CAMERA_MODE_STORAGE_KEY);
    if (!raw) return DEFAULT_MAIN_MAP_CAMERA_MODE;
    return sanitizeMainMapCameraMode(raw);
  } catch {
    return DEFAULT_MAIN_MAP_CAMERA_MODE;
  }
}

export function writeStoredMainMapCameraMode(mode: MainMapCameraMode): MainMapCameraMode {
  const clean = sanitizeMainMapCameraMode(mode);
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(MAIN_MAP_CAMERA_MODE_STORAGE_KEY, clean);
    } catch {
      // Ignore storage quota or privacy mode errors.
    }
  }
  return clean;
}

/**
 * Experimental Third-Person Camera tuning for Cerria City main map exploration.
 * Centered behind the avatar (no combat shoulder offset), comfortable street-level
 * distance with scroll zoom, full 360° orbit + sky-to-overhead pitch, and analytical
 * building wall pullback + terrain ground clearance.
 */
export const MAIN_MAP_TPS_CAMERA_CONFIG: WarzoneTpsCameraConfig = {
  minPitchRad: -0.22,
  maxPitchRad: 0.82,
  defaultPitchRad: 0.24,
  hipDistanceM: 4.9,
  adsDistanceM: 4.9,
  tankDistanceM: 6.1,
  truckDistanceM: 6.1,
  planeDistanceM: 8.6,
  airborneExtraDistanceM: 1.1,
  hipShoulderOffsetX: 0.0,
  adsShoulderOffsetX: 0.0,
  footPivotHeightM: 1.38,
  adsPivotHeightM: 1.38,
  tankPivotHeightM: 1.62,
  truckPivotHeightM: 1.62,
  planePivotHeightM: 2.4,
  hipFovDeg: 58,
  adsFovDeg: 58,
  sprintFovBoostDeg: 3.5,
  airborneFovBoostDeg: 2.5,
  tankFovDeg: 61,
  planeFovDeg: 64,
  minGroundClearanceM: 0.55,
  minCollisionDistanceM: 1.15,
  wallPaddingM: 0.35,
  lookAheadDistanceM: 20.0,
  zoomOffsetMinM: -2.1,
  zoomOffsetMaxM: 4.5,
  recoilMaxPitchRad: 0,
};

export interface MainMapThirdPersonCameraInput {
  focusX: number;
  footY: number;
  focusZ: number;
  yawRad: number;
  pitchRad: number;
  sprintBlend01?: number;
  scooterBlend01?: number;
  tramBlend01?: number;
  airborneBlend01?: number;
  zoomOffsetM?: number;
  sampleTerrainElevation: (x: number, z: number) => number;
  structures?: readonly StaticWorldStructureObb[];
  config?: WarzoneTpsCameraConfig;
}

export interface MainMapThirdPersonCameraPose extends WarzoneTpsCameraPose {
  cameraPos: WarzoneTpsVec3;
  lookAtPos: WarzoneTpsVec3;
}

export function computeMainMapThirdPersonCameraPose(
  input: MainMapThirdPersonCameraInput,
): MainMapThirdPersonCameraPose {
  const cfg = input.config ?? MAIN_MAP_TPS_CAMERA_CONFIG;
  const scooterBlend = Math.max(0, Math.min(1, input.scooterBlend01 ?? 0));
  const tramBlend = Math.max(0, Math.min(1, input.tramBlend01 ?? 0));
  const sprintBlend = Math.max(0, Math.min(1, input.sprintBlend01 ?? 0));
  const airborneBlend = Math.max(0, Math.min(1, input.airborneBlend01 ?? 0));

  const vehicleKind =
    tramBlend > 0.01 ? 'plane' : scooterBlend > 0.01 ? 'tank' : 'none';
  const vehicleBlend01 = tramBlend > 0.01 ? tramBlend : scooterBlend;

  return computeWarzoneTpsCameraPose({
    focusX: input.focusX,
    footY: input.footY,
    focusZ: input.focusZ,
    yawRad: input.yawRad,
    pitchRad: input.pitchRad,
    adsBlend01: 0,
    vehicleKind,
    vehicleBlend01,
    airborneBlend01: airborneBlend,
    sprintBlend01: sprintBlend,
    shoulderSide: 1,
    zoomOffsetM: input.zoomOffsetM ?? 0,
    recoilPitchKickRad: 0,
    sampleTerrainElevation: input.sampleTerrainElevation,
    structures: input.structures,
    config: cfg,
  });
}
