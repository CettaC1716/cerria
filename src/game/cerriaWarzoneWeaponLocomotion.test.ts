import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import {
  ALL_WARZONE_WEAPON_LOCOMOTION_CLIPS,
  WARZONE_PISTOL_CLIPS,
  WARZONE_RIFLE_CLIPS,
  quantizeWarzoneEightWayDirection,
  resolveWarzoneWeaponLocomotionClip,
} from './cerriaWarzoneWeaponLocomotion';
import {
  WARZONE_TACTICAL_WEAPON_GLB_URLS,
  registerMixamoLocomotionSuiteGltf,
  registerWarzoneWeaponLocomotionGltf,
  updateCharacterWeaponStance,
  upgradeBuddyRigWithCharCerriaGlb,
  type BuddyCharacterRig,
} from './cerriaShadersAndAssets';

async function parseGlbSync(filePath: string): Promise<GLTF> {
  await MeshoptDecoder.ready;
  const buf = fs.readFileSync(filePath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return new Promise<GLTF>((resolve, reject) => {
    loader.parse(ab, '', resolve, reject);
  });
}

function makeAllClipsHas(): (name: string) => boolean {
  const all = new Set<string>(ALL_WARZONE_WEAPON_LOCOMOTION_CLIPS);
  return (name) => all.has(name);
}

test('warzone-weapon-locomotion-anim.glb exists, is animation-only, and contains all 52 Pistol + Rifle clips', () => {
  const filePath = 'public/assets/warzone-weapon-locomotion-anim.glb';
  assert.ok(fs.existsSync(filePath), 'warzone-weapon-locomotion-anim.glb must exist');
  const buf = fs.readFileSync(filePath);
  const jsonLen = buf.readUInt32LE(12);
  const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
    meshes?: unknown[];
    textures?: unknown[];
    nodes: Array<{ name?: string; translation?: number[] }>;
    animations: Array<{ name: string; channels: unknown[] }>;
  };

  assert.equal((gltfJson.meshes ?? []).length, 0, 'animation-only GLB must contain 0 meshes');
  assert.equal((gltfJson.textures ?? []).length, 0, 'animation-only GLB must contain 0 textures');
  assert.equal(gltfJson.animations.length, 52, 'must bundle all 52 Warzone Pistol + Rifle clips');

  const hipsNode = gltfJson.nodes.find((n) => n.name === 'mixamorig:Hips');
  assert.ok(hipsNode && Array.isArray(hipsNode.translation), 'mixamorig:Hips bind node exists');
  assert.ok(
    Math.abs((hipsNode.translation?.[1] ?? 0) - 0.526) < 0.01,
    `mixamorig:Hips bind Y matches Mixamo locomotion suite (got ${hipsNode.translation?.[1]})`,
  );

  const byName = new Map(gltfJson.animations.map((a) => [a.name, a]));
  for (const requiredClip of ALL_WARZONE_WEAPON_LOCOMOTION_CLIPS) {
    const anim = byName.get(requiredClip);
    assert.ok(anim, `missing required Warzone clip '${requiredClip}'`);
    assert.ok(anim.channels.length >= 10, `clip '${requiredClip}' must have animated bone channels`);
  }
});

test('quantizeWarzoneEightWayDirection maps all 8 compass sectors accurately', () => {
  assert.equal(quantizeWarzoneEightWayDirection(1, 0), 'forward');
  assert.equal(quantizeWarzoneEightWayDirection(0.7, -0.7), 'forward_left');
  assert.equal(quantizeWarzoneEightWayDirection(0.7, 0.7), 'forward_right');
  assert.equal(quantizeWarzoneEightWayDirection(0, -1), 'left');
  assert.equal(quantizeWarzoneEightWayDirection(0, 1), 'right');
  assert.equal(quantizeWarzoneEightWayDirection(-1, 0), 'backward');
  assert.equal(quantizeWarzoneEightWayDirection(-0.7, -0.7), 'backward_left');
  assert.equal(quantizeWarzoneEightWayDirection(-0.7, 0.7), 'backward_right');
});

