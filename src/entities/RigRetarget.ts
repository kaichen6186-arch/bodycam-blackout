import * as THREE from 'three';

/**
 * World-space Mixamo rig retargeting.
 *
 * GLTFLoader sanitizes node names (`mixamorig:Hips` -> `mixamorigHips`, Sketchfab exports add `_01` suffixes),
 * and different exports of Mixamo rigs carry different local bone axes. Copying local quaternions between rigs
 * therefore produces garbage (or nothing at all). This retargeter instead samples the source clip, measures every
 * bone's WORLD rotation delta from its rest pose, and re-applies that same world delta onto the target rig's rest
 * pose — so any two humanoid Mixamo rigs in a matching rest posture share animations correctly.
 */

const LOWER_BODY = new Set([
  'Hips',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
]);

const MIXAMO_BONE_KEYS = new Set([
  'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
  'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
  'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
  'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase',
  'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase',
]);

const MIXAMO_BONE_ALIASES: Record<string, string> = {
  hips: 'Hips',
  spine: 'Spine',
  spine1: 'Spine1',
  spine01: 'Spine1',
  spine2: 'Spine2',
  spine02: 'Spine2',
  neck: 'Neck',
  head: 'Head',
};

export function mixamoKey(name: string): string | null {
  const m = /^mixamorig:?([A-Za-z0-9]+?)(?:_\d+)?$/.exec(name || '');
  const raw = m ? m[1] : (name || '').replace(/_\d+$/, '');
  if (MIXAMO_BONE_KEYS.has(raw)) return raw;
  const alias = MIXAMO_BONE_ALIASES[raw.toLowerCase()];
  return alias ?? null;
}

export function isLowerBodyKey(key: string): boolean {
  return LOWER_BODY.has(key);
}

function collectBones(root: THREE.Object3D): Map<string, THREE.Object3D> {
  const out = new Map<string, THREE.Object3D>();
  root.traverse((o) => {
    const k = mixamoKey(o.name);
    if (k && !out.has(k)) out.set(k, o);
  });
  return out;
}

function lowestFootY(bones: Map<string, THREE.Object3D>): number {
  const v = new THREE.Vector3();
  let minY = Infinity;
  for (const k of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot']) {
    const b = bones.get(k);
    if (!b) continue;
    b.getWorldPosition(v);
    minY = Math.min(minY, v.y);
  }
  return Number.isFinite(minY) ? minY : 0;
}

export interface RetargetOptions {
  fps?: number;
  /** Only retarget these Mixamo bone keys (e.g. lower body). */
  include?: (key: string) => boolean;
  /** Retarget hips translation (needed for death/fall clips). */
  hipsPosition?: boolean;
  /** Remove horizontal root drift from hips translation (loops). */
  inPlace?: boolean;
  /** Extra uniform multiplier on vertical hips motion. */
  hipsYScale?: number;
  name?: string;
}

/**
 * @param srcRoot  A private clone of the source character (animated in-place while sampling).
 * @param tgtRoot  A private clone of the target character in its rest pose (only read, never mutated).
 */
