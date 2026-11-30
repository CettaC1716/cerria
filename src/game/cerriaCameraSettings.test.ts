import assert from 'node:assert/strict';
import {
  DEFAULT_MAIN_MAP_CAMERA_MODE,
  MAIN_MAP_TPS_CAMERA_CONFIG,
  computeMainMapThirdPersonCameraPose,
  sanitizeMainMapCameraMode,
} from './cerriaCameraSettings';
import { clampWarzoneTpsPitch, clampWarzoneTpsZoomOffset } from './cerriaWarzoneTpsCamera';

function runTest(name: string, fn: () => void): void {
  fn();
  console.log(`PASS: ${name}`);
}

runTest('defaults to classic and sanitizes unknown camera modes', () => {
  assert.equal(DEFAULT_MAIN_MAP_CAMERA_MODE, 'classic');
  assert.equal(sanitizeMainMapCameraMode('third_person'), 'third_person');
  assert.equal(sanitizeMainMapCameraMode('classic'), 'classic');
  assert.equal(sanitizeMainMapCameraMode('first_person'), 'classic');
  assert.equal(sanitizeMainMapCameraMode(null), 'classic');
  assert.equal(sanitizeMainMapCameraMode(undefined), 'classic');
});

runTest('computes centered third-person pose behind avatar on flat city ground', () => {
  const pose = computeMainMapThirdPersonCameraPose({
    focusX: 10,
    footY: 0,
    focusZ: 20,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.defaultPitchRad,
    sampleTerrainElevation: () => 0,
  });

  // Centered behind avatar (no shoulder X offset at yaw=0)
  assert.ok(Math.abs(pose.cameraPos.x - 10) < 1e-4, `expected centered X, got ${pose.cameraPos.x}`);
  // Positioned behind (+Z for yaw=0 since forward is -Z)
  assert.ok(pose.cameraPos.z > 20, `expected camera behind focus Z, got ${pose.cameraPos.z}`);
  // Comfortable elevation above ground
  assert.ok(pose.cameraPos.y > MAIN_MAP_TPS_CAMERA_CONFIG.footPivotHeightM);
  assert.equal(pose.fovDeg, MAIN_MAP_TPS_CAMERA_CONFIG.hipFovDeg);
  assert.equal(pose.wasWallClipped, false);
});

runTest('scooter and tram blends smoothly pull camera back and widen FOV', () => {
  const walkPose = computeMainMapThirdPersonCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.defaultPitchRad,
    sampleTerrainElevation: () => 0,
  });
  const scooterPose = computeMainMapThirdPersonCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.defaultPitchRad,
    scooterBlend01: 1,
    sampleTerrainElevation: () => 0,
  });
  const tramPose = computeMainMapThirdPersonCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.defaultPitchRad,
    tramBlend01: 1,
    sampleTerrainElevation: () => 0,
  });

  assert.ok(scooterPose.effectiveDistanceM > walkPose.effectiveDistanceM + 0.8);
  assert.ok(scooterPose.fovDeg > walkPose.fovDeg);
  assert.ok(tramPose.effectiveDistanceM > scooterPose.effectiveDistanceM + 1.5);
});

runTest('pulls camera forward to avoid clipping into city buildings and respects terrain floor', () => {
  const buildingWall = [
    {
      id: 'test_wall',
      x: 0,
      z: 3.0,
      halfX: 3.0,
      halfZ: 1.0,
      rotY: 0,
      heightY: 8.0,
      mat: 'concrete' as const,
    },
  ];
  const clippedPose = computeMainMapThirdPersonCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.defaultPitchRad,
    sampleTerrainElevation: () => 0,
    structures: buildingWall,
  });

  assert.equal(clippedPose.wasWallClipped, true);
  assert.ok(clippedPose.cameraPos.z < 2.0, `expected camera in front of wall, got z=${clippedPose.cameraPos.z}`);

  const lowPitchPose = computeMainMapThirdPersonCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: MAIN_MAP_TPS_CAMERA_CONFIG.minPitchRad,
    sampleTerrainElevation: () => 0,
  });
  assert.ok(
    lowPitchPose.cameraPos.y >= MAIN_MAP_TPS_CAMERA_CONFIG.minGroundClearanceM - 1e-4,
    `expected ground clearance, got y=${lowPitchPose.cameraPos.y}`,
  );
});

runTest('clamps main-map third-person pitch and zoom within configured limits', () => {
  assert.equal(
    clampWarzoneTpsPitch(-2.0, MAIN_MAP_TPS_CAMERA_CONFIG),
    MAIN_MAP_TPS_CAMERA_CONFIG.minPitchRad,
  );
  assert.equal(
    clampWarzoneTpsPitch(2.0, MAIN_MAP_TPS_CAMERA_CONFIG),
    MAIN_MAP_TPS_CAMERA_CONFIG.maxPitchRad,
  );
  assert.equal(
    clampWarzoneTpsZoomOffset(-99, MAIN_MAP_TPS_CAMERA_CONFIG),
    MAIN_MAP_TPS_CAMERA_CONFIG.zoomOffsetMinM,
  );
  assert.equal(
    clampWarzoneTpsZoomOffset(99, MAIN_MAP_TPS_CAMERA_CONFIG),
    MAIN_MAP_TPS_CAMERA_CONFIG.zoomOffsetMaxM,
  );
});