test('resolveWarzoneWeaponLocomotionClip strictly returns null outside Warzone mode', () => {
  const hasClip = makeAllClipsHas();
  for (const weaponId of ['pistol', 'rifle', 'laser', 'gatling', 'bazooka'] as const) {
    const idleResult = resolveWarzoneWeaponLocomotionClip({
      isWarzoneMode: false,
      weaponId,
      hasClip,
      isAlive: true,
      deathVariant: 'front',
      carryingCrate: false,
      isMoving: false,
      moveSpeed: 0,
      forwardDir: 1,
      strafeDir: 0,
      deltaYaw: 0,
      jumpOffset: 0,
      isAscending: false,
      landRecoveryTimer: 0,
      turnInPlaceTimer: 0,
      firingAnimTimer: 0,
      combatAimTimer: 0,
    });
    assert.equal(idleResult, null, `${weaponId} idle must NOT trigger outside Warzone`);

    const moveResult = resolveWarzoneWeaponLocomotionClip({
      isWarzoneMode: false,
      weaponId,
      hasClip,
      isAlive: true,
      deathVariant: 'front',
      carryingCrate: false,
      isMoving: true,
      moveSpeed: 5.5,
      forwardDir: 1,
      strafeDir: 0,
      deltaYaw: 0,
      jumpOffset: 0,
      isAscending: false,
      landRecoveryTimer: 0,
      turnInPlaceTimer: 0,
      firingAnimTimer: 0,
      combatAimTimer: 0,
    });
    assert.equal(moveResult, null, `${weaponId} movement must NOT trigger outside Warzone`);
  }
});

test('resolveWarzoneWeaponLocomotionClip picks Pistol Handgun pack clips in Warzone when holding pistol', () => {
  const hasClip = makeAllClipsHas();
  const base = {
    isWarzoneMode: true,
    weaponId: 'pistol' as const,
    hasClip,
    isAlive: true,
    deathVariant: 'front' as const,
    carryingCrate: false,
    deltaYaw: 0,
    jumpOffset: 0,
    isAscending: false,
    landRecoveryTimer: 0,
    turnInPlaceTimer: 0,
    firingAnimTimer: 0,
    combatAimTimer: 0,
  };

  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0 })?.clipName,
    WARZONE_PISTOL_CLIPS.idle,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 3.2, forceLocomotionGait: 'walk', forwardDir: 1, strafeDir: 0 })?.clipName,
    WARZONE_PISTOL_CLIPS.walk,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 7.2, forceLocomotionGait: 'run', forwardDir: 1, strafeDir: 0 })?.clipName,
    WARZONE_PISTOL_CLIPS.run,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 3.2, forceLocomotionGait: 'walk', forwardDir: 0, strafeDir: -1 })?.clipName,
    WARZONE_PISTOL_CLIPS.strafeLeft,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 3.2, forceLocomotionGait: 'walk', forwardDir: 0, strafeDir: 1 })?.clipName,
    WARZONE_PISTOL_CLIPS.strafeRight,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 7.2, forceLocomotionGait: 'run', forwardDir: 0.7, strafeDir: -0.7 })?.clipName,
    WARZONE_PISTOL_CLIPS.runArcLeft,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 7.2, forceLocomotionGait: 'run', forwardDir: 0.7, strafeDir: 0.7 })?.clipName,
    WARZONE_PISTOL_CLIPS.runArcRight,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 3.2, forceLocomotionGait: 'walk', forwardDir: -1, strafeDir: 0 })?.clipName,
    WARZONE_PISTOL_CLIPS.walkBackward,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, jumpOffset: 0.5, isAirborneMovingTakeoff: false })?.clipName,
    WARZONE_PISTOL_CLIPS.jumpIdle,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 6.5, forwardDir: 1, strafeDir: 0, jumpOffset: 0.5, isAirborneMovingTakeoff: true })?.clipName,
    WARZONE_PISTOL_CLIPS.jumpRun,
  );
});

