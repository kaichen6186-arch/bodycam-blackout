import * as THREE from 'three';
import { WeaponDefinition, WeaponLoadoutConfig, WeaponSkinDefinition } from '../types/weapons';
import { SKINS_BY_ID } from '../data/attachmentsData';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { AssetManager } from '../assets/AssetManager';

export interface BuiltWeaponModel {
  root: THREE.Group;
  gunGroup: THREE.Group;
  boltGroup: THREE.Group;
  magGroup: THREE.Group;
  pumpGroup: THREE.Group;
  muzzlePoint: THREE.Object3D;
  ejectPoint: THREE.Object3D;
  laserPoint: THREE.Object3D | null;
  reticleOffsetY: number;
  adsZ: number;
  scopeType: 'none' | 'mildot' | 'pso1' | 'acog';
  isHighPolyFp: boolean;
}

/** Maps each game weapon ID to its high-poly gloved-hands FP rig, HQ workbench model & per-rig calibration. */
interface FpMapEntry {
  fp?: string;
  hq?: string;
  hqInFpHands?: {
    hqId: string;
    scale: number;
    offset: [number, number, number];
    rotY?: number;
    railZFrac?: number;
    hasIntegratedSuppressor?: boolean;
  };
  integratedScope?: boolean;
  scopeType?: 'mildot' | 'pso1' | 'acog';
  fpPos: [number, number, number];
  ironSightY: number;
  adsZ: number;
  armsOffsetY?: number;
  railTop?: number;
  holoRiserY?: number;
  opticRiserY?: number;
  railZ?: Record<string, number>;
  railSection?: [number, number];
}

const FP_MAP: Record<string, FpMapEntry> = {
  mk18:     { fp: 'm4a1',    hq: 'm4a1',    fpPos: [0, -0.058,  0.00], ironSightY: 0.067, adsZ: -0.28, railTop: 0.1786, holoRiserY: 0.006, opticRiserY: 0.016, railZ: { eotech_holo: 0.085, aimpoint_t2: 0.085, acog_4x: 0.15, sniper_8x: 0.12 } },
  ak105:    { fp: 'ak47',    hq: 'ak47',    fpPos: [0, -0.004,  0.22], ironSightY: 0.058, adsZ: -0.32, railTop: 0.0956, railZ: { eotech_holo: -0.37, aimpoint_t2: -0.39, acog_4x: -0.33, sniper_8x: -0.33 }, railSection: [-0.48, -0.22] },
  vss:      { fp: 'vss',     fpPos: [0, -0.018, -0.05], ironSightY: 0.095, adsZ: -0.34, integratedScope: true, scopeType: 'pso1' },
  scarh:    { fp: 'scarl',   hq: 'scarl',   fpPos: [0, -0.058,  0.00], ironSightY: 0.080, adsZ: -0.30, railTop: 0.1879, railZ: { eotech_holo: 0.05,  aimpoint_t2: 0.05,  acog_4x: 0.11, sniper_8x: 0.09 } },
  mp5a5:    { fp: 'mp5a5',   hq: 'mp5a5',   fpPos: [0, -0.058,  0.07], ironSightY: 0.080, adsZ: -0.29, railTop: 0.2286, holoRiserY: 0.006, opticRiserY: 0.016, railZ: { eotech_holo: -0.075, aimpoint_t2: -0.09, acog_4x: -0.03, sniper_8x: -0.03 }, railSection: [-0.24, 0.04] },
  m870:     { fp: 'shotgun', hq: 'shotgun', fpPos: [0, -0.032, -0.06], ironSightY: 0.042, adsZ: -0.40, railTop: 0.1314, holoRiserY: 0.004, opticRiserY: 0.006, railZ: { eotech_holo: 0.13, aimpoint_t2: 0.14, acog_4x: 0.17, sniper_8x: 0.15 }, railSection: [-0.01, 0.27] },
  m24:      { fp: 'm24',     fpPos: [0, -0.045, -0.08], ironSightY: 0.085, adsZ: -0.35, armsOffsetY: -0.13, integratedScope: true, scopeType: 'mildot' },
  awm338:   { fp: 'awm',     hq: 'awm',     fpPos: [0, -0.023, -0.12], ironSightY: 0.105, adsZ: -0.36, integratedScope: true, scopeType: 'mildot' },
  m1911:    { fp: 'm1911',   hq: 'm1911',   fpPos: [0, -0.010, -0.12], ironSightY: 0.061, adsZ: -0.38, railTop: 0.1281, railZ: { eotech_holo: 0.08, aimpoint_t2: 0.08, acog_4x: 0.08, sniper_8x: 0.08 } },
  g19:      { fp: 'p226',    hq: 'p226',    fpPos: [0, -0.010, -0.12], ironSightY: 0.062, adsZ: -0.39, railTop: 0.131,  railZ: { eotech_holo: 0.09, aimpoint_t2: 0.09, acog_4x: 0.09, sniper_8x: 0.09 } },
  mk23:     { fp: 'p226',    hq: 'mk23',    hqInFpHands: { hqId: 'mk23',     scale: 0.56, offset: [0, -0.133, -0.071], rotY: Math.PI, railZFrac: 0.62, hasIntegratedSuppressor: true }, fpPos: [0, -0.010, -0.12], ironSightY: 0.068, adsZ: -0.38 },
  mp9_auto: { fp: 'p226',    hq: 'mp9_auto', hqInFpHands: { hqId: 'mp9_auto', scale: 0.52, offset: [0, -0.176, -0.028], rotY: Math.PI, railZFrac: 0.58 }, fpPos: [0, -0.010, -0.12], ironSightY: 0.075, adsZ: -0.36 },
  py357:    { fp: 'p226',    hq: 'py357',   hqInFpHands: { hqId: 'py357',    scale: 0.54, offset: [0, -0.114, -0.033], rotY: Math.PI, railZFrac: 0.52 }, fpPos: [0, -0.010, -0.12], ironSightY: 0.067, adsZ: -0.38 },
  deagle50: { fp: 'p226',    hq: 'deagle50', hqInFpHands: { hqId: 'deagle50', scale: 0.56, offset: [0, -0.105, -0.071], rotY: Math.PI, railZFrac: 0.56 }, fpPos: [0, -0.010, -0.12], ironSightY: 0.066, adsZ: -0.38 },
};

/**
 * Folds the FN SCAR-L's integral flip-up BUIS (baked into `Body_2` front & `Body_3` rear
 * strictly above y = 0.192 in raw rig space) down flush onto the monolithic Picatinny rail
 * whenever an optic is fitted so zero sight post ever obscures holographic/red-dot glass.
 */
