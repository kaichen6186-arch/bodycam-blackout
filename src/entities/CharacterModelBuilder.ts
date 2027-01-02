import * as THREE from 'three';
import { HitZone, TeamId, ZombieArchetype } from '../types/game';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { AssetManager } from '../assets/AssetManager';
import { unifyObjectMaterials } from '../graphics/MaterialUnify';
import { layerClips, makeClipInPlace, retargetClipWorld } from './RigRetarget';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface CharacterAnimState {
  crouching?: boolean;
  shooting?: boolean;
  reloading?: boolean;
  hit?: boolean;
  attacking?: boolean;
  spotted?: boolean;
}

export interface ArticulatedCharacter {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  muzzlePoint: THREE.Object3D;
  rifleMount?: THREE.Object3D;
  baseRiflePos?: THREE.Vector3;
  hitMeshes: THREE.Object3D[];
  mixer?: THREE.AnimationMixer;
  actions?: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
    crouchIdle?: THREE.AnimationAction;
    crouchWalk?: THREE.AnimationAction;
    shoot?: THREE.AnimationAction;
    reload?: THREE.AnimationAction;
    hit?: THREE.AnimationAction;
    death?: THREE.AnimationAction;
    downed?: THREE.AnimationAction;
    attack?: THREE.AnimationAction;
    spotted?: THREE.AnimationAction;
  };
  currentAction?: THREE.AnimationAction;
  deathPlayed?: boolean;
  deathVariant?: number;
  deathDropY?: number;
  recoilKick?: number;
  isRigged?: boolean;
  lastTime?: number;
}

// Cache retargeted Mixamo clips once so spawning bots never stalls recomputing tracks!
const retargetedClipCache = new Map<string, THREE.AnimationClip>();

function tagHit(mesh: THREE.Object3D, entityId: string, hitZone: HitZone): void {
  mesh.userData = { entityId, hitZone, surfaceMaterial: hitZone === 'armor' ? 'metal' : 'flesh' };
}

function createInvisibleHitboxes(
  bodyPivot: THREE.Group,
  entityId: string,
  scale = 1.0,
  torsoZone: HitZone = 'torso'
): THREE.Object3D[] {
  const mat = new THREE.MeshBasicMaterial({ visible: false });
  const hits: THREE.Object3D[] = [];

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46 * scale, 0.72 * scale, 0.34 * scale), mat);
  torso.position.set(0, 1.08 * scale, 0);
  tagHit(torso, entityId, torsoZone);
  bodyPivot.add(torso);
  hits.push(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.28 * scale, 0.3 * scale, 0.28 * scale), mat);
  head.position.set(0, 1.58 * scale, 0);
  tagHit(head, entityId, 'head');
  bodyPivot.add(head);
  hits.push(head);

  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.4 * scale, 0.72 * scale, 0.3 * scale), mat);
  legs.position.set(0, 0.36 * scale, 0);
  tagHit(legs, entityId, 'limb');
  bodyPivot.add(legs);
  hits.push(legs);

  return hits;
}

function normalizeAndGroundModel(model: THREE.Group, targetHeight: number, yawFix = 0): void {
  model.rotation.set(0, yawFix, 0);
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y > 0.001 && Number.isFinite(size.y)) {
    const s = targetHeight / size.y;
    model.scale.multiplyScalar(s);
    model.updateMatrixWorld(true);
  }
  const scaledBox = new THREE.Box3().setFromObject(model);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= scaledBox.min.y;
}

/**
 * Retargets Mixamo animation clips from `soldier_mil` onto `soldier_tac` or `zombie_hazmat`
 * using world-space rest-pose deltas (handles sanitized `mixamorigHips_01` node names cleanly).
 */
