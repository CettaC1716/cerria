import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WARZONE_LOCOMOTION_CONFIG,
  resolveWarzoneCrosshairAimAssist,
  stepWarzoneTpsLocomotion,
} from './cerriaWarzoneLocomotion';

test('Warzone TPS locomotion aligns W/A/S/D to camera yaw identically without team inversion', () => {
  // Camera yaw = 0 -> forward is -Z, right is +X
  const fwd = stepWarzoneTpsLocomotion({
    rawInputForward: 1,
    rawInputRight: 0,
    cameraYawRad: 0,
    currentVx: 0,
    currentVz: 0,
    dt: 0.05,
    isShiftHeld: false,
    isAdsActive: false,
    isFiring: false,
    isArmed: true,
    isCarryingCrate: false,
    isGrounded: true,
  });
  assert.ok(fwd.vz < -1.0, 'W should accelerate forward toward -Z');
  assert.ok(Math.abs(fwd.vx) < 1e-6);

  // Camera rotated 90 deg left (yaw = +PI/2) -> forward is -X, right is -Z
  const leftYawFwd = stepWarzoneTpsLocomotion({
    rawInputForward: 1,
    rawInputRight: 0,
    cameraYawRad: Math.PI * 0.5,
    currentVx: 0,
    currentVz: 0,
    dt: 0.05,
    isShiftHeld: false,
    isAdsActive: false,
    isFiring: false,
    isArmed: true,
    isCarryingCrate: false,
    isGrounded: true,
  });
  assert.ok(leftYawFwd.vx < -1.0, 'W at yaw=+90deg should accelerate toward -X');
  assert.ok(Math.abs(leftYawFwd.vz) < 1e-5);
});

test('Warzone TPS speed bands match 8-way GLB animation thresholds for ADS, jog, strafe, backpedal, and sprint', () => {
  const stepToSteady = (overrides: Partial<Parameters<typeof stepWarzoneTpsLocomotion>[0]>) => {
    let vx = 0;
    let vz = 0;
    let last = stepWarzoneTpsLocomotion({
      rawInputForward: 1,
      rawInputRight: 0,
      cameraYawRad: 0,
      currentVx: vx,
      currentVz: vz,
      dt: 0.05,
      isShiftHeld: false,
      isAdsActive: false,
      isFiring: false,
      isArmed: true,
      isCarryingCrate: false,
      isGrounded: true,
      ...overrides,
    });
    for (let i = 0; i < 20; i++) {
      last = stepWarzoneTpsLocomotion({
        rawInputForward: 1,
        rawInputRight: 0,
        cameraYawRad: 0,
        currentVx: last.vx,
        currentVz: last.vz,
        dt: 0.05,
        isShiftHeld: false,
        isAdsActive: false,
        isFiring: false,
        isArmed: true,
        isCarryingCrate: false,
        isGrounded: true,
        ...overrides,
      });
    }
    return last;
  };

  const adsWalk = stepToSteady({ isAdsActive: true, isShiftHeld: true });
  assert.ok(adsWalk.speedMps < 3.8, `ADS walk must stay below 3.8 m/s walk clip cap (got ${adsWalk.speedMps})`);
  assert.equal(adsWalk.isSprinting, false, 'ADS must cancel sprint');
  assert.equal(adsWalk.gait, 'walk');

  const combatJog = stepToSteady({});
  assert.ok(
    combatJog.speedMps >= 5.0 && combatJog.speedMps < 6.35,
    `Combat jog should sit in run/strafe band 3.8–6.35 m/s (got ${combatJog.speedMps})`,
  );

  const strafe = stepToSteady({ rawInputForward: 0, rawInputRight: 1 });
  assert.ok(strafe.speedMps < combatJog.speedMps, 'Strafe should be slightly slower than forward jog');

  const backpedal = stepToSteady({ rawInputForward: -1, rawInputRight: 0, isShiftHeld: true });
  assert.equal(backpedal.isSprinting, false, 'Cannot sprint while backpedaling');
  assert.ok(backpedal.speedMps < strafe.speedMps, 'Backpedal should be slower than strafe');

  const sprint = stepToSteady({ isShiftHeld: true });
  assert.equal(sprint.isSprinting, true);
  assert.ok(sprint.speedMps >= 7.5, `Tactical sprint should exceed 6.4 m/s sprint clip threshold (got ${sprint.speedMps})`);

  const sprintBlockedWhileFiring = stepToSteady({ isShiftHeld: true, isFiring: true });
  assert.equal(sprintBlockedWhileFiring.isSprinting, false, 'Firing should cancel sprint for aim control');
});

test('Warzone TPS locomotion accelerates smoothly, brakes crisply, and preserves momentum while airborne', () => {
  const startStep = stepWarzoneTpsLocomotion({
    rawInputForward: 1,
    rawInputRight: 0,
    cameraYawRad: 0,
    currentVx: 0,
    currentVz: 0,
    dt: 0.016,
    isShiftHeld: false,
    isAdsActive: false,
    isFiring: false,
    isArmed: true,
    isCarryingCrate: false,
    isGrounded: true,
  });
  assert.ok(
    startStep.speedMps > 0.3 && startStep.speedMps < 1.2,
    'single 16ms frame should accelerate smoothly rather than snapping instantly to max speed',
  );

  // Airborne with no input should keep most momentum instead of freezing in midair
  const airborneGlide = stepWarzoneTpsLocomotion({
    rawInputForward: 0,
    rawInputRight: 0,
    cameraYawRad: 0,
    currentVx: 0,
    currentVz: -7.5,
    dt: 0.05,
    isShiftHeld: false,
    isAdsActive: false,
    isFiring: false,
    isArmed: true,
    isCarryingCrate: false,
    isGrounded: false,
  });
  assert.ok(airborneGlide.speedMps > 6.8, 'airborne momentum should glide smoothly on jump pads');

  // Grounded stop should brake much faster than air drag
  const groundBrake = stepWarzoneTpsLocomotion({
    rawInputForward: 0,
    rawInputRight: 0,
    cameraYawRad: 0,
    currentVx: 0,
    currentVz: -7.5,
    dt: 0.05,
    isShiftHeld: false,
    isAdsActive: false,
    isFiring: false,
    isArmed: true,
    isCarryingCrate: false,
    isGrounded: true,
  });
  assert.ok(groundBrake.speedMps < airborneGlide.speedMps - 1.2);
});

test('Warzone TPS soft aim assist locks onto enemies inside tight crosshair cone and ignores off-angle targets', () => {
  const hit = resolveWarzoneCrosshairAimAssist({
    cameraPos: { x: 0, y: 2, z: 0 },
    aimDir: { x: 0, y: 0, z: -1 },
    isAdsActive: true,
    candidates: [
      { id: 'far-side', x: 8, y: 2, z: -20, radius: 0.55 },
      { id: 'near-center', x: 0.45, y: 1.9, z: -22, radius: 0.55 },
    ],
  });
  assert.ok(hit !== null);
  assert.equal(hit.targetId, 'near-center');

  const miss = resolveWarzoneCrosshairAimAssist({
    cameraPos: { x: 0, y: 2, z: 0 },
    aimDir: { x: 0, y: 0, z: -1 },
    isAdsActive: true,
    candidates: [{ id: 'way-off', x: 6, y: 2, z: -15, radius: 0.55 }],
  });
  assert.equal(miss, null);
});

test('WARZONE_LOCOMOTION_CONFIG visual turn rate is fast enough for crisp TPS flick aiming', () => {
  assert.ok(WARZONE_LOCOMOTION_CONFIG.visualTurnRateRadPerSec >= 22);
});