export function retargetClipWorld(
  srcRoot: THREE.Object3D,
  srcClip: THREE.AnimationClip,
  tgtRoot: THREE.Object3D,
  opts: RetargetOptions = {}
): THREE.AnimationClip {
  const fps = opts.fps ?? 30;
  srcRoot.updateMatrixWorld(true);
  tgtRoot.updateMatrixWorld(true);

  const srcBones = collectBones(srcRoot);
  const tgtBones = collectBones(tgtRoot);

  // Rest pose snapshots (world rotations) for every shared bone
  const restSrcW = new Map<string, THREE.Quaternion>();
  const restTgtW = new Map<string, THREE.Quaternion>();
  for (const [k, tb] of tgtBones) {
    const sb = srcBones.get(k);
    if (!sb) continue;
    restSrcW.set(k, sb.getWorldQuaternion(new THREE.Quaternion()));
    restTgtW.set(k, tb.getWorldQuaternion(new THREE.Quaternion()));
  }

  // Ordered (parent-first) list of target bones
  const tgtOrdered: Array<{ key: string; obj: THREE.Object3D }> = [];
  tgtRoot.traverse((o) => {
    const k = mixamoKey(o.name);
    if (k && tgtBones.get(k) === o) tgtOrdered.push({ key: k, obj: o });
  });
  const tgtSet = new Set(tgtOrdered.map((e) => e.obj));
  const restTgtLocal = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const e of tgtOrdered) restTgtLocal.set(e.obj, e.obj.quaternion.clone());

  // Hips translation mapping
  const sHips = srcBones.get('Hips');
  const tHips = tgtBones.get('Hips');
  const sHipsRest = new THREE.Vector3();
  const tHipsRest = new THREE.Vector3();
  let hipsRatio = 1;
  const tHipsParentInv = new THREE.Matrix4();
  if (sHips && tHips) {
    sHips.getWorldPosition(sHipsRest);
    tHips.getWorldPosition(tHipsRest);
    const sH = sHipsRest.y - lowestFootY(srcBones);
    const tH = tHipsRest.y - lowestFootY(tgtBones);
    hipsRatio = sH > 1e-4 ? tH / sH : 1;
    if (tHips.parent) tHipsParentInv.copy(tHips.parent.matrixWorld).invert();
  }

  // Sample source animation (LoopOnce + clampWhenFinished prevents final frame wrapping back to t=0!)
  const mixer = new THREE.AnimationMixer(srcRoot);
  const action = mixer.clipAction(srcClip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const frames = Math.max(2, Math.round(srcClip.duration * fps) + 1);
  const times = new Float32Array(frames);
  const include = opts.include ?? (() => true);
  const quatVals = new Map<THREE.Object3D, Float32Array>();
  for (const e of tgtOrdered) {
    if (restSrcW.has(e.key) && include(e.key)) quatVals.set(e.obj, new Float32Array(frames * 4));
  }
  const doHips = Boolean(opts.hipsPosition && sHips && tHips && include('Hips'));
  const hipsVals = doHips ? new Float32Array(frames * 3) : null;
  const hipsSrcSamples: THREE.Vector3[] = [];

  const solvedW = new Map<THREE.Object3D, THREE.Quaternion>();
  const tmpQ = new THREE.Quaternion();
  const tmpInv = new THREE.Quaternion();
  const parentW = new THREE.Quaternion();
  const sW = new THREE.Quaternion();

  const safeEnd = Math.max(0, srcClip.duration - 1e-4);
  for (let f = 0; f < frames; f++) {
    const rawT = (f / (frames - 1)) * srcClip.duration;
    times[f] = Math.min(srcClip.duration, rawT);
    mixer.setTime(f === frames - 1 ? safeEnd : Math.min(safeEnd, rawT));
    srcRoot.updateMatrixWorld(true);
    solvedW.clear();

    for (const e of tgtOrdered) {
      const par = e.obj.parent;
      if (par && tgtSet.has(par) && solvedW.has(par)) parentW.copy(solvedW.get(par)!);
      else if (par) par.getWorldQuaternion(parentW);
      else parentW.identity();

      const sb = srcBones.get(e.key);
      const vals = quatVals.get(e.obj);
      let world: THREE.Quaternion;
      if (sb && vals) {
        sb.getWorldQuaternion(sW);
        // Wt = Ws * inv(RestS) * RestT
        tmpInv.copy(restSrcW.get(e.key)!).invert();
        world = sW.clone().multiply(tmpInv).multiply(restTgtW.get(e.key)!);
        tmpQ.copy(parentW).invert().multiply(world).normalize();
        // Keep quaternion hemisphere continuous for clean interpolation
        if (f > 0) {
          const o = (f - 1) * 4;
          const dot = vals[o] * tmpQ.x + vals[o + 1] * tmpQ.y + vals[o + 2] * tmpQ.z + vals[o + 3] * tmpQ.w;
          if (dot < 0) tmpQ.set(-tmpQ.x, -tmpQ.y, -tmpQ.z, -tmpQ.w);
        }
        vals.set([tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w], f * 4);
      } else {
        world = parentW.clone().multiply(restTgtLocal.get(e.obj)!);
      }
      solvedW.set(e.obj, world);
    }

    if (hipsVals && sHips) {
      hipsSrcSamples.push(sHips.getWorldPosition(new THREE.Vector3()));
    }
  }

  if (hipsVals && tHips && hipsSrcSamples.length) {
    const first = hipsSrcSamples[0];
    const last = hipsSrcSamples[hipsSrcSamples.length - 1];
    const yScale = opts.hipsYScale ?? 1;
    for (let f = 0; f < frames; f++) {
      const s = hipsSrcSamples[f];
      const d = new THREE.Vector3().subVectors(s, sHipsRest);
      if (opts.inPlace) {
        const a = frames > 1 ? f / (frames - 1) : 0;
        d.x = s.x - (first.x + (last.x - first.x) * a) + (first.x - sHipsRest.x) * 0;
        d.z = s.z - (first.z + (last.z - first.z) * a);
        d.x *= 0.5;
        d.z *= 0.5;
      }
      d.multiplyScalar(hipsRatio);
      d.y *= yScale;
      const wp = tHipsRest.clone().add(d).applyMatrix4(tHipsParentInv);
      hipsVals.set([wp.x, wp.y, wp.z], f * 3);
    }
  }

  action.stop();
  mixer.uncacheRoot(srcRoot);

  const tracks: THREE.KeyframeTrack[] = [];
  for (const [obj, vals] of quatVals) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${obj.name}.quaternion`, times.slice(), vals));
  }
  if (hipsVals && tHips) {
    tracks.push(new THREE.VectorKeyframeTrack(`${tHips.name}.position`, times.slice(), hipsVals));
  }
  return new THREE.AnimationClip(opts.name ?? srcClip.name, srcClip.duration, tracks);
}

/** Strips horizontal root-motion drift from a clip's hips translation so it loops in place. */
export function makeClipInPlace(clip: THREE.AnimationClip, name?: string): THREE.AnimationClip {
  const out = clip.clone();
  out.name = name ?? `${clip.name}_inplace`;
  for (const tr of out.tracks) {
    if (!tr.name.endsWith('.position')) continue;
    const node = tr.name.slice(0, tr.name.lastIndexOf('.'));
    if (mixamoKey(node) !== 'Hips') continue;
    const v = tr.values;
    const n = tr.times.length;
    if (n < 2) continue;
    const x0 = v[0], z0 = v[2];
    const x1 = v[(n - 1) * 3], z1 = v[(n - 1) * 3 + 2];
    const dur = tr.times[n - 1] - tr.times[0] || 1;
    for (let i = 0; i < n; i++) {
      const a = (tr.times[i] - tr.times[0]) / dur;
      v[i * 3] = v[i * 3] - (x1 - x0) * a;
      v[i * 3 + 2] = v[i * 3 + 2] - (z1 - z0) * a;
    }
  }
  return out;
}

/**
 * Layers two clips into one loopable clip: `lower` drives legs + hips, `upper` drives everything else.
 * The lower clip is repeated N times and the upper clip is time-stretched so both loop seamlessly together.
 */
export function layerClips(
  lower: THREE.AnimationClip,
  upper: THREE.AnimationClip,
  name: string
): THREE.AnimationClip {
  const cycles = Math.max(1, Math.round(upper.duration / Math.max(0.05, lower.duration)));
  const duration = lower.duration * cycles;
  const stretch = duration / Math.max(0.05, upper.duration);
  const tracks: THREE.KeyframeTrack[] = [];

  for (const tr of lower.tracks) {
    const node = tr.name.slice(0, tr.name.lastIndexOf('.'));
    const key = mixamoKey(node);
    if (!key || !isLowerBodyKey(key)) continue;
    const stride = tr.getValueSize();
    const n = tr.times.length;
    const times = new Float32Array(n * cycles);
    const vals = new Float32Array(n * cycles * stride);
    for (let c = 0; c < cycles; c++) {
      for (let i = 0; i < n; i++) {
        // nudge repeated boundary keys so times stay strictly increasing
        times[c * n + i] = tr.times[i] + c * lower.duration + (i === 0 && c > 0 ? 1e-4 : 0);
        for (let s = 0; s < stride; s++) vals[(c * n + i) * stride + s] = tr.values[i * stride + s];
      }
    }
    const Ctor = tr.constructor as new (n: string, t: Float32Array, v: Float32Array) => THREE.KeyframeTrack;
    tracks.push(new Ctor(tr.name, times, vals));
  }

  for (const tr of upper.tracks) {
    const node = tr.name.slice(0, tr.name.lastIndexOf('.'));
    const key = mixamoKey(node);
    if (key && isLowerBodyKey(key)) continue;
    const times = new Float32Array(tr.times.length);
    for (let i = 0; i < times.length; i++) times[i] = tr.times[i] * stretch;
    const Ctor = tr.constructor as new (n: string, t: Float32Array, v: Float32Array) => THREE.KeyframeTrack;
    tracks.push(new Ctor(tr.name, times, new Float32Array(tr.values)));
  }
  return new THREE.AnimationClip(name, duration, tracks);
}

/** Approximate in-place locomotion speed (world units / s at the clip's native scale) from foot excursion. */
export function measureLocomotionSpeed(root: THREE.Object3D, clip: THREE.AnimationClip): number {
  root.updateMatrixWorld(true);
  const bones = collectBones(root);
  const foot = bones.get('LeftFoot');
  const hips = bones.get('Hips');
  if (!foot || !hips) return 1;
  const mixer = new THREE.AnimationMixer(root);
  const act = mixer.clipAction(clip);
  act.play();
  let minZ = Infinity, maxZ = -Infinity;
  const fp = new THREE.Vector3();
  const hp = new THREE.Vector3();
  const samples = 40;
  for (let i = 0; i <= samples; i++) {
    mixer.setTime((i / samples) * clip.duration);
    root.updateMatrixWorld(true);
    foot.getWorldPosition(fp);
    hips.getWorldPosition(hp);
    const rel = fp.z - hp.z;
    minZ = Math.min(minZ, rel);
    maxZ = Math.max(maxZ, rel);
  }
  act.stop();
  mixer.uncacheRoot(root);
  // Foot is planted ~60% of the cycle, during which the body travels the foot's full excursion.
  return (maxZ - minZ) / (0.6 * clip.duration);
}