function retargetMixamoClip(
  srcClip: THREE.AnimationClip,
  tgtScene: THREE.Object3D,
  milScene: THREE.Object3D | null,
  rigKey = 'tac',
  opts?: { hipsPosition?: boolean; inPlace?: boolean }
): THREE.AnimationClip {
  const cacheKey = `${rigKey}:${srcClip.name}:${opts?.hipsPosition ? 'hp' : ''}:${opts?.inPlace ? 'ip' : ''}`;
  const cached = retargetedClipCache.get(cacheKey);
  if (cached) return cached;
  if (!milScene) return srcClip;

  const srcClone = SkeletonUtils.clone(milScene);
  const tgtClone = SkeletonUtils.clone(tgtScene);
  const clip = retargetClipWorld(srcClone, srcClip, tgtClone, {
    fps: 30,
    hipsPosition: opts?.hipsPosition ?? false,
    inPlace: opts?.inPlace ?? false,
    name: `${rigKey}_${srcClip.name}`,
  });
  retargetedClipCache.set(cacheKey, clip);
  return clip;
}

export function buildOperatorModel(
  entityId: string,
  team: TeamId,
  _textures: TextureLibrary
): ArticulatedCharacter {
  const isFriendly = team === 'alpha';
  const assets = AssetManager.get();
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const headPivot = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0.18, 1.32, 0.90);
  bodyPivot.add(muzzlePoint);

  const tacAsset = assets.cloneCharacter('soldier_tac');
  const milSrc = assets.characters.get('soldier_mil') ?? null;
  const soldierAsset = tacAsset ?? assets.cloneCharacter('soldier_mil') ?? assets.cloneCharacter('soldier');
  const isTac = Boolean(tacAsset);
  const isModernMil = isTac || Boolean(milSrc);

  if (soldierAsset) {
    const model = soldierAsset.scene;
    normalizeAndGroundModel(model, 1.82, isModernMil ? 0 : Math.PI);

    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      // Hide detached floating HeadphonesT mesh baked 20-25cm above cap in soldier_tac.glb!
      if (isTac && (m.name === 'Object_111' || mats.some((mt) => /headphone/i.test((mt as THREE.Material)?.name ?? '')))) {
        m.visible = false;
        return;
      }
      const cloned = mats.map((orig) => {
        const cm = (orig as THREE.MeshStandardMaterial).clone();
        if (isTac) {
          const teamTint = new THREE.Color(isFriendly ? 0xb6c0aa : 0x727984);
          cm.color = cm.color ? cm.color.clone().multiply(teamTint) : teamTint;
          cm.roughness = Math.max(0.78, cm.roughness ?? 0.85);
          cm.metalness = Math.min(0.18, cm.metalness ?? 0.05);
          cm.envMapIntensity = isFriendly ? 0.36 : 0.34;
        } else {
          cm.color = cm.color
            ? cm.color.clone().multiply(new THREE.Color(isFriendly ? 0x76826b : 0x42464e))
            : new THREE.Color(isFriendly ? 0x4e5942 : 0x262a30);
          cm.roughnessMap = null;
          cm.metalnessMap = null;
          cm.roughness = 0.94;
          cm.metalness = 0.02;
          cm.envMapIntensity = 0.14;
        }
        return cm;
      });
      m.material = Array.isArray(m.material) ? cloned : cloned[0];
    });
    unifyObjectMaterials(model, 'character');
    bodyPivot.add(model);

    // Subtle matte IR IFF patch on rear cap
    const iffColor = isFriendly ? 0x3a6e7a : 0x78322c;
    const iffMat = new THREE.MeshStandardMaterial({
      color: iffColor,
      emissive: new THREE.Color(iffColor),
      emissiveIntensity: 0.14,
      roughness: 0.9,
    });
    const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.016, 0.018), iffMat);
    beacon.position.set(0, 1.74, -0.09);
    bodyPivot.add(beacon);

    // Equip operator with high-poly PBR rifle inside a movable rifleMount (for crouch/reload/recoil!)
    const rifleMount = new THREE.Group();
    const baseRiflePos = new THREE.Vector3(0.11, 1.29, 0.25);
    rifleMount.position.copy(baseRiflePos);
    bodyPivot.add(rifleMount);

    const rifleClone =
      assets.cloneFpGunOnly(isFriendly ? 'm4a1' : 'ak47') ??
      assets.cloneHqWeapon(isFriendly ? 'm4a1' : 'ak47') ??
      assets.cloneWeapon(isFriendly ? 'mk18' : 'ak105');
    if (rifleClone) {
      rifleClone.traverse((o) => {
        if (/spare|reserve|loose|shell|suppressor/i.test(o.name)) o.visible = false;
        if (o.name === 'Magazine') o.position.y = Math.max(o.position.y, -0.02);
      });
      rifleClone.updateMatrixWorld(true);
      const rb = new THREE.Box3().setFromObject(rifleClone);
      const rsz = new THREE.Vector3();
      rb.getSize(rsz);
      const rLen = Math.max(0.25, rsz.z, rsz.x);
      const rScale = 0.78 / rLen;
      rifleClone.scale.setScalar(rScale);
      rifleClone.rotation.set(0, Math.PI, 0);
      rifleClone.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
      rifleMount.add(rifleClone);
      muzzlePoint.position.set(0.11, 1.33, 0.65);
    }

    const mixer = new THREE.AnimationMixer(model);
    const clipPool = isTac ? (milSrc?.animations ?? []) : soldierAsset.animations;
    const findClip = (names: string[]) => {
      for (const n of names) {
        const hit = clipPool.find((c) => c.name.toLowerCase() === n.toLowerCase());
        if (hit) return hit;
      }
      for (const n of names) {
        const hit = clipPool.find((c) => c.name.toLowerCase().includes(n.toLowerCase()));
        if (hit) return hit;
      }
      return undefined;
    };
    const prep = (names: string[], once = false, hipsPosition = false): THREE.AnimationAction | undefined => {
      const c = findClip(names);
      if (!c) return undefined;
      const rc = isTac
        ? retargetMixamoClip(c, model, milSrc?.scene ?? null, 'tac', { hipsPosition, inPlace: !hipsPosition })
        : c;
      const act = mixer.clipAction(rc);
      if (once) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      return act;
    };

    const actions = {
      idle: prep(['aim_idle', 'ready_idle', 'idle']),
      walk: prep(['aim_walk', 'ready_walk', 'walk']),
      run: prep(['aim_run', 'ready_run', 'run']),
      crouchIdle: prep(['aim_crouch_idle', 'ready_crouch_idle', 'crouch_idle']),
      crouchWalk: prep(['aim_crouch_walk', 'ready_crouch_walk', 'crouch_walk']),
      shoot: prep(['shoot'], true),
      reload: prep(['reload'], true),
      hit: prep(['hit'], true),
      death: prep(['death'], true, true),
      downed: prep(['downed'], true, true),
    };
    const startAction = actions.idle ?? actions.walk;
    if (startAction) {
      startAction.time = Math.random() * 1.4;
      startAction.play();
    }

    const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, 1.0, 'torso');
    return {
      root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg,
      muzzlePoint, rifleMount, baseRiflePos, hitMeshes, mixer, actions,
      currentAction: startAction, deathPlayed: false, deathVariant: 0, deathDropY: 0,
      recoilKick: 0, isRigged: true, lastTime: 0,
    };
  }

  const fallbackMat = new THREE.MeshStandardMaterial({ color: isFriendly ? 0x5c664f : 0x32363d, roughness: 0.85 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.15, 6, 10), fallbackMat);
  body.position.y = 0.85;
  body.castShadow = true;
  bodyPivot.add(body);
  const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, 1.0, 'torso');
  return { root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg, muzzlePoint, hitMeshes };
}

