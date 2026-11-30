import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WARZONE_TPS_CAMERA_CONFIG,
  clampWarzoneTpsPitch,
  computeWarzoneTpsAimPoint,
  computeWarzoneTpsCameraPose,
  playerFacingYawToWarzoneCamYaw,
} from './cerriaWarzoneTpsCamera';
import type { StaticWorldStructureObb } from './cerriaTypes';

test('Warzone TPS hip-fire places camera behind right shoulder looking downrange along -Z at yaw=0', () => {
  const pose = computeWarzoneTpsCameraPose({
    focusX: 10,
    footY: 0,
    focusZ: 20,
    yawRad: 0,
    pitchRad: WARZONE_TPS_CAMERA_CONFIG.defaultPitchRad,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });

  // At yaw=0: forward is -Z, right is +X
  assert.ok(pose.cameraPos.x > 10.5, 'camera should be offset to the right shoulder (+X)');
  assert.ok(pose.cameraPos.z > 23.0, 'camera should sit behind the player (+Z)');
  assert.ok(pose.lookAtPos.z < 10, 'lookAt point should be well ahead downrange (-Z)');
  assert.ok(
    Math.abs(pose.cameraPos.x - pose.lookAtPos.x) < 1e-4,
    'shoulder ray should stay parallel to forward axis with zero lateral parallax skew',
  );
  assert.equal(pose.fovDeg, WARZONE_TPS_CAMERA_CONFIG.hipFovDeg);
  assert.equal(pose.wasWallClipped, false);
});

test('Warzone TPS ADS zoom narrows FOV and moves camera closer over shoulder', () => {
  const hip = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.14,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const ads = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.14,
    adsBlend01: 1,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });

  assert.ok(ads.effectiveDistanceM < hip.effectiveDistanceM - 1.5);
  assert.ok(ads.fovDeg < hip.fovDeg - 12);
  assert.ok(ads.cameraPos.x < hip.cameraPos.x && ads.cameraPos.x > 0.35);
});

test('Warzone TPS left-shoulder swap mirrors lateral offset cleanly', () => {
  const right = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.16,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const left = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.16,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: -1,
  });

  assert.ok(Math.abs(right.cameraPos.x + left.cameraPos.x) < 1e-6);
  assert.ok(left.cameraPos.x < -0.5);
});

test('Warzone TPS pulls camera back smoothly for mounted Tank and Jump Pad airtime', () => {
  const onFoot = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.16,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const airborne = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 4.5,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.22,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 1,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const tank = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.2,
    adsBlend01: 0,
    vehicleKind: 'tank',
    vehicleBlend01: 1,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });

  assert.ok(airborne.effectiveDistanceM > onFoot.effectiveDistanceM + 1.2);
  assert.ok(airborne.fovDeg > onFoot.fovDeg);
  assert.ok(tank.effectiveDistanceM > onFoot.effectiveDistanceM + 2.5);
  assert.ok(Math.abs(tank.cameraPos.x) < 1e-5, 'tank chase cam should center behind hull');
});

test('Warzone TPS pulls camera forward when backed up against a building OBB and respects ground clearance', () => {
  const wallBehindPlayer: StaticWorldStructureObb = {
    id: 'test-hq-wall',
    x: 0.78,
    z: 2.2,
    halfX: 3.0,
    halfZ: 0.6,
    rotY: 0,
    heightY: 6.0,
    mat: 'concrete',
  };

  const clipped = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.12,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
    structures: [wallBehindPlayer],
    sampleTerrainElevation: () => 0,
  });

  assert.equal(clipped.wasWallClipped, true);
  assert.ok(
    clipped.cameraPos.z < 1.7,
    `camera should pull in front of wall (got z=${clipped.cameraPos.z})`,
  );

  // Looking steeply upward near ground should never clip below terrain + clearance
  const skyLook = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: clampWarzoneTpsPitch(-1.2),
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
    sampleTerrainElevation: () => 1.0,
  });

  assert.ok(skyLook.cameraPos.y >= 1.0 + WARZONE_TPS_CAMERA_CONFIG.minGroundClearanceM - 1e-5);
});

test('Warzone TPS crosshair aim point stays strictly ahead of player for both downward and upward aim', () => {
  const poseDown = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: 0.55,
    adsBlend01: 0,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const aimDown = computeWarzoneTpsAimPoint({
    cameraPos: poseDown.cameraPos,
    aimDir: poseDown.aimDir,
    playerX: 0,
    playerFootY: 0,
    playerZ: 0,
  });
  assert.ok(aimDown.z <= -4.0, 'steep downward aim must remain in front of player (-Z)');

  const poseUp = computeWarzoneTpsCameraPose({
    focusX: 0,
    footY: 0,
    focusZ: 0,
    yawRad: 0,
    pitchRad: -0.25,
    adsBlend01: 1,
    vehicleKind: 'none',
    vehicleBlend01: 0,
    airborneBlend01: 0,
    sprintBlend01: 0,
    shoulderSide: 1,
  });
  const aimUp = computeWarzoneTpsAimPoint({
    cameraPos: poseUp.cameraPos,
    aimDir: poseUp.aimDir,
    playerX: 0,
    playerFootY: 0,
    playerZ: 0,
  });
  assert.ok(aimUp.z < -20, 'upward sky aim must project far downrange (-Z)');
  assert.ok(aimUp.y > 5, 'upward sky aim must elevate above ground');
});

test('playerFacingYawToWarzoneCamYaw aligns camera forward with player spawn facing direction', () => {
  const playerFacingNorth = Math.PI * 0.5; // (cos, -sin) = (0, -1)
  const camYawNorth = playerFacingYawToWarzoneCamYaw(playerFacingNorth);
  assert.ok(Math.abs(camYawNorth) < 1e-6);

  const playerFacingEast = 0; // (cos, -sin) = (1, 0)
  const camYawEast = playerFacingYawToWarzoneCamYaw(playerFacingEast);
  // Camera forward = (-sin(camYaw), -cos(camYaw)) = (+1, 0)
  assert.ok(Math.abs(-Math.sin(camYawEast) - 1) < 1e-6);
  assert.ok(Math.abs(-Math.cos(camYawEast)) < 1e-6);
});