function foldScarFlipUpSights(root: THREE.Object3D): void {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  const invMat = new THREE.Matrix4();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m.name !== 'Body_2' && m.name !== 'Body_3')) return;
    const pos = m.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!pos) return;
    const geo = m.geometry.clone();
    const gPos = geo.attributes.position as THREE.BufferAttribute;
    invMat.copy(m.matrixWorld).invert();
    let changed = false;
    for (let i = 0; i < gPos.count; i++) {
      v.fromBufferAttribute(gPos, i).applyMatrix4(m.matrixWorld);
      if (v.y > 0.192) {
        v.y = 0.189;
        v.applyMatrix4(invMat);
        gPos.setXYZ(i, v.x, v.y, v.z);
        changed = true;
      }
    }
    if (changed) {
      gPos.needsUpdate = true;
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      m.geometry = geo;
    }
  });
}

function createSkinCanvasTexture(skin: WeaponSkinDefinition): THREE.CanvasTexture | null {
  if (skin.pattern === 'solid') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = skin.primaryColor;
  ctx.fillRect(0, 0, 256, 256);

  if (skin.pattern === 'digital') {
    const colors = [skin.primaryColor, skin.secondaryColor, skin.accentColor];
    const cell = 16;
    for (let y = 0; y < 256; y += cell) {
      for (let x = 0; x < 256; x += cell) {
        const h = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
        const r = h - Math.floor(h);
        if (r > 0.35) {
          ctx.fillStyle = colors[r > 0.72 ? 2 : 1];
          ctx.fillRect(x, y, cell, cell);
        }
      }
    }
  } else if (skin.pattern === 'worn') {
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      ctx.strokeStyle = i % 3 === 0 ? skin.accentColor : skin.secondaryColor;
      ctx.globalAlpha = 0.28 + Math.random() * 0.4;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 32, y + (Math.random() - 0.5) * 8);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (skin.pattern === 'carbon') {
    for (let y = 0; y < 256; y += 8) {
      for (let x = 0; x < 256; x += 8) {
        ctx.fillStyle = ((x / 8 + y / 8) % 2 === 0) ? '#14171c' : '#252930';
        ctx.fillRect(x, y, 8, 8);
      }
    }
  } else if (skin.pattern === 'gold') {
    const grad = ctx.createLinearGradient(0, 0, 256, 256);
    grad.addColorStop(0, '#a88435');
    grad.addColorStop(0.5, '#ebd07c');
    grad.addColorStop(1, '#9e7a2b');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeReticleTexture(kind: 'holo' | 'dot' | 'acog' | 'sniper'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 256);

  if (kind === 'holo') {
    ctx.strokeStyle = '#ff2a2a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(128, 128, 56, 0, Math.PI * 2);
    ctx.stroke();
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      ctx.beginPath();
      ctx.moveTo(128 + dx * 48, 128 + dy * 48);
      ctx.lineTo(128 + dx * 68, 128 + dy * 68);
      ctx.stroke();
    }
    ctx.fillStyle = '#ff3838';
    ctx.beginPath();
    ctx.arc(128, 128, 6.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'dot') {
    ctx.fillStyle = '#ff2424';
    ctx.beginPath();
    ctx.arc(128, 128, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(128, 128, 4, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'acog') {
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128, 256);
    ctx.stroke();
    ctx.strokeStyle = '#ff3c20';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(106, 148);
    ctx.lineTo(128, 124);
    ctx.lineTo(150, 148);
    ctx.stroke();
  } else {
    ctx.strokeStyle = '#080808';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, 128); ctx.lineTo(256, 128);
    ctx.moveTo(128, 0); ctx.lineTo(128, 256);
    ctx.stroke();
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      ctx.fillStyle = '#080808';
      ctx.beginPath();
      ctx.arc(128 + i * 26, 128, 4, 0, Math.PI * 2);
      ctx.arc(128, 128 + i * 26, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#ff2e2e';
    ctx.beginPath();
    ctx.arc(128, 128, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addCyl(
  parent: THREE.Object3D,
  rt: number,
  rb: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
  seg = 16
): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, seg), mat);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addPicatinnyRailBridge(
  parent: THREE.Object3D,
  x: number,
  topY: number,
  zStart: number,
  zEnd: number,
  width = 0.022
): void {
  const len = Math.max(0.03, Math.abs(zEnd - zStart));
  const zMid = (zStart + zEnd) * 0.5;
  const mat = new THREE.MeshStandardMaterial({ color: 0x16191e, metalness: 0.82, roughness: 0.36 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(width, 0.012, len), mat);
  base.position.set(x, topY - 0.006, zMid);
  parent.add(base);
  const teeth = Math.max(3, Math.floor(len / 0.011));
  for (let i = 0; i < teeth; i++) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(width, 0.0035, 0.0055), mat);
    t.position.set(x, topY - 0.001, Math.min(zStart, zEnd) + (i + 0.5) * (len / teeth));
    parent.add(t);
  }
}

/**
 * Raycasts downward onto actual weapon receiver geometry to find the exact Y height
 * of the rail at (x, z) — guarantees 0.00mm floating scopes on EVERY weapon!
 */
function raycastRailTopY(
  targetMeshes: THREE.Object3D[],
  localX: number,
  localZ: number,
  fallbackY: number,
  searchTopY: number
): number {
  const ray = new THREE.Raycaster(
    new THREE.Vector3(localX, searchTopY, localZ),
    new THREE.Vector3(0, -1, 0)
  );
  // Sample 3 closely spaced points along Z to avoid falling into a rail slot or ejection port
  let bestY = -Infinity;
  for (const dz of [-0.012, 0, 0.012]) {
    ray.set(new THREE.Vector3(localX, searchTopY, localZ + dz), new THREE.Vector3(0, -1, 0));
    const hits = ray.intersectObjects(targetMeshes, true);
    for (const h of hits) {
      if (h.point.y > bestY && h.point.y < searchTopY - 0.02) {
        bestY = h.point.y;
        break;
      }
    }
  }
  return Number.isFinite(bestY) ? bestY : fallbackY;
}

/**
 * Clones a real high-poly 3D optic from `optics.glb`, computes its exact bounds,
 * clamps its bottom flush onto `mountY` (sunken 2.5mm into rail), adds a dark-steel
 * QD clamp riser bridge so ZERO daylight can ever appear underneath, and mounts
 * the collimated holographic reticle directly at the optic's aperture anchor!
 */
function mountRealOptic(
  parent: THREE.Object3D,
  opticId: string,
  mountX: number,
  mountY: number,
  mountZ: number,
  scaleMult: number,
  isPistol: boolean,
  textures: TextureLibrary,
  riserY = 0
): { reticleY: number } {
  const assets = AssetManager.get();
  const nodeName =
    opticId === 'eotech_holo' ? 'HoloOptic' :
    opticId === 'aimpoint_t2' ? 'MicroOptic' :
    opticId === 'acog_4x' ? 'ScopeOptic' :
    opticId === 'sniper_8x' ? 'SniperOptic' : null;

  const retKind: 'holo' | 'dot' | 'acog' | 'sniper' =
    opticId === 'eotech_holo' ? 'holo' :
    opticId === 'aimpoint_t2' ? 'dot' :
    opticId === 'acog_4x' ? 'acog' : 'sniper';

  const anchorName =
    opticId === 'eotech_holo' ? 'HoloReticleAnchor' :
    opticId === 'aimpoint_t2' ? 'MicroReticleAnchor' :
    opticId === 'acog_4x' ? 'ScopeReticleAnchor' : 'SniperReticleAnchor';

  const targetLen =
    opticId === 'eotech_holo' ? (isPistol ? 0.064 : 0.092) * scaleMult :
    opticId === 'aimpoint_t2' ? (isPistol ? 0.064 : 0.074) * scaleMult :
    opticId === 'acog_4x' ? (isPistol ? 0.115 : 0.148) * scaleMult :
    (isPistol ? 0.185 : 0.255) * scaleMult;

  const seatY = mountY + riserY;

  const opticClone = nodeName ? assets.cloneOptic(nodeName) : null;
  if (opticClone) {
    // Wrap optic in holder to normalize real-world length and exact bottom seat
    const holder = new THREE.Group();
    opticClone.updateMatrixWorld(true);
    const rawBox = new THREE.Box3().setFromObject(opticClone);
    const rawSz = new THREE.Vector3();
    rawBox.getSize(rawSz);
    const lenAxis = Math.max(0.01, rawSz.z);
    const s = targetLen / lenAxis;
    opticClone.scale.setScalar(s);
    opticClone.updateMatrixWorld(true);

    // Ensure rich dark anodized gunmetal PBR shading on optic housing
    opticClone.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const orig = m.material as THREE.MeshStandardMaterial;
      if (orig?.isMeshStandardMaterial) {
        const cm = orig.clone();
        cm.envMapIntensity = 0.82;
        if (!cm.map) {
          cm.color = new THREE.Color(0x1a1e24);
          cm.normalMap = textures.gunmetal.normalMap;
          cm.normalScale = new THREE.Vector2(0.35, 0.35);
          cm.metalness = 0.82;
          cm.roughness = 0.34;
        }
        m.material = cm;
      }
    });

    const scaledBox = new THREE.Box3().setFromObject(opticClone);
    const scCenter = new THREE.Vector3();
    scaledBox.getCenter(scCenter);

    // Align optical bore centerline (anchor.x) — NOT bounding box center — so side turrets/battery knobs
    // never push the Aimpoint/EOTech aperture off-center from the player's eye!
    const anchorPre = opticClone.getObjectByName(anchorName);
    let boreCenterX = scCenter.x;
    if (anchorPre) {
      const prePos = new THREE.Vector3();
      anchorPre.getWorldPosition(prePos);
      if (Number.isFinite(prePos.x)) boreCenterX = prePos.x;
    }

    // Sink optic bottom 2.5mm cleanly INSIDE riser/rail top surface (ZERO floating daylight!)
    opticClone.position.set(
      mountX - boreCenterX,
      seatY - scaledBox.min.y - 0.0025,
      mountZ - scCenter.z
    );
    holder.add(opticClone);
    holder.updateMatrixWorld(true);

    // Dark-steel QD clamp / Unity-style machined riser bridging rail top <-> optic underside!
    const clampMat = new THREE.MeshStandardMaterial({ color: 0x121519, metalness: 0.85, roughness: 0.34 });
    const clampW = Math.max(0.018, rawSz.x * s * 0.72);
    const clampL = Math.max(0.028, targetLen * 0.68);
    if (riserY > 0.002) {
      const riserH = riserY + 0.006;
      const riserMesh = new THREE.Mesh(new THREE.BoxGeometry(clampW * 0.92, riserH, clampL), clampMat);
      riserMesh.position.set(mountX, mountY + riserH * 0.5 - 0.004, mountZ);
      holder.add(riserMesh);
      const railFoot = new THREE.Mesh(new THREE.BoxGeometry(clampW * 1.06, 0.006, clampL * 1.06), clampMat);
      railFoot.position.set(mountX, mountY - 0.001, mountZ);
      holder.add(railFoot);
    } else {
      const clampMesh = new THREE.Mesh(new THREE.BoxGeometry(clampW, 0.012, clampL), clampMat);
      clampMesh.position.set(mountX, mountY - 0.003, mountZ);
      holder.add(clampMesh);
    }

    // Place collimated reticle right at the optic's optical centerline
    let retY = seatY + (scaledBox.max.y - scaledBox.min.y) * 0.54;
    let retZ = mountZ + targetLen * 0.08;
    const anchor = opticClone.getObjectByName(anchorName);
    if (anchor) {
      const ap = new THREE.Vector3();
      anchor.getWorldPosition(ap);
      if (Number.isFinite(ap.y) && ap.y > seatY + 0.004) {
        retY = ap.y;
        retZ = mountZ + (opticId === 'sniper_8x' ? targetLen * 0.44 : opticId === 'acog_4x' ? targetLen * 0.42 : 0.002);
      }
    }
    const retSize =
      opticId === 'eotech_holo' ? (isPistol ? 0.019 : 0.025) * scaleMult :
      opticId === 'aimpoint_t2' ? (isPistol ? 0.015 : 0.020) * scaleMult :
      opticId === 'acog_4x' ? 0.022 * scaleMult : 0.028 * scaleMult;
    const retPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(retSize, retSize),
      new THREE.MeshBasicMaterial({
        map: makeReticleTexture(retKind),
        transparent: true,
        depthWrite: false,
        depthTest: true,
        color: new THREE.Color(retKind === 'sniper' ? 0xffffff : 0xff2f28).multiplyScalar(2.4),
      })
    );
    retPlane.position.set(mountX, retY, retZ);
    retPlane.renderOrder = 12;
    holder.add(retPlane);

    parent.add(holder);
    return { reticleY: retY };
  }

  return { reticleY: seatY + 0.028 };
}