let bossModelCounter = 0;

/** Pre-warms boss retarget caches during match load so Wave 5/10 boss spawn has 0ms hitch. */
export function prewarmBossModels(): void {
  const assets = AssetManager.get();
  const milSrc = assets.characters.get('soldier_mil');
  if (!milSrc) return;
  const clipSpecs: Array<[string, boolean, boolean]> = [
    ['idle', false, true],
    ['walk', true, true],
    ['run', true, true],
    ['melee', false, true],
    ['hit', false, true],
    ['death', true, false],
  ];
  for (const bossId of ['boss_juggernaut', 'boss_heavy'] as const) {
    const bSrc = assets.characters.get(bossId);
    if (!bSrc) continue;
    for (const [nm, hipsPosition, inPlace] of clipSpecs) {
      const srcClip = milSrc.animations.find((a) => a.name.toLowerCase() === nm);
      if (srcClip) {
        retargetMixamoClip(srcClip, bSrc.scene, milSrc.scene, bossId, { hipsPosition, inPlace });
      }
    }
  }
}

export function buildZombieModel(
  entityId: string,
  archetype: ZombieArchetype,
  _textures: TextureLibrary
): ArticulatedCharacter {
  const assets = AssetManager.get();

  // Use grounded photoreal tactical horror Boss models (Armored Juggernaut / Spec-Ops Heavy Enforcer)
  let charId: 'zombie_hazmat' | 'boss_juggernaut' | 'boss_heavy' = 'zombie_hazmat';
  if (archetype === 'boss') {
    const pick = bossModelCounter++ % 2 === 0 ? 'boss_juggernaut' : 'boss_heavy';
    if (assets.characters.has(pick)) charId = pick;
    else if (assets.characters.has('boss_juggernaut')) charId = 'boss_juggernaut';
    else if (assets.characters.has('boss_heavy')) charId = 'boss_heavy';
  }
  const isCustomBoss = charId !== 'zombie_hazmat';

  const height =
    archetype === 'boss' ? (charId === 'boss_juggernaut' ? 2.28 : 2.08) :
    archetype === 'brute' ? 2.04 :
    archetype === 'sprinter' ? 1.66 : 1.76;
  const scale = height / 1.76;

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const headPivot = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const muzzlePoint = new THREE.Object3D();
  muzzlePoint.position.set(0, 1.35 * scale, 0.35);
  bodyPivot.add(muzzlePoint);

  const zAsset = assets.cloneCharacter(charId);
  if (zAsset) {
    const model = zAsset.scene;
    normalizeAndGroundModel(model, height, 0);

    const tintHex =
      archetype === 'boss' ? (isCustomBoss ? 0xd2cec8 : 0x7e342a) :
      archetype === 'spitter' ? 0x5d8e46 :
      archetype === 'brute' ? 0x454c54 :
      archetype === 'sprinter' ? 0x8f9282 : 0x9c9480;

    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const cloned = mats.map((orig) => {
        const cm = (orig as THREE.MeshStandardMaterial).clone();
        cm.color = cm.color ? cm.color.clone().multiply(new THREE.Color(tintHex)) : new THREE.Color(tintHex);
        if (isCustomBoss) {
          // Grounded weathered ballistic armor & tactical fabric — ZERO arcade neon emissive glow!
          cm.roughness = Math.max(0.58, cm.roughness ?? 0.72);
          cm.metalness = Math.min(0.38, cm.metalness ?? 0.18);
          cm.envMapIntensity = 0.34;
          cm.emissive = new THREE.Color(0x000000);
          cm.emissiveIntensity = 0;
        } else {
          cm.roughness = 0.88;
          cm.metalness = 0.04;
          cm.envMapIntensity = 0.20;
          if (archetype === 'boss') {
            cm.emissive = new THREE.Color(0x200806);
            cm.emissiveIntensity = 0.18;
          } else if (archetype === 'spitter') {
            cm.emissive = new THREE.Color(0x14300a);
            cm.emissiveIntensity = 0.32;
          }
        }
        return cm;
      });
      m.material = Array.isArray(m.material) ? cloned : cloned[0];
    });
    unifyObjectMaterials(model, 'character');
    bodyPivot.add(model);

    if (archetype === 'brute') model.scale.x *= 1.2;
    else if (archetype === 'sprinter') model.scale.x *= 0.86;
    model.rotation.x = archetype === 'sprinter' ? 0.18 : archetype === 'walker' ? 0.04 : 0.02;

    if (!isCustomBoss) {
      const isSpecial = archetype === 'boss' || archetype === 'spitter';
      const eyeMat = isSpecial
        ? new THREE.MeshStandardMaterial({
            color: archetype === 'spitter' ? 0x5ea636 : 0xa83820,
            emissive: new THREE.Color(archetype === 'spitter' ? 0x4b8f28 : 0x8c2814),
            emissiveIntensity: 0.55,
            roughness: 0.35,
          })
        : new THREE.MeshStandardMaterial({
            color: 0x3b2c26,
            roughness: 0.45,
            metalness: 0.05,
          });
      for (const ex of [-0.032, 0.032]) {
        const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.011 * scale, 6, 6), eyeMat);
        pupil.position.set(ex * scale, height * 0.87, 0.12 * scale);
        bodyPivot.add(pupil);
      }
    }

    // NOTE: Boss tactical accent light uses a pre-allocated pooled PointLight in ZombieAIController
    // so spawning/despawning a boss NEVER changes NUM_POINT_LIGHTS or freezes WebGL!

    const mixer = new THREE.AnimationMixer(model);
    const milSrc = assets.characters.get('soldier_mil') ?? null;
    const zSrc = assets.characters.get(charId) ?? null;
    const rigKey = isCustomBoss ? charId : 'zombie';

    const prepZRetarget = (
      nm: string,
      once: boolean,
      hipsPosition: boolean,
      inPlace: boolean
    ): THREE.AnimationAction | undefined => {
      if (!milSrc || !zSrc) return undefined;
      const c = milSrc.animations.find((a) => a.name.toLowerCase() === nm);
      if (!c) return undefined;
      const rc = retargetMixamoClip(c, zSrc.scene, milSrc.scene, rigKey, { hipsPosition, inPlace });
      if (rc.tracks.length < 4) return undefined;
      const act = mixer.clipAction(rc);
      if (once) {
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
      }
      return act;
    };

    let actions: ArticulatedCharacter['actions'];
    if (isCustomBoss) {
      // Photoreal tactical armored bosses use full world-space retargeted humanoid locomotion, melee slam, hit & flat death!
      const atk = prepZRetarget('melee', true, false, true);
      if (atk) atk.clampWhenFinished = false;
      const hit = prepZRetarget('hit', true, false, true);
      if (hit) hit.clampWhenFinished = false;
      actions = {
        idle: prepZRetarget('idle', false, false, true),
        walk: prepZRetarget('walk', false, true, true),
        run: prepZRetarget('run', false, true, true),
        attack: atk,
        hit,
        death: prepZRetarget('death', true, true, false),
      };
    } else {
      const findClip = (name: string) =>
        zAsset.animations.find((c) => c.name.toLowerCase().includes(name.toLowerCase()));
      const rawIdle = findClip('idle') ?? zAsset.animations[0];
      const rawWalk = findClip('walk') ?? zAsset.animations[0];
      const rawAttack = findClip('skill') ?? rawWalk;
      const rawSpotted = findClip('enemyspotted') ?? rawIdle;

      const getCachedInPlace = (key: string, clip: THREE.AnimationClip | undefined): THREE.AnimationClip | undefined => {
        if (!clip) return undefined;
        const ck = `${charId}_ip:${key}`;
        const hit = retargetedClipCache.get(ck);
        if (hit) return hit;
        const ip = makeClipInPlace(clip, ck);
        retargetedClipCache.set(ck, ip);
        return ip;
      };

      const idleClip = getCachedInPlace('idle', rawIdle);
      const walkClip = getCachedInPlace('walk', rawWalk);
      const attackClip = getCachedInPlace('attack', rawAttack);
      const spottedClip = getCachedInPlace('spotted', rawSpotted);

      const attackAct = attackClip ? mixer.clipAction(attackClip) : undefined;
      if (attackAct) {
        attackAct.setLoop(THREE.LoopOnce, 1);
        attackAct.clampWhenFinished = false;
      }
      const spottedAct = spottedClip ? mixer.clipAction(spottedClip) : undefined;
      if (spottedAct) {
        spottedAct.setLoop(THREE.LoopOnce, 1);
        spottedAct.clampWhenFinished = false;
      }

      let runAct: THREE.AnimationAction | undefined;
      if (milSrc && zSrc && walkClip) {
        const ckRun = `${rigKey}_layered_run`;
        let layeredRun = retargetedClipCache.get(ckRun);
        if (!layeredRun) {
          const runSrc = milSrc.animations.find((a) => a.name.toLowerCase() === 'run');
          if (runSrc) {
            const retargetedRun = retargetMixamoClip(runSrc, zSrc.scene, milSrc.scene, rigKey, {
              hipsPosition: true,
              inPlace: true,
            });
            if (retargetedRun.tracks.length >= 4) {
              layeredRun = layerClips(retargetedRun, walkClip, ckRun);
              retargetedClipCache.set(ckRun, layeredRun);
            }
          }
        }
        runAct = layeredRun ? mixer.clipAction(layeredRun) : (walkClip ? mixer.clipAction(walkClip) : undefined);
      } else {
        runAct = walkClip ? mixer.clipAction(walkClip) : undefined;
      }

      const hitAct = prepZRetarget('hit', true, false, true);
      if (hitAct) hitAct.clampWhenFinished = false;

      actions = {
        idle: idleClip ? mixer.clipAction(idleClip) : undefined,
        walk: walkClip ? mixer.clipAction(walkClip) : undefined,
        run: runAct,
        attack: attackAct,
        spotted: spottedAct,
        hit: hitAct,
        death: prepZRetarget('death', true, true, false),
        downed: prepZRetarget('downed', true, true, false),
      };
    }

    const startAction = actions?.walk ?? actions?.idle;
    if (startAction) {
      startAction.time = Math.random() * 2.5;
      startAction.play();
    }

    const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, scale, archetype === 'brute' ? 'armor' : 'torso');
    return {
      root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg,
      muzzlePoint, hitMeshes, mixer, actions, currentAction: startAction,
      deathPlayed: false, deathVariant: 0, deathDropY: 0, isRigged: true, lastTime: 0,
    };
  }

  const fMat = new THREE.MeshStandardMaterial({ color: 0x5c6452, roughness: 0.78 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24 * scale, 1.15 * scale, 6, 10), fMat);
  body.position.y = 0.85 * scale;
  bodyPivot.add(body);
  const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, scale, archetype === 'brute' ? 'armor' : 'torso');
  return { root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg, muzzlePoint, hitMeshes };
}