test('resolveWarzoneWeaponLocomotionClip picks Rifle 8-Way pack clips in Warzone when holding rifle', () => {
  const hasClip = makeAllClipsHas();
  const base = {
    isWarzoneMode: true,
    weaponId: 'rifle' as const,
    hasClip,
    isAlive: true,
    deathVariant: 'front' as const,
    carryingCrate: false,
    deltaYaw: 0,
    jumpOffset: 0,
    isAscending: false,
    landRecoveryTimer: 0,
    turnInPlaceTimer: 0,
    firingAnimTimer: 0,
    combatAimTimer: 0,
  };

  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0 })?.clipName,
    WARZONE_RIFLE_CLIPS.idle,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, combatAimTimer: 1.5 })?.clipName,
    WARZONE_RIFLE_CLIPS.idleAiming,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 3.2, forceLocomotionGait: 'walk', forwardDir: 1, strafeDir: 0 })?.clipName,
    WARZONE_RIFLE_CLIPS.walkForward,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 5.2, forceLocomotionGait: 'run', forwardDir: 0.7, strafeDir: -0.7 })?.clipName,
    WARZONE_RIFLE_CLIPS.runForwardLeft,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: true, moveSpeed: 7.4, forceLocomotionGait: 'run', forwardDir: -0.7, strafeDir: 0.7 })?.clipName,
    WARZONE_RIFLE_CLIPS.sprintBackwardRight,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, turnInPlaceTimer: 0.25, deltaYaw: 0.5 })?.clipName,
    WARZONE_RIFLE_CLIPS.turnLeft,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, jumpOffset: 0.3, isAscending: true })?.clipName,
    WARZONE_RIFLE_CLIPS.jumpUp,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, jumpOffset: 0.9, isAscending: false })?.clipName,
    WARZONE_RIFLE_CLIPS.jumpLoop,
  );
  assert.equal(
    resolveWarzoneWeaponLocomotionClip({ ...base, isMoving: false, moveSpeed: 0, forwardDir: 1, strafeDir: 0, jumpOffset: 0.2, isAscending: false })?.clipName,
    WARZONE_RIFLE_CLIPS.jumpDown,
  );
});