function normalizeLegacyOrientation(group: THREE.Group, id: string): THREE.Box3 {
  group.updateMatrixWorld(true);
  // Compute tight bounds strictly from VISIBLE meshes (ignores hidden spare mags!)
  const visibleBox = (obj: THREE.Object3D): THREE.Box3 => {
    const b = new THREE.Box3();
    obj.traverseVisible((c) => {
      const m = c as THREE.Mesh;
      if (m.isMesh && m.geometry) {
        m.geometry.computeBoundingBox();
        if (m.geometry.boundingBox) {
          const mb = m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);
          b.union(mb);
        }
      }
    });
    return b.isEmpty() ? new THREE.Box3().setFromObject(obj) : b;
  };
  const box = visibleBox(group);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (id === 'bolt_action_rifle_7_62' || size.x > size.z * 1.4) {
    group.rotation.y = Math.PI / 2;
    group.updateMatrixWorld(true);
  } else {
    const muzzleBone = group.getObjectByName('Attach_Muzzle');
    if (muzzleBone) {
      const mPos = new THREE.Vector3();
      muzzleBone.getWorldPosition(mPos);
      const c = new THREE.Vector3();
      box.getCenter(c);
      if (mPos.z > c.z) {
        group.rotation.y = Math.PI;
        group.updateMatrixWorld(true);
      }
    }
  }
  const normBox = visibleBox(group);
  const center = new THREE.Vector3();
  normBox.getCenter(center);
  group.position.x -= center.x;
  group.position.z -= center.z;
  group.position.y += 0.052 - normBox.max.y;
  group.updateMatrixWorld(true);
  return visibleBox(group);
}

