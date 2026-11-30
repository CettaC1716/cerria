export interface WarzoneLocomotionConfig {
  /** Default Warzone tactical combat jog speed (fits GLB run/strafe band 3.8–6.35 m/s). */
  combatJogSpeedMps: number;
  /** Shift tactical sprint speed when moving forward without ADS/firing (>= 6.4 m/s triggers sprint clips). */
  sprintSpeedMps: number;
  /** Steady tactical ADS walk speed (< 3.8 m/s triggers crisp walk_rifle/walk_left/walk_backward clips). */
  adsWalkSpeedMps: number;
  /** Lateral strafe speed multiplier relative to forward speed. */
  strafeSpeedFactor: number;
  /** Backward movement speed multiplier relative to forward speed. */
  backpedalSpeedFactor: number;
  /** Subtle stabilization speed factor when hip-firing. */
  hipFireSpeedFactor: number;
  /** Speed multiplier while carrying a supply crate. */
  carryCrateSpeedFactor: number;
  /** Ground acceleration rate (m/s^2). */
  groundAccelMps2: number;
  /** Ground braking/stop deceleration rate (m/s^2). */
  groundDecelMps2: number;
  /** Extra-responsive acceleration when counter-strafing / reversing direction (m/s^2). */
  counterStrafeAccelMps2: number;
  /** Mid-air steering acceleration while airborne on jumps or jump pads (m/s^2). */
  airControlAccelMps2: number;
  /** Fast visual yaw tracking rate in Warzone TPS (rad/s) so weapon barrel never lags behind crosshair. */
  visualTurnRateRadPerSec: number;
}

export const WARZONE_LOCOMOTION_CONFIG: WarzoneLocomotionConfig = {
  combatJogSpeedMps: 5.45,
  sprintSpeedMps: 8.15,
  adsWalkSpeedMps: 3.15,
  strafeSpeedFactor: 0.85,
  backpedalSpeedFactor: 0.72,
  hipFireSpeedFactor: 0.86,
  carryCrateSpeedFactor: 0.84,
  groundAccelMps2: 34.0,
  groundDecelMps2: 40.0,
  counterStrafeAccelMps2: 48.0,
  airControlAccelMps2: 12.5,
  visualTurnRateRadPerSec: 26.0,
};

export interface WarzoneTpsLocomotionInput {
  /** Raw forward/back input in [-1, 1]: +1 = W (forward toward crosshair), -1 = S (backpedal). Never team-mirrored. */
  rawInputForward: number;
  /** Raw strafe input in [-1, 1]: +1 = D (strafe right), -1 = A (strafe left). Never team-mirrored. */
  rawInputRight: number;
  /** Active TPS camera yaw (`outdoorWorldCamYaw`). */
  cameraYawRad: number;
  currentVx: number;
  currentVz: number;
  dt: number;
  isShiftHeld: boolean;
  isAdsActive: boolean;
  isFiring: boolean;
  isArmed: boolean;
  isCarryingCrate: boolean;
  isGrounded: boolean;
  classSpeedMultiplier?: number;
  config?: WarzoneLocomotionConfig;
}

export interface WarzoneTpsLocomotionResult {
  vx: number;
  vz: number;
  speedMps: number;
  isSprinting: boolean;
  gait: 'walk' | 'run';
  /** When true, character stays oriented toward crosshair aim so legs play true 8-way strafe/backpedal clips. */
  shouldFaceCrosshair: boolean;
  inputForward: number;
  inputRight: number;
}

export interface WarzoneAimAssistCandidate {
  id: string;
  x: number;
  y: number;
  z: number;
  radius?: number;
}

export interface WarzoneAimAssistInput {
  cameraPos: { x: number; y: number; z: number };
  aimDir: { x: number; y: number; z: number };
  candidates: readonly WarzoneAimAssistCandidate[];
  isAdsActive: boolean;
  minDistanceM?: number;
  maxDistanceM?: number;
}