function transitionAction(c: ArticulatedCharacter, desired: THREE.AnimationAction | undefined, fade = 0.16): void {
  if (!desired || desired === c.currentAction) return;
  c.currentAction?.fadeOut(fade);
  desired.reset().fadeIn(fade).play();
  c.currentAction = desired;
}

export function animateCharacter(
  c: ArticulatedCharacter,
  time: number,
  speed: number,
  alive: boolean,
  deathTime: number,
  isZombie = false,
  state?: CharacterAnimState
): void {
  const dt = c.lastTime !== undefined && time >= c.lastTime ? Math.min(0.08, time - c.lastTime) : 0.016;
  c.lastTime = time;

  if (!alive) {
    const dropT = Math.min(1, deathTime / 0.62);
    const ease = dropT * dropT * (3 - 2 * dropT);
    const sideSign = (c.deathVariant ?? 0) % 2 === 0 ? 1 : -1;

    if (c.isRigged && c.mixer && c.actions?.death) {
      const deathAct = c.actions.death;
      if (!c.deathPlayed) {
        c.deathPlayed = true;
        // Stop all active locomotion/hit/attack clips cleanly so none hold upright weight!
        c.mixer.stopAllAction();
        deathAct.reset();
        deathAct.setLoop(THREE.LoopOnce, 1);
        deathAct.clampWhenFinished = true;
        deathAct.setEffectiveWeight(1.0);
        // Fast decisive collapse to floor (~0.7s) — never uses the static kneeling `downed` pose!
        deathAct.timeScale = isZombie ? 1.48 : 1.35;
        deathAct.play();
        c.currentAction = deathAct;
      }
      // Lock cleanly onto the final flat-on-floor frame once finished so corpses NEVER snap upright!
      const clipEnd = Math.max(0.05, deathAct.getClip().duration - 0.03);
      if (!deathAct.paused && deathAct.time < clipEnd) {
        c.mixer.update(dt);
        if (deathAct.time >= clipEnd) {
          deathAct.time = clipEnd;
          deathAct.paused = true;
          c.mixer.update(0);
        }
      }
      c.bodyPivot.rotation.x = 0;
      const dropTarget = c.deathDropY ?? 0;
      c.bodyPivot.position.y = -ease * dropTarget;
      c.bodyPivot.rotation.y = sideSign * 0.28 * ease;
      c.bodyPivot.rotation.z = sideSign * 0.12 * ease;
      // Drop operator's rifle beside the body under gravity instead of vanishing it
      if (c.rifleMount && c.baseRiflePos) {
        c.rifleMount.visible = true;
        const fallY = Math.max(0.06, c.baseRiflePos.y - 4.9 * deathTime * deathTime);
        c.rifleMount.position.set(
          c.baseRiflePos.x + 0.34 * ease,
          fallY,
          c.baseRiflePos.z + 0.14 * ease
        );
        c.rifleMount.rotation.set(0.08 * ease, 0.45 * ease, 1.48 * ease);
      }
      return;
    }
    const fall = Math.min(1, deathTime * 2.8);
    c.bodyPivot.rotation.x = -fall * (Math.PI * 0.48);
    c.bodyPivot.rotation.z = sideSign * 0.15 * fall;
    c.bodyPivot.position.y = -fall * 0.18;
    return;
  }

  c.deathPlayed = false;
  c.bodyPivot.rotation.x = 0;
  c.bodyPivot.rotation.y = 0;
  c.bodyPivot.rotation.z = 0;
  c.bodyPivot.position.y = 0;
  if (c.rifleMount && c.baseRiflePos) {
    c.rifleMount.visible = true;
    c.rifleMount.position.x = c.baseRiflePos.x;
    c.rifleMount.rotation.y = 0;
    c.rifleMount.rotation.z = 0;
  }

  if (c.isRigged && c.mixer && c.actions) {
    let desired: THREE.AnimationAction | undefined;
    if (isZombie) {
      if (state?.attacking && c.actions.attack) {
        desired = c.actions.attack;
      } else if (state?.hit && c.actions.hit) {
        desired = c.actions.hit;
      } else if (state?.spotted && c.actions.spotted && speed < 1.2) {
        desired = c.actions.spotted;
      } else if (speed > 3.4 && c.actions.run) {
        desired = c.actions.run;
      } else {
        desired = speed > 0.25 ? c.actions.walk : c.actions.idle;
      }
      transitionAction(c, desired, state?.hit ? 0.06 : 0.16);
      if (desired) {
        desired.timeScale =
          desired === c.actions.attack ? 1.45
          : desired === c.actions.hit ? 1.3
          : desired === c.actions.spotted ? 1.15
          : desired === c.actions.run ? Math.max(0.85, Math.min(1.65, speed / 4.2))
          : desired === c.actions.walk ? Math.max(0.85, Math.min(2.2, speed / 1.45))
          : 1.0;
      }
      // Subtle hit flinch tilt
      c.bodyPivot.rotation.x = state?.hit ? -0.1 : 0;
    } else {
      if (state?.reloading && c.actions.reload) {
        desired = c.actions.reload;
      } else if (state?.hit && c.actions.hit) {
        desired = c.actions.hit;
      } else if (state?.shooting && c.actions.shoot) {
        desired = c.actions.shoot;
      } else if (state?.crouching) {
        desired = speed > 0.35 ? (c.actions.crouchWalk ?? c.actions.walk) : (c.actions.crouchIdle ?? c.actions.idle);
      } else {
        desired = speed > 4.2 ? c.actions.run : speed > 0.35 ? c.actions.walk : c.actions.idle;
      }
      transitionAction(c, desired, state?.shooting ? 0.06 : 0.16);
      if (desired) {
        desired.timeScale =
          desired === c.actions.walk || desired === c.actions.crouchWalk
            ? Math.max(0.75, speed / 2.8)
            : 1.0;
      }

      // Dynamic rifle mount height & kickback for crouch / reload / shooting!
      if (c.rifleMount && c.baseRiflePos) {
        c.recoilKick = state?.shooting ? 0.055 : Math.max(0, (c.recoilKick ?? 0) - dt * 0.38);
        const targetY =
          c.baseRiflePos.y +
          (state?.crouching ? -0.34 : 0) +
          (state?.reloading ? -0.14 : 0);
        const targetZ = c.baseRiflePos.z - (c.recoilKick ?? 0);
        c.rifleMount.position.y += (targetY - c.rifleMount.position.y) * Math.min(1, dt * 12);
        c.rifleMount.position.z = targetZ;
        const targetPitch = state?.reloading ? 0.28 : state?.shooting ? -0.06 : 0;
        c.rifleMount.rotation.x += (targetPitch - c.rifleMount.rotation.x) * Math.min(1, dt * 14);
      }
    }
    c.mixer.update(dt);
    return;
  }

  const move = Math.min(1, speed / 4.2);
  c.bodyPivot.rotation.z = Math.sin(time * 4.5) * 0.04 * move;
}