export function buildWeaponModel(
  def: WeaponDefinition,
  config: Partial<WeaponLoadoutConfig>,
  skinId: string,
  textures: TextureLibrary,
  includeArms = true
): BuiltWeaponModel {
  const assets = AssetManager.get();
  const skin = SKINS_BY_ID[skinId] ?? SKINS_BY_ID.matte_black;
  const skinTex = createSkinCanvasTexture(skin);
  const isPistol = def.archetype.startsWith('pistol');
  const mapEntry: FpMapEntry = FP_MAP[def.id] ?? { fpPos: [0, -0.058, 0], ironSightY: def.opticRailY + 0.025, adsZ: -0.30 };
  const opticId = config.optic ?? 'iron';
  const scopeType: 'none' | 'mildot' | 'pso1' | 'acog' =
    mapEntry.scopeType ??
    (opticId === 'sniper_8x' ? 'mildot' : opticId === 'acog_4x' ? 'acog' : 'none');

  const root = new THREE.Group();
  const gunGroup = new THREE.Group();
  const boltGroup = new THREE.Group();
  const magGroup = new THREE.Group();
  const pumpGroup = new THREE.Group();
  root.add(gunGroup);
  gunGroup.add(boltGroup);
  gunGroup.add(magGroup);
  gunGroup.add(pumpGroup);

  const muzzlePoint = new THREE.Object3D();
  const ejectPoint = new THREE.Object3D();
  let laserPoint: THREE.Object3D | null = null;
  let reticleOffsetY = def.opticRailY + 0.025;
  let isHighPolyFp = false;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x1d2128,
    normalMap: textures.gunmetal.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    metalness: 0.88,
    roughness: 0.30,
  });

  // ============ PATH A: HIGH-POLY GLOVED-HANDS FIRST-PERSON RIG (`fp/*.glb`) ============
  const fpRig = includeArms && mapEntry.fp ? assets.cloneFpWeapon(mapEntry.fp) : null;
  if (fpRig && mapEntry.fp) {
    isHighPolyFp = true;
    const fpScene = fpRig.scene;
    const fpRoot = fpScene.getObjectByName(`FP_${mapEntry.fp}`) ?? fpScene;
    const gunSub = fpRoot.getObjectByName(`Gun_${mapEntry.fp}`) ?? fpRoot;

    // Custom HQ pistol mounted inside gloved p226 FP hands (`mk23`, `mp9_auto`, `py357`, `deagle50`)
    let customMountedGun: THREE.Group | null = null;
    if (mapEntry.hqInFpHands) {
      const spec = mapEntry.hqInFpHands;
      const customClone = assets.cloneHqWeapon(spec.hqId);
      if (customClone) {
        if (gunSub && gunSub !== fpRoot) gunSub.visible = false;
        customClone.rotation.y = spec.rotY ?? Math.PI;
        customClone.scale.setScalar(spec.scale);
        customClone.position.set(spec.offset[0], spec.offset[1], spec.offset[2]);
        fpRoot.add(customClone);
        customMountedGun = customClone;
      }
    }

    // Bind real DJMaesen gloved arms textures cleanly onto FPArms mesh
    const armsBase = assets.armsTextures.get('arms_basecolor');
    const armsNor = assets.armsTextures.get('arms_normal');
    fpScene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const patched = mats.map((orig) => {
        const std = orig as THREE.MeshStandardMaterial;
        if (!std?.isMeshStandardMaterial) return orig;
        const cm = std.clone();
        const isArm = m.name.toLowerCase().includes('arm') || (cm.name || '').toLowerCase().includes('arm');
        if (isArm && armsBase) {
          cm.map = armsBase;
          if (armsNor) cm.normalMap = armsNor;
          cm.roughness = 0.82;
          cm.metalness = 0.04;
          cm.color = new THREE.Color(0x9a9c98);
        } else {
          // Preserve real high-poly gun PBR textures! Modulate only when custom skin active.
          cm.envMapIntensity = 0.85;
          if (skinId !== 'matte_black') {
            cm.color = skinTex ? new THREE.Color(0xffffff) : new THREE.Color(skin.primaryColor).lerp(new THREE.Color(0xffffff), 0.35);
            if (skinTex) cm.map = skinTex;
            cm.metalness = skin.metalness;
            cm.roughness = Math.max(0.24, skin.roughness);
          }
        }
        return cm;
      });
      m.material = Array.isArray(m.material) ? patched : patched[0];
    });

    // Fold/hide iron sights cleanly whenever an optic is mounted (never blocks sight picture!)
    if (opticId !== 'iron' && !mapEntry.integratedScope) {
      fpScene.traverse((o) => {
        if (/ironsight|rearsight|frontsight|buis|flip/i.test(o.name)) {
          o.visible = false;
        }
      });
      if (mapEntry.fp === 'scarl') {
        foldScarFlipUpSights(fpScene);
      }
    }

    // Fix inverted/hyperextended thumb bones baked into specific source FP GLB rigs.
    // GLTFLoader sanitizes dots out of node names (`Bone_L.020` -> `Bone_L020`), so match both.
    const findFpBone = (rawName: string): THREE.Object3D | undefined => {
      const sanitized = rawName.replace(/\./g, '');
      return fpScene.getObjectByName(sanitized) ?? fpScene.getObjectByName(rawName);
    };
    const thumbL20 = findFpBone('Bone_L.020');
    const thumbL21 = findFpBone('Bone_L.021');
    const thumbL22 = findFpBone('Bone_L.022');
    const thumbR21 = findFpBone('Bone_R.021');
    const thumbR22 = findFpBone('Bone_R.022');
    if (mapEntry.fp === 'm4a1' && thumbL20 && thumbL21 && thumbL22) {
      // m4a1.glb left thumb hyperextends straight up (+0.95 Y) & backward (+0.90 Z);
      // align to forward handguard rail pose matching ak47.glb / scarl.glb.
      thumbL20.quaternion.set(-0.37, 0.56, -0.28, 0.69).normalize();
      thumbL21.quaternion.set(0.01, -0.01, 0.10, 0.99).normalize();
      thumbL22.quaternion.set(0.0, 0.0, 0.07, 1.0).normalize();
    } else if (thumbL21 && thumbL21.quaternion.x < -0.2) {
      thumbL21.quaternion.set(0.01, -0.01, 0.10, 0.99).normalize();
      if (thumbL22) thumbL22.quaternion.set(0.0, 0.0, 0.07, 1.0).normalize();
    }
    if (mapEntry.fp === 'awm' && thumbR21 && thumbR22) {
      // awm.glb right thumb bends 120° backward (+1.00 Z toward camera);
      // wrap naturally across the chassis grip matching scarl.glb.
      thumbR21.quaternion.set(-0.56, 0.15, -0.19, 0.79).normalize();
      thumbR22.quaternion.set(-0.13, -0.05, 0.20, 0.97).normalize();
    }
    if (mapEntry.fp === 'p226' && thumbR21 && thumbR22) {
      // Keep right thumb slightly lower along the frame so rear sight & wider pistol slides stay 100% clear in ADS!
      thumbR21.quaternion.set(mapEntry.hqInFpHands ? -0.26 : -0.18, 0.04, -0.18, 0.95).normalize();
      thumbR22.quaternion.set(-0.24, -0.02, 0.16, 0.96).normalize();
    }

    // Per-weapon arms vertical seating (e.g. m24 hands float above stock unless lowered!)
    if (mapEntry.armsOffsetY) {
      const fpRigNode = fpScene.getObjectByName('FPRig');
      if (fpRigNode) {
        fpRigNode.position.y += mapEntry.armsOffsetY;
      }
    }

    // Scale from FP_K = 2x space -> true 1:1 meters (0.5)!
    fpScene.scale.setScalar(0.5);
    // Per-weapon calibrated position so hands, stock & barrel sit comfortably in foreground!
    const [fpX, fpY, fpZ] = mapEntry.fpPos;
    fpScene.position.set(fpX, fpY, fpZ);
    gunGroup.add(fpScene);
    gunGroup.updateMatrixWorld(true);

    // Measure actual muzzle & ejection sockets inside scaled rig
    if (customMountedGun) {
      const cb = new THREE.Box3().setFromObject(customMountedGun);
      const csz = new THREE.Vector3();
      cb.getSize(csz);
      muzzlePoint.position.set(0, cb.max.y - csz.y * 0.22, cb.min.z);
      ejectPoint.position.set(0.022, cb.max.y - csz.y * 0.14, cb.min.z + csz.z * 0.56);
    } else {
      const mzNode = fpScene.getObjectByName('MuzzleSocket') ?? fpScene.getObjectByName('MuzzleDeviceTip');
      if (mzNode) {
        const mp = new THREE.Vector3();
        mzNode.getWorldPosition(mp);
        muzzlePoint.position.copy(mp);
      } else {
        muzzlePoint.position.set(0, 0.0, -0.45);
      }
      const ejNode = fpScene.getObjectByName('EjectionPort');
      if (ejNode) {
        const ep = new THREE.Vector3();
        ejNode.getWorldPosition(ep);
        ejectPoint.position.copy(ep);
      } else {
        ejectPoint.position.set(0.03, 0.01, -0.05);
      }
    }

    // Mount real high-poly 3D optic flush onto measured receiver rail (unless rifle has integrated sniper scope!)
    let adsZ = mapEntry.adsZ;
    if (opticId !== 'iron' && !mapEntry.integratedScope) {
      if (customMountedGun) {
        const cb = new THREE.Box3().setFromObject(customMountedGun);
        const csz = new THREE.Vector3();
        cb.getSize(csz);
        const zLocal = cb.min.z + csz.z * (mapEntry.hqInFpHands?.railZFrac ?? 0.58);
        const railY = raycastRailTopY([customMountedGun], 0, zLocal, cb.max.y - 0.004, cb.max.y + 0.12);
        const riserY = Math.max(0.003, (cb.max.y - railY) + 0.002);
        const { reticleY } = mountRealOptic(gunGroup, opticId, 0, railY, zLocal, 0.92, isPistol, textures, riserY);
        reticleOffsetY = reticleY;
        if (opticId === 'eotech_holo' || opticId === 'aimpoint_t2') adsZ = mapEntry.adsZ + 0.045;
      } else if (mapEntry.railTop !== undefined) {
        const railY = mapEntry.railTop * 0.5 + fpY;
        const zLocal = (mapEntry.railZ?.[opticId] ?? 0.04) * 0.5 + fpZ;
        // Add Picatinny bridge for AK/MP5/Shotgun receivers without flat-top rail
        if (mapEntry.railSection) {
          addPicatinnyRailBridge(
            gunGroup,
            0,
            railY,
            mapEntry.railSection[0] * 0.5 + fpZ,
            mapEntry.railSection[1] * 0.5 + fpZ,
            0.022
          );
        }
        const riserY =
          opticId === 'aimpoint_t2' ? (mapEntry.opticRiserY ?? 0) :
          opticId === 'eotech_holo' ? (mapEntry.holoRiserY ?? 0) : 0;
        const { reticleY } = mountRealOptic(gunGroup, opticId, 0, railY, zLocal, 0.92, isPistol, textures, riserY);
        reticleOffsetY = reticleY;
        if (isPistol && (opticId === 'eotech_holo' || opticId === 'aimpoint_t2')) adsZ = mapEntry.adsZ + 0.045;
        else if (opticId === 'acog_4x') adsZ = mapEntry.adsZ + 0.03;
      }
    } else if (customMountedGun) {
      const cb = new THREE.Box3().setFromObject(customMountedGun);
      reticleOffsetY = Math.max(mapEntry.ironSightY, cb.max.y + 0.004);
    } else {
      reticleOffsetY = mapEntry.ironSightY;
    }

    // Muzzle attachment (Suppressor / Compensator — skip duplicate can if pistol already integrates one!)
    if (config.muzzle === 'suppressor' && !mapEntry.hqInFpHands?.hasIntegratedSuppressor) {
      const supLen = isPistol ? 0.13 : 0.16;
      addCyl(gunGroup, isPistol ? 0.014 : 0.018, isPistol ? 0.014 : 0.018, supLen, muzzlePoint.position.x, muzzlePoint.position.y, muzzlePoint.position.z - supLen * 0.45, steelMat, 18);
      muzzlePoint.position.z -= supLen * 0.85;
    } else if (config.muzzle === 'compensator' && !mapEntry.hqInFpHands?.hasIntegratedSuppressor) {
      const comp = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.048), steelMat);
      comp.position.set(muzzlePoint.position.x, muzzlePoint.position.y, muzzlePoint.position.z - 0.016);
      gunGroup.add(comp);
      muzzlePoint.position.z -= 0.036;
    }

    // Detailed multi-part PEQ-15 tactical laser on 3 o'clock forward rail (100% clear of optic window!)
    if ((config.underbarrel ?? 'none') === 'peq15_laser') {
      const lx = isPistol ? 0.0 : 0.032;
      const ly = isPistol ? muzzlePoint.position.y - 0.032 : muzzlePoint.position.y + 0.014;
      const lz = isPistol ? muzzlePoint.position.z + 0.06 : muzzlePoint.position.z + 0.19;
      const peqGrp = new THREE.Group();
      peqGrp.position.set(lx, ly, lz);
      const tanMat = new THREE.MeshStandardMaterial({ color: 0x4b4132, roughness: 0.78, metalness: 0.12 });
      const darkMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.38, metalness: 0.80 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.019, 0.014, 0.062), tanMat);
      peqGrp.add(body);
      const topRidge = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.005, 0.044), tanMat);
      topRidge.position.set(0, 0.0085, 0.003);
      peqGrp.add(topRidge);
      const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, 0.026), darkMat);
      clamp.position.set(-0.005, -0.005, 0);
      peqGrp.add(clamp);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.005, 10), darkMat);
      dial.position.set(0.004, 0.012, 0.014);
      peqGrp.add(dial);
      const lensRing = new THREE.Mesh(new THREE.CylinderGeometry(0.0048, 0.0048, 0.008, 12), darkMat);
      lensRing.rotation.x = Math.PI / 2;
      lensRing.position.set(0.003, 0.001, -0.032);
      peqGrp.add(lensRing);
      const em = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0032, 0.004, 10),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(0x30ff65).multiplyScalar(2.6) })
      );
      em.rotation.x = Math.PI / 2;
      em.position.set(0.003, 0.001, -0.036);
      peqGrp.add(em);
      gunGroup.add(peqGrp);
      laserPoint = new THREE.Object3D();
      laserPoint.position.set(lx + 0.003, ly + 0.001, lz - 0.038);
      gunGroup.add(laserPoint);
    }

    // Avoid unused variable warning
    void gunSub;
    gunGroup.add(muzzlePoint);
    gunGroup.add(ejectPoint);

    return {
      root, gunGroup, boltGroup, magGroup, pumpGroup,
      muzzlePoint, ejectPoint, laserPoint, reticleOffsetY, adsZ, scopeType, isHighPolyFp,
    };
  }

  // ============ PATH B: HIGH-POLY PBR `fp/*.glb` GUN SUBTREE -> `weapons_hq/*.glb` -> LEGACY GLB ============
  const fpGunClone = mapEntry.fp && !mapEntry.hqInFpHands ? assets.cloneFpGunOnly(mapEntry.fp) : null;
  const hqClone = !fpGunClone && mapEntry.hq ? assets.cloneHqWeapon(mapEntry.hq) : null;
  if (hqClone && mapEntry.hqInFpHands) {
    hqClone.rotation.y = mapEntry.hqInFpHands.rotY ?? Math.PI;
  }
  const legacyClone = !fpGunClone && !hqClone ? assets.cloneWeapon(def.id) : null;
  const model = fpGunClone ?? hqClone ?? legacyClone;

  if (model) {
    if (fpGunClone) {
      // Hide spare reload magazines, loose shells & unused suppressor parts on workbench weapons
      fpGunClone.traverse((o) => {
        if (/spare|reserve|loose|shell/i.test(o.name)) {
          o.visible = false;
        }
        if (config.muzzle !== 'suppressor' && /suppressor/i.test(o.name)) {
          o.visible = false;
        }
      });
      // Preserve ALL real embedded PBR maps (albedo, normal, roughness, metalness)!
      fpGunClone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const patched = mats.map((orig) => {
          const std = orig as THREE.MeshStandardMaterial;
          if (!std?.isMeshStandardMaterial) return orig;
          const cm = std.clone();
          cm.envMapIntensity = 0.95;
          const nm = (cm.name || '').toLowerCase();
          const isGlass = nm.includes('glass');
          if (skinId !== 'matte_black' && !isGlass) {
            cm.color = skinTex ? new THREE.Color(0xffffff) : new THREE.Color(skin.primaryColor).lerp(new THREE.Color(0xffffff), 0.35);
            if (skinTex) cm.map = skinTex;
            cm.metalness = skin.metalness;
            cm.roughness = Math.max(0.24, skin.roughness);
          } else if (!isGlass) {
            // Subtle FDE depth contrast on SCAR-L so it never reads pastel-yellow under studio key light
            if (def.id === 'scarh') {
              cm.color = (cm.color ?? new THREE.Color(0xffffff)).clone().multiplyScalar(0.86);
            }
          }
          return cm;
        });
        m.material = Array.isArray(m.material) ? patched : patched[0];
      });
    } else if (hqClone) {
      // Hide detached spare reload magazines & unused suppressor/muzzle parts on workbench weapons!
      hqClone.traverse((o) => {
        if (/spare|reserve|loose|shell/i.test(o.name)) {
          o.visible = false;
        }
        if (config.muzzle !== 'suppressor' && /suppressor/i.test(o.name)) {
          o.visible = false;
        }
        // Fix AWM.glb's reloadable Magazine node resting detached below the receiver magwell!
        if (mapEntry.hq === 'awm' && o.name === 'Magazine') {
          o.position.set(0, 0.025, -0.44);
        }
      });
      // Preserve authentic high-poly PBR textures on m4a1/ak47; enrich dark gunmetal steel on untextured parts!
      hqClone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const remapped = mats.map((orig) => {
          const std = orig as THREE.MeshStandardMaterial;
          if (!std?.isMeshStandardMaterial) return orig;
          const cm = std.clone();
          cm.envMapIntensity = 0.90;
          if (!cm.map && skinId === 'matte_black') {
            const nm = (cm.name || '').toLowerCase();
            // Authentic multi-material two-tone PBR using REAL glTF material names!
            let normalSc = 0.45;
            if (mapEntry.hq === 'scarl') {
              if (nm === 'primary') {
                // FN FDE tan receiver/stock (matte bead-blasted anodized/polymer, NEVER buttercream yellow!)
                cm.color = new THREE.Color(0x554732);
                cm.metalness = 0.14;
                cm.roughness = 0.58;
                normalSc = 0.85;
              } else if (nm === 'highlight') {
                cm.color = new THREE.Color(0x2e343e);
                cm.metalness = 0.88;
                cm.roughness = 0.28;
              } else {
                // Secondary: dark blued steel barrel, rails, flash hider, magazine
                cm.color = new THREE.Color(0x1f252e);
                cm.metalness = 0.84;
                cm.roughness = 0.34;
              }
            } else if (mapEntry.hq === 'awm') {
              if (nm === 'glass') {
                cm.color = new THREE.Color(0x122638);
                cm.metalness = 0.90;
                cm.roughness = 0.06;
              } else if (nm === 'grey' || nm === 'lightmetal') {
                // Classic AI AWM olive-drab green chassis panels ONLY!
                cm.color = new THREE.Color(0x2c3726);
                cm.metalness = 0.10;
                cm.roughness = 0.68;
                normalSc = 0.72;
              } else {
                // Barrel, action, bolt, magazine, bipod, scope tube & rings -> dark blued steel!
                cm.color = new THREE.Color(0x252b34);
                cm.metalness = 0.84;
                cm.roughness = 0.34;
              }
            } else {
              cm.color = new THREE.Color(nm.includes('highlight') || nm.includes('light') ? 0x454c57 : nm.includes('wood') ? 0x5c3a24 : 0x262b34);
              cm.metalness = nm.includes('wood') || nm.includes('grip') ? 0.14 : 0.78;
              cm.roughness = nm.includes('wood') || nm.includes('grip') ? 0.68 : 0.38;
            }
            if (nm !== 'glass') {
              cm.normalMap = textures.gunmetal.normalMap;
              cm.normalScale = new THREE.Vector2(normalSc, normalSc);
              cm.roughnessMap = textures.gunmetal.roughnessMap;
            }
          } else if (skinId !== 'matte_black') {
            cm.color = skinTex ? new THREE.Color(0xffffff) : new THREE.Color(skin.primaryColor);
            if (skinTex) cm.map = skinTex;
            cm.metalness = skin.metalness;
            cm.roughness = Math.max(0.22, skin.roughness);
          }
          return cm;
        });
        m.material = Array.isArray(m.material) ? remapped : remapped[0];
      });
    } else if (legacyClone) {
      // Tailored high-contrast PBR materials per legacy weapon (`deagle50`, `mp7a2`, `vector45`, `m249`)!
      legacyClone.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.castShadow = true;
        m.receiveShadow = true;
        const partName = (m.name ?? '').toLowerCase();
        const remapOne = (orig: THREE.Material): THREE.MeshStandardMaterial => {
          const origStd = orig as THREE.MeshStandardMaterial;
          const mName = (origStd?.name ?? '').toLowerCase();
          let colHex = 0x1b1f26;
          let metalness = 0.78;
          let roughness = 0.36;
          let normScale = 0.55;
          if (skinId === 'matte_black') {
            if (mName.includes('brass')) {
              colHex = 0xc29b38; metalness = 0.92; roughness = 0.24;
            } else if (def.id === 'deagle50') {
              if (partName.includes('slide') || mName.includes('grey_light') || mName.includes('white') || mName.includes('grey_dark')) {
                colHex = 0x8e96a0; metalness = 0.92; roughness = 0.22; normScale = 0.65;
              } else if (mName.includes('brown') || partName.includes('body') || partName.includes('mag')) {
                colHex = 0x1b1f25; metalness = 0.08; roughness = 0.80; normScale = 0.72;
              } else {
                colHex = 0x767e88; metalness = 0.90; roughness = 0.26; normScale = 0.60;
              }
            } else if (def.id === 'mp7a2') {
              if (partName.includes('body') || mName.includes('grey_dark') || mName.includes('brown')) {
                colHex = 0x262c34; metalness = 0.14; roughness = 0.68; normScale = 0.65;
              } else {
                colHex = 0x1b2028; metalness = 0.86; roughness = 0.30; normScale = 0.50;
              }
            } else if (def.id === 'vector45') {
              if (partName.includes('body') || mName.includes('grey_light') || mName.includes('grey_dark') || mName.includes('white')) {
                colHex = 0x2c323b; metalness = 0.12; roughness = 0.70; normScale = 0.68;
              } else {
                colHex = 0x191d24; metalness = 0.86; roughness = 0.30; normScale = 0.52;
              }
            } else if (def.id === 'm249') {
              if (partName.includes('mag') || mName.includes('brown') || mName.includes('bole')) {
                colHex = 0x343e2d; metalness = 0.10; roughness = 0.76; normScale = 0.70;
              } else {
                colHex = 0x242a32; metalness = 0.84; roughness = 0.34; normScale = 0.58;
              }
            } else if (mName.includes('brown') || mName.includes('chestnut') || mName.includes('bole')) {
              colHex = 0x4b3a2d; metalness = 0.12; roughness = 0.74;
            } else if (mName.includes('red')) {
              colHex = 0x7c2d25; metalness = 0.35; roughness = 0.56;
            } else if (mName.includes('grey_light')) {
              colHex = 0x2a3038; metalness = 0.78; roughness = 0.36;
            } else if (mName.includes('grey_dark')) {
              colHex = 0x20252c; metalness = 0.78; roughness = 0.36;
            }
          }
          return new THREE.MeshStandardMaterial({
            color: skinId === 'matte_black' ? new THREE.Color(colHex) : (skinTex ? 0xffffff : new THREE.Color(skin.primaryColor)),
            map: skinId === 'matte_black' ? undefined : (skinTex ?? origStd?.map ?? undefined),
            normalMap: textures.gunmetal.normalMap,
            normalScale: new THREE.Vector2(normScale, normScale),
            roughnessMap: textures.gunmetal.roughnessMap,
            metalness: skinId === 'matte_black' ? metalness : skin.metalness,
            roughness: skinId === 'matte_black' ? roughness : Math.max(0.22, skin.roughness),
            envMapIntensity: 0.92,
          });
        };
        m.material = Array.isArray(m.material) ? m.material.map(remapOne) : remapOne(m.material);
      });
    }

    // Hide flip-up iron sights when an optic is fitted
    if (opticId !== 'iron' && !mapEntry.integratedScope) {
      model.traverse((o) => {
        if (/ironsight|rearsight|frontsight|buis|flip/i.test(o.name)) {
          if ((o as THREE.Bone).isBone) {
            o.scale.set(0.0001, 0.0001, 0.0001);
            o.position.y -= 0.06;
          } else {
            o.visible = false;
          }
        }
      });
      if (def.id === 'scarh') {
        foldScarFlipUpSights(model);
      }
    }

    const box = normalizeLegacyOrientation(model, def.id);
    gunGroup.add(model);
    gunGroup.updateMatrixWorld(true);

    // Add sleek 3D top Picatinny rail teeth on Benelli M4 & legacy flat-kit tactical weapons
    if (def.id === 'benellim4' || def.id === 'mp7a2' || def.id === 'vector45' || def.id === 'm249') {
      const wSzR = new THREE.Vector3();
      box.getSize(wSzR);
      const rSpanZ = def.id === 'mp7a2' ? wSzR.z * 0.48 : def.id === 'vector45' ? wSzR.z * 0.42 : def.id === 'm249' ? wSzR.z * 0.30 : wSzR.z * 0.24;
      const rCenterZ = def.id === 'benellim4' ? -wSzR.z * 0.06 : def.id === 'm249' ? wSzR.z * 0.04 : 0;
      const railY = raycastRailTopY([model], 0, rCenterZ, box.max.y - 0.02, box.max.y + 0.16);
      addPicatinnyRailBridge(gunGroup, 0, railY + 0.004, rCenterZ - rSpanZ * 0.5, rCenterZ + rSpanZ * 0.5, 0.022);
    }

    // Measure muzzle & Attach_Scope exact bone position (ZERO guessing!)
    const mzBone = model.getObjectByName('MuzzleSocket') ?? model.getObjectByName('MuzzleDeviceTip') ?? model.getObjectByName('Attach_Muzzle');
    if (mzBone) {
      const mp = new THREE.Vector3();
      mzBone.getWorldPosition(mp);
      muzzlePoint.position.copy(mp);
    } else {
      muzzlePoint.position.set(0, box.max.y - (isPistol ? 0.025 : 0.055), box.min.z);
    }

    // Mount real high-poly optic RAYCAST-CLAMPED flush onto the receiver top!
    if (opticId !== 'iron' && !mapEntry.integratedScope) {
      let mountX = 0;
      let mountZ = isPistol ? 0.0 : -0.02;
      let fallbackY = box.max.y - 0.015;
      const scopeBone = model.getObjectByName('OpticRailContact') ?? model.getObjectByName('Attach_Scope');
      if (scopeBone) {
        const sp = new THREE.Vector3();
        scopeBone.getWorldPosition(sp);
        mountX = sp.x;
        mountZ = sp.z;
        fallbackY = sp.y;
      } else if (fpGunClone && mapEntry.railZ?.[opticId] !== undefined) {
        // Transform authored fp railZ offset into normalized gunGroup space
        mountZ = mapEntry.railZ[opticId] + model.position.z;
        if (mapEntry.railTop !== undefined) {
          fallbackY = mapEntry.railTop + model.position.y;
        }
      }
      // Raycast straight down onto actual receiver triangles so optic CANNOT float!
      const wSz = new THREE.Vector3();
      box.getSize(wSz);
      if (mapEntry.hqInFpHands) {
        mountZ = box.min.z + wSz.z * (mapEntry.hqInFpHands.railZFrac ?? 0.58);
      }
      const refWeaponLen = isPistol ? 0.24 : 0.86;
      const opticScaleMult = Math.max(0.95, Math.min(2.25, wSz.z / refWeaponLen));
      const exactTopY = raycastRailTopY([model], mountX, mountZ, fallbackY, box.max.y + 0.16);
      // Add dark-steel Picatinny/B-13 side-rail bridge on AK-105 / MP5 / Shotgun so zero daylight shows under optic!
      if (def.id === 'ak105' || def.id === 'mp5a5' || def.id === 'm870' || def.id === 'benellim4') {
        addPicatinnyRailBridge(gunGroup, mountX, exactTopY + 0.002, mountZ - 0.12, mountZ + 0.12, 0.036);
      }
      const rawRiser =
        opticId === 'aimpoint_t2' ? (mapEntry.opticRiserY ?? 0) :
        opticId === 'eotech_holo' ? (mapEntry.holoRiserY ?? 0) : 0;
      const wbRiserY = rawRiser ? rawRiser * opticScaleMult * 1.15 : 0;
      const { reticleY } = mountRealOptic(gunGroup, opticId, mountX, exactTopY, mountZ, opticScaleMult, isPistol, textures, wbRiserY);
      reticleOffsetY = reticleY;
    } else {
      reticleOffsetY = box.max.y + 0.008;
    }

    // Muzzle suppressor / compensator (overlapped collar guarantees ZERO gap from barrel tip!)
    if (config.muzzle === 'suppressor' && !mapEntry.hqInFpHands?.hasIntegratedSuppressor) {
      const supLen = isPistol ? 0.13 : 0.165;
      const collar = addCyl(gunGroup, isPistol ? 0.012 : 0.0155, isPistol ? 0.012 : 0.0155, 0.036, muzzlePoint.position.x, muzzlePoint.position.y, muzzlePoint.position.z - 0.004, steelMat, 16);
      void collar;
      addCyl(gunGroup, isPistol ? 0.014 : 0.0185, isPistol ? 0.014 : 0.0185, supLen, muzzlePoint.position.x, muzzlePoint.position.y, muzzlePoint.position.z - supLen * 0.34, steelMat, 16);
      muzzlePoint.position.z -= supLen * 0.80;
    } else if (config.muzzle === 'compensator' && !mapEntry.hqInFpHands?.hasIntegratedSuppressor) {
      const comp = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.024, 0.055), steelMat);
      comp.position.set(muzzlePoint.position.x, muzzlePoint.position.y, muzzlePoint.position.z - 0.018);
      gunGroup.add(comp);
      muzzlePoint.position.z -= 0.04;
    }

    // Grounded PEQ-15 on workbench/legacy rifles — clamped cleanly onto handguard rail (NEVER floating above barrel!)
    if ((config.underbarrel ?? 'none') === 'peq15_laser') {
      const lx = isPistol ? 0.0 : 0.028;
      const lz = isPistol ? muzzlePoint.position.z + 0.06 : box.min.z * 0.28;
      const railHitY = isPistol
        ? muzzlePoint.position.y - 0.03
        : raycastRailTopY([model], 0, lz, box.max.y - 0.045, box.max.y + 0.12);
      const peq = new THREE.Mesh(
        new THREE.BoxGeometry(0.022, 0.018, 0.066),
        new THREE.MeshStandardMaterial({ color: 0x4b4132, roughness: 0.78, metalness: 0.14 })
      );
      peq.position.set(lx, isPistol ? railHitY : railHitY + 0.005, lz);
      gunGroup.add(peq);
      laserPoint = new THREE.Object3D();
      laserPoint.position.set(lx, isPistol ? railHitY : railHitY + 0.005, lz - 0.035);
      gunGroup.add(laserPoint);
    }
  }

  ejectPoint.position.set(def.ejectOffset[0], def.ejectOffset[1], def.ejectOffset[2]);
  gunGroup.add(muzzlePoint);
  gunGroup.add(ejectPoint);

  return {
    root, gunGroup, boltGroup, magGroup, pumpGroup,
    muzzlePoint, ejectPoint, laserPoint, reticleOffsetY, adsZ: -0.34, scopeType, isHighPolyFp,
  };
}