test('Real GLB integration: Warzone weapon locomotion activates ONLY when rig.isWarzoneMode is true', async () => {
  const [mixamoGltf, warzoneGltf] = await Promise.all([
    parseGlbSync('public/assets/mixamo-locomotion-anim.glb'),
    parseGlbSync('public/assets/warzone-weapon-locomotion-anim.glb'),
  ]);
  registerMixamoLocomotionSuiteGltf(mixamoGltf);
  registerWarzoneWeaponLocomotionGltf(warzoneGltf);

  try {
    const bodyGroup = new THREE.Group();
    const headMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.01, 0.01, 0.01),
      new THREE.MeshBasicMaterial(),
    );
    const weaponRigGroup = new THREE.Group();
    const pistolGroup = new THREE.Group();
    const rifleGroup = new THREE.Group();
    const bazookaGroup = new THREE.Group();
    const bazookaFrontFlash = new THREE.Group();
    const bazookaBackblastGroup = new THREE.Group();
    weaponRigGroup.add(pistolGroup, rifleGroup, bazookaGroup, bazookaFrontFlash, bazookaBackblastGroup);
    bodyGroup.add(headMesh, weaponRigGroup);

    const rig: BuddyCharacterRig = {
      headMesh,
      leftArmPivot: new THREE.Group(),
      rightArmPivot: new THREE.Group(),
      leftLegPivot: new THREE.Group(),
      rightLegPivot: new THREE.Group(),
      weaponMesh: headMesh,
      weaponRigGroup,
      pistolGroup,
      rifleGroup,
      bazookaGroup,
      bazookaFrontFlash,
      bazookaBackblastGroup,
      bodyGroupRef: bodyGroup,
      teamRef: 'blue',
    };
    upgradeBuddyRigWithCharCerriaGlb(rig, mixamoGltf);

    // 1. Outside Warzone (City / Safezone): even if weaponId is 'pistol' or 'rifle', MUST stay on unarmed/city locomotion
    rig.isWarzoneMode = false;
    rig.forceLocomotionGait = 'walk';
    updateCharacterWeaponStance(rig, 'pistol', 0.2, true, false, 0, 0, 0, 'right', 0, 0, 0.76, 0, true, 'front', 1, 0, 3.2);
    assert.equal(rig.customGlbController?.activeClipName, 'walk.001');

    updateCharacterWeaponStance(rig, 'rifle', 0, false, false, 0, 0, 0, 'right', 0, 0, 0.76, 0, true, 'front', 1, 0, 0);
    assert.equal(rig.customGlbController?.activeClipName, 'idle.001');

    // 2. Inside Warzone: holding Pistol switches directly to uploaded Pistol Handgun Locomotion Pack
    rig.isWarzoneMode = true;
    rig.forceLocomotionGait = 'run';
    updateCharacterWeaponStance(rig, 'pistol', 0.5, true, false, 0, 0, 0, 'right', 0, 0, 0.76, -1, true, 'front', 0, 0, 7.2);
    assert.equal(rig.customGlbController?.activeClipName, WARZONE_PISTOL_CLIPS.strafeLeft);

    updateCharacterWeaponStance(rig, 'pistol', 0, false, false, 0, 0, 0, 'right', 0, 0, 0.76, 0, true, 'front', 1, 0, 0);
    assert.equal(rig.customGlbController?.activeClipName, WARZONE_PISTOL_CLIPS.idle);

    // 3. Inside Warzone: holding Rifle switches directly to uploaded Rifle 8-Way Locomotion Pack
    updateCharacterWeaponStance(rig, 'rifle', 0.8, true, false, 0, 0, 0, 'right', 0, 0, 0.76, 0.7, true, 'front', 0.7, 0, 7.4);
    assert.equal(rig.customGlbController?.activeClipName, WARZONE_RIFLE_CLIPS.sprintForwardRight);

    rig.forceLocomotionGait = 'walk';
    updateCharacterWeaponStance(rig, 'rifle', 0.9, true, false, 0, 0, 0, 'right', 0, 0, 0.76, 0, true, 'front', -1, 0, 3.2);
    assert.equal(rig.customGlbController?.activeClipName, WARZONE_RIFLE_CLIPS.walkBackward);

    // 4. Leaving Warzone back to City: immediately returns to peaceful City locomotion
    rig.isWarzoneMode = false;
    updateCharacterWeaponStance(rig, 'rifle', 1.0, true, false, 0, 0, 0, 'right', 0, 0, 0.76, 0, true, 'front', 1, 0, 3.2);
    assert.equal(rig.customGlbController?.activeClipName, 'walk.001');
  } finally {
    registerWarzoneWeaponLocomotionGltf(null);
  }
});

test('All 4 Warzone 1:1 tactical weapon GLBs exist, stay <= 3 drawcalls each, and include anchors', () => {
  for (const [kind, url] of Object.entries(WARZONE_TACTICAL_WEAPON_GLB_URLS)) {
    const filePath = `public${url}`;
    assert.ok(fs.existsSync(filePath), `${filePath} must exist`);
    const buf = fs.readFileSync(filePath);
    assert.ok(buf.length > 50_000 && buf.length < 350_000, `${kind} GLB must stay compact (~200-250 KB)`);
    const jsonLen = buf.readUInt32LE(12);
    const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
      meshes: Array<{ primitives: unknown[] }>;
      nodes: Array<{ name?: string }>;
    };
    const drawcalls = gltfJson.meshes.reduce((sum, m) => sum + m.primitives.length, 0);
    assert.ok(drawcalls <= 3, `${kind} GLB drawcalls must stay <= 3 (got ${drawcalls})`);
    const nodeNames = new Set(gltfJson.nodes.map((n) => n.name));
    assert.ok(nodeNames.has('MuzzleAnchor'), `${kind} GLB must include MuzzleAnchor node`);
    if (kind === 'gatling') {
      assert.ok(nodeNames.has('RotaryBarrels'), 'TITAN-6 Gatling GLB must include RotaryBarrels node');
    }
  }
});
