import * as THREE from 'three';
import { HitZone, TeamId, ZombieArchetype } from '../types/game';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { AssetManager } from '../assets/AssetManager';
import { unifyObjectMaterials } from '../graphics/MaterialUnify';

export interface ArticulatedCharacter {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  muzzlePoint: THREE.Object3D;
  hitMeshes: THREE.Object3D[];
  mixer?: THREE.AnimationMixer;
  actions?: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
  };
  currentAction?: THREE.AnimationAction;
  isRigged?: boolean;
  lastTime?: number;
}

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

function findBoneByBase(root: THREE.Object3D, baseName: string): THREE.Object3D | null {
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (found) return;
    const stripped = (o.name || '').replace(/_\d+$/, '');
    if (stripped === baseName) found = o;
  });
  return found;
}

/**
 * Retargets Mixamo quaternion animation tracks from `soldier_mil` onto `soldier_tac`'s
 * `_01/_02/...` bone naming while preserving `soldier_tac`'s own rest scale & upright hips orientation.
 */
function retargetMixamoClip(
  srcClip: THREE.AnimationClip,
  tacScene: THREE.Object3D,
  milScene: THREE.Object3D | null
): THREE.AnimationClip {
  const boneMap = new Map<string, string>();
  tacScene.traverse((o) => {
    const nm = o.name || '';
    if (nm.includes('mixamorig:')) {
      boneMap.set(nm.replace(/_\d+$/, ''), nm);
    }
  });

  const tacHips = findBoneByBase(tacScene, 'mixamorig:Hips');
  const milHips = milScene ? findBoneByBase(milScene, 'mixamorig:Hips') : null;
  const qDeltaHips = new THREE.Quaternion();
  let useHipsDelta = false;
  if (tacHips && milHips) {
    qDeltaHips.copy(tacHips.quaternion).multiply(milHips.quaternion.clone().invert());
    useHipsDelta = true;
  }

  const tracks: THREE.KeyframeTrack[] = [];
  const tmpQ = new THREE.Quaternion();
  for (const tr of srcClip.tracks) {
    const dot = tr.name.lastIndexOf('.');
    if (dot < 0) continue;
    const nodeName = tr.name.slice(0, dot);
    const prop = tr.name.slice(dot + 1);
    // Only transfer quaternion rotations — skip position/scale so 100x Armature scale never explodes!
    if (prop !== 'quaternion') continue;
    const base = nodeName.replace(/_\d+$/, '');
    const targetName = boneMap.get(base);
    if (!targetName) continue;

    const vals = new Float32Array(tr.values.length);
    if (base === 'mixamorig:Hips' && useHipsDelta) {
      for (let i = 0; i < tr.values.length; i += 4) {
        tmpQ.set(tr.values[i], tr.values[i + 1], tr.values[i + 2], tr.values[i + 3]);
        tmpQ.premultiply(qDeltaHips).normalize();
        vals[i] = tmpQ.x;
        vals[i + 1] = tmpQ.y;
        vals[i + 2] = tmpQ.z;
        vals[i + 3] = tmpQ.w;
      }
    } else {
      vals.set(tr.values);
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${targetName}.quaternion`, tr.times.slice(), vals));
  }
  return new THREE.AnimationClip(srcClip.name, srcClip.duration, tracks);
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

  // Prefer high-poly 31.7k-tri, 19-texture `soldier_tac.glb` (plate carrier, pouches, ComTac headphones!)
  // animated via retargeted Mixamo combat clips from `soldier_mil.glb`.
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
          // Preserve ALL remaining real PBR albedo/normal textures on soldier_tac.glb!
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

    // Subtle matte IR IFF patch on rear helmet/cap (never a bright neon cube)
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

    // Equip operator with high-poly PBR rifle extracted from `fp/*.glb` (`Gun_m4a1` / `Gun_ak47`)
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

      // Seat neatly in combat grip facing straight forward along +Z
      rifleClone.position.set(0.11, 1.29, 0.25);
      rifleClone.rotation.set(0, Math.PI, 0);
      bodyPivot.add(rifleClone);
      muzzlePoint.position.set(0.11, 1.33, 0.65);
      rifleClone.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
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
    const prepClip = (c: THREE.AnimationClip | undefined) => {
      if (!c) return undefined;
      return isTac ? retargetMixamoClip(c, model, milSrc?.scene ?? null) : c;
    };
    const idleClip = prepClip(findClip(['aim_idle', 'ready_idle', 'idle']));
    const walkClip = prepClip(findClip(['aim_walk', 'ready_walk', 'walk']));
    const runClip = prepClip(findClip(['aim_run', 'ready_run', 'run']));
    const actions = {
      idle: idleClip ? mixer.clipAction(idleClip) : undefined,
      walk: walkClip ? mixer.clipAction(walkClip) : undefined,
      run: runClip ? mixer.clipAction(runClip) : undefined,
    };
    const startAction = actions.idle ?? actions.walk;
    startAction?.play();

    const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, 1.0, 'torso');
    return {
      root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg,
      muzzlePoint, hitMeshes, mixer, actions, currentAction: startAction, isRigged: true, lastTime: 0,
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

export function buildZombieModel(
  entityId: string,
  archetype: ZombieArchetype,
  _textures: TextureLibrary
): ArticulatedCharacter {
  const assets = AssetManager.get();
  const height =
    archetype === 'boss' ? 2.52 :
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

  const zAsset = assets.cloneCharacter('zombie_hazmat');
  if (zAsset) {
    const model = zAsset.scene;
    normalizeAndGroundModel(model, height, 0);

    const tintHex =
      archetype === 'boss' ? 0x7e342a :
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
        cm.roughness = 0.88;
        cm.metalness = 0.04;
        cm.envMapIntensity = 0.20;
        if (archetype === 'boss') {
          cm.emissive = new THREE.Color(0x3a1008);
          cm.emissiveIntensity = 0.42;
        } else if (archetype === 'spitter') {
          cm.emissive = new THREE.Color(0x14300a);
          cm.emissiveIntensity = 0.32;
        }
        return cm;
      });
      m.material = Array.isArray(m.material) ? cloned : cloned[0];
    });
    unifyObjectMaterials(model, 'character');
    bodyPivot.add(model);

    if (archetype === 'brute') model.scale.x *= 1.2;
    else if (archetype === 'sprinter') model.scale.x *= 0.86;
    model.rotation.x = archetype === 'sprinter' ? 0.18 : archetype === 'walker' ? 0.04 : 0.03;

    // Grounded recessed pale-bloodshot eyes (faint emissive ONLY on boss/spitter, no neon arcade orbs!)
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

    if (archetype === 'boss') {
      const bossLight = new THREE.PointLight(0xff3818, 5.5, 9);
      bossLight.position.set(0, 1.5, 0.5);
      bodyPivot.add(bossLight);
    }

    const mixer = new THREE.AnimationMixer(model);
    const findClip = (name: string) =>
      zAsset.animations.find((c) => c.name.toLowerCase().includes(name.toLowerCase()));
    const idleClip = findClip('idle') ?? zAsset.animations[0];
    const walkClip = findClip('walk') ?? zAsset.animations[0];
    const actions = {
      idle: idleClip ? mixer.clipAction(idleClip) : undefined,
      walk: walkClip ? mixer.clipAction(walkClip) : undefined,
      run: walkClip ? mixer.clipAction(walkClip) : undefined,
    };
    const startAction = actions.walk ?? actions.idle;
    if (startAction) {
      startAction.time = Math.random() * 2.5;
      startAction.play();
    }

    const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, scale, archetype === 'brute' ? 'armor' : 'torso');
    return {
      root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg,
      muzzlePoint, hitMeshes, mixer, actions, currentAction: startAction, isRigged: true, lastTime: 0,
    };
  }

  const fMat = new THREE.MeshStandardMaterial({ color: 0x5c6452, roughness: 0.78 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24 * scale, 1.15 * scale, 6, 10), fMat);
  body.position.y = 0.85 * scale;
  bodyPivot.add(body);
  const hitMeshes = createInvisibleHitboxes(bodyPivot, entityId, scale, archetype === 'brute' ? 'armor' : 'torso');
  return { root, bodyPivot, headPivot, leftArm, rightArm, leftLeg, rightLeg, muzzlePoint, hitMeshes };
}

export function animateCharacter(
  c: ArticulatedCharacter,
  time: number,
  speed: number,
  alive: boolean,
  deathTime: number,
  isZombie = false
): void {
  const dt = c.lastTime !== undefined && time >= c.lastTime ? Math.min(0.08, time - c.lastTime) : 0.016;
  c.lastTime = time;

  if (!alive) {
    const fall = Math.min(1, deathTime * 2.8);
    c.bodyPivot.rotation.x = -fall * (Math.PI * 0.48);
    c.bodyPivot.position.y = -fall * 0.12;
    return;
  }

  c.bodyPivot.rotation.x = 0;
  c.bodyPivot.position.y = 0;

  if (c.isRigged && c.mixer && c.actions) {
    const desired =
      isZombie
        ? speed > 0.35 ? c.actions.walk : c.actions.idle
        : speed > 4.2 ? c.actions.run
        : speed > 0.35 ? c.actions.walk
        : c.actions.idle;

    if (desired && desired !== c.currentAction) {
      c.currentAction?.fadeOut(0.18);
      desired.reset().fadeIn(0.18).play();
      c.currentAction = desired;
    }
    if (desired) {
      desired.timeScale = isZombie
        ? Math.max(0.75, Math.min(2.1, speed / 2.2))
        : desired === c.actions.walk ? Math.max(0.75, speed / 2.8) : 1.0;
    }
    c.mixer.update(dt);
    return;
  }

  const move = Math.min(1, speed / 4.2);
  c.bodyPivot.rotation.z = Math.sin(time * 4.5) * 0.04 * move;
}