export interface WarzoneAimAssistResult {
  targetId: string;
  x: number;
  y: number;
  z: number;
  distanceM: number;
  angleRad: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Dedicated Third-Person Shooter (TPS) locomotion solver for Warzone Arena.
 *
 * Key properties:
 * - Always camera-relative regardless of team (Blue or Red — never team-mirrored).
 * - Calibrated speed bands aligned 1:1 with the GLB 8-way combat animation thresholds:
 *   - ADS walk (~3.15 m/s) -> `< 3.8 m/s` steady walk/strafe clips
 *   - Combat jog (~5.45 m/s) -> `3.8–6.35 m/s` crisp run/strafe/backpedal clips
 *   - Forward tactical sprint (~8.15 m/s) -> `>= 6.4 m/s` sprint clips (auto-cancels on ADS/firing)
 * - Smooth acceleration, crisp counter-strafing, zero-skate braking, and Jump Pad air control.
 */
export function stepWarzoneTpsLocomotion(
  input: WarzoneTpsLocomotionInput,
): WarzoneTpsLocomotionResult {
  const cfg = input.config ?? WARZONE_LOCOMOTION_CONFIG;
  const safeDt = clamp(input.dt, 0, 0.08);

  let inFwd = clamp(input.rawInputForward, -1, 1);
  let inRight = clamp(input.rawInputRight, -1, 1);
  const rawMag = Math.hypot(inFwd, inRight);
  if (rawMag > 1) {
    inFwd /= rawMag;
    inRight /= rawMag;
  } else if (rawMag < 0.04) {
    inFwd = 0;
    inRight = 0;
  }
  const hasInput = rawMag >= 0.04;

  // Camera XZ basis (matches CerriaArena outdoorWorldCamYaw 1:1)
  const cosYaw = Math.cos(input.cameraYawRad);
  const sinYaw = Math.sin(input.cameraYawRad);
  const fwdX = -sinYaw;
  const fwdZ = -cosYaw;
  const rightX = cosYaw;
  const rightZ = -sinYaw;

  // Tactical sprint only allowed moving forward without ADS, firing, or crate carry
  const isSprinting = Boolean(
    hasInput &&
      input.isShiftHeld &&
      !input.isAdsActive &&
      !input.isFiring &&
      !input.isCarryingCrate &&
      inFwd > 0.35,
  );

  // Directional speed weighting (forward = 1.0, pure side strafe = 0.85, pure backpedal = 0.72)
  let directionalFactor = 1.0;
  if (hasInput) {
    const absFwd = Math.abs(inFwd);
    const absRight = Math.abs(inRight);
    const total = absFwd + absRight || 1;
    const strafeWeight = absRight / total;
    const longFactor = inFwd >= 0 ? 1.0 : cfg.backpedalSpeedFactor;
    directionalFactor = lerp(longFactor, cfg.strafeSpeedFactor, strafeWeight);
  }

  const classMult = clamp(input.classSpeedMultiplier ?? 1.0, 0.85, 1.2);
  const baseSpeed = isSprinting
    ? cfg.sprintSpeedMps
    : input.isAdsActive
      ? cfg.adsWalkSpeedMps
      : cfg.combatJogSpeedMps;
  const fireMult = input.isFiring && !input.isAdsActive ? cfg.hipFireSpeedFactor : 1.0;
  const carryMult = input.isCarryingCrate ? cfg.carryCrateSpeedFactor : 1.0;
  const maxSpeed = baseSpeed * directionalFactor * fireMult * carryMult * classMult;

  const targetVx = hasInput ? (inFwd * fwdX + inRight * rightX) * maxSpeed : 0;
  const targetVz = hasInput ? (inFwd * fwdZ + inRight * rightZ) * maxSpeed : 0;

  const dvx = targetVx - input.currentVx;
  const dvz = targetVz - input.currentVz;
  const deltaLen = Math.hypot(dvx, dvz);

  let nextVx = input.currentVx;
  let nextVz = input.currentVz;

  if (deltaLen > 1e-4 && safeDt > 0) {
    let accelRate: number;
    if (!input.isGrounded) {
      // Preserve jump-pad momentum in midair while allowing gentle directional nudging
      accelRate = hasInput ? cfg.airControlAccelMps2 : cfg.airControlAccelMps2 * 0.25;
    } else if (!hasInput) {
      accelRate = cfg.groundDecelMps2;
    } else {
      const curSpeed = Math.hypot(input.currentVx, input.currentVz);
      const isCounterStrafe =
        curSpeed > 1.2 && input.currentVx * targetVx + input.currentVz * targetVz < 0;
      accelRate = isCounterStrafe ? cfg.counterStrafeAccelMps2 : cfg.groundAccelMps2;
    }

    const maxStep = accelRate * safeDt;
    if (deltaLen <= maxStep) {
      nextVx = targetVx;
      nextVz = targetVz;
    } else {
      const ratio = maxStep / deltaLen;
      nextVx += dvx * ratio;
      nextVz += dvz * ratio;
    }
  } else if (!hasInput && input.isGrounded) {
    nextVx = 0;
    nextVz = 0;
  }

  const speedMps = Math.hypot(nextVx, nextVz);
  const gait: 'walk' | 'run' = input.isAdsActive || speedMps < 3.75 ? 'walk' : 'run';

  // Keep character facing downrange toward crosshair in combat (so A/S/D play 8-way strafe/backpedal),
  // only turning freely with movement when carrying a crate or sprinting unarmed without aiming.
  const shouldFaceCrosshair =
    !input.isCarryingCrate &&
    (input.isArmed || input.isAdsActive || input.isFiring || !isSprinting);

  return {
    vx: nextVx,
    vz: nextVz,
    speedMps,
    isSprinting,
    gait,
    shouldFaceCrosshair,
    inputForward: inFwd,
    inputRight: inRight,
  };
}

/**
 * Resolves subtle TPS soft aim magnetism for enemies directly inside a tight cone around
 * the center crosshair ray. Helps compensate for third-person shoulder parallax on moving
 * or elevated targets without pulling the camera away from manual player input.
 */
export function resolveWarzoneCrosshairAimAssist(
  input: WarzoneAimAssistInput,
): WarzoneAimAssistResult | null {
  const minDist = input.minDistanceM ?? 2.5;
  const maxDist = input.maxDistanceM ?? 72.0;
  const maxConeRad = input.isAdsActive ? 0.044 : 0.062; // ~2.5 deg ADS, ~3.55 deg hip

  const dirLen = Math.hypot(input.aimDir.x, input.aimDir.y, input.aimDir.z) || 1;
  const dx = input.aimDir.x / dirLen;
  const dy = input.aimDir.y / dirLen;
  const dz = input.aimDir.z / dirLen;

  let best: WarzoneAimAssistResult | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < input.candidates.length; i++) {
    const c = input.candidates[i];
    const rx = c.x - input.cameraPos.x;
    const ry = c.y - input.cameraPos.y;
    const rz = c.z - input.cameraPos.z;
    const along = rx * dx + ry * dy + rz * dz;
    if (along < minDist || along > maxDist) continue;

    const dist = Math.hypot(rx, ry, rz);
    if (dist < minDist) continue;

    // Perpendicular distance from center ray to target center
    const px = rx - dx * along;
    const py = ry - dy * along;
    const pz = rz - dz * along;
    const perpDist = Math.hypot(px, py, pz);
    const radiusPad = c.radius ?? 0.52;
    const effectivePerp = Math.max(0, perpDist - radiusPad * 0.65);
    const angleRad = Math.atan2(effectivePerp, along);

    if (angleRad > maxConeRad) continue;

    // Prefer tightest alignment to center crosshair, gently favoring nearer threats on ties
    const score = angleRad + along * 0.00025;
    if (score < bestScore) {
      bestScore = score;
      best = {
        targetId: c.id,
        x: c.x,
        y: c.y,
        z: c.z,
        distanceM: dist,
        angleRad,
      };
    }
  }

  return best;
}
