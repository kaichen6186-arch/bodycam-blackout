import * as THREE from 'three';
import { clamp, tileableFbm } from '../core/MathUtils';

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap?: THREE.Texture;
  metalnessMap?: THREE.Texture;
}

export interface TextureLibrary {
  concreteWall: PBRTextureSet;
  concreteFloor: PBRTextureSet;
  wetAsphalt: PBRTextureSet;
  weatheredBrick: PBRTextureSet;
  rustedSteel: PBRTextureSet;
  containerBlue: PBRTextureSet;
  containerRed: PBRTextureSet;
  containerOlive: PBRTextureSet;
  woodCrate: PBRTextureSet;
  gunmetal: PBRTextureSet;
  polymerGrip: PBRTextureSet;
  tacticalFabricOlive: PBRTextureSet;
  tacticalFabricDark: PBRTextureSet;
  zombieFlesh: PBRTextureSet;
  corrugated?: PBRTextureSet;
  concreteInterior?: PBRTextureSet;
  metalGrate?: PBRTextureSet;
  debris?: PBRTextureSet;
  hazardStripe: THREE.CanvasTexture;
  bulletHoleDecal: THREE.CanvasTexture;
  bloodDecal: THREE.CanvasTexture;
  puddleAlpha: THREE.CanvasTexture;
  flashlightCookie: THREE.CanvasTexture;
  dustSprite: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  muzzleFlashSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function finalizeTexture(canvas: HTMLCanvasElement, isColor: boolean, anisotropy: number, repeat = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

function heightToNormalCanvas(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))) * strength;
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1))) * strength;
      const inv = 1.0 / Math.sqrt(dx * dx + dy * dy + 1.0);
      const i = (y * size + x) * 4;
      d[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function buildPBR(
  size: number,
  anisotropy: number,
  normalStrength: number,
  pixelFn: (u: number, v: number) => [number, number, number, number, number]
): PBRTextureSet {
  const [cA, ctxA] = makeCanvas(size);
  const [cR, ctxR] = makeCanvas(size);
  const imgA = ctxA.createImageData(size, size);
  const imgR = ctxR.createImageData(size, size);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const [r, g, b, h, rough] = pixelFn(x / size, v);
      const idx = y * size + x;
      const i4 = idx * 4;
      imgA.data[i4] = clamp(Math.round(r), 0, 255);
      imgA.data[i4 + 1] = clamp(Math.round(g), 0, 255);
      imgA.data[i4 + 2] = clamp(Math.round(b), 0, 255);
      imgA.data[i4 + 3] = 255;
      const rv = clamp(Math.round(rough * 255), 0, 255);
      imgR.data[i4] = rv;
      imgR.data[i4 + 1] = rv;
      imgR.data[i4 + 2] = rv;
      imgR.data[i4 + 3] = 255;
      height[idx] = h;
    }
  }
  ctxA.putImageData(imgA, 0, 0);
  ctxR.putImageData(imgR, 0, 0);
  return {
    map: finalizeTexture(cA, true, anisotropy, true),
    normalMap: finalizeTexture(heightToNormalCanvas(height, size, normalStrength), false, anisotropy, true),
    roughnessMap: finalizeTexture(cR, false, anisotropy, true),
  };
}

function makeSimpleFallback(anisotropy: number, rgb: [number, number, number], rough: number, nStr = 1.2): PBRTextureSet {
  return buildPBR(128, anisotropy, nStr, (u, v) => {
    const n = tileableFbm(u, v, 8, 3, 17);
    const s = 0.85 + n * 0.3;
    return [rgb[0] * s, rgb[1] * s, rgb[2] * s, n, clamp(rough + (n - 0.5) * 0.12, 0.1, 0.98)];
  });
}

function makeContainer(anisotropy: number, baseRGB: [number, number, number], seed: number): PBRTextureSet {
  return buildPBR(256, anisotropy, 2.8, (u, v) => {
    const rib = Math.sin(u * Math.PI * 2 * 14);
    const wear = tileableFbm(u, v, 6, 3, seed);
    const rust = clamp((wear - 0.62) * 3.0, 0, 1);
    const shade = 0.86 + rib * 0.14 - (wear - 0.5) * 0.14;
    return [
      baseRGB[0] * shade * (1 - rust) + 105 * rust,
      baseRGB[1] * shade * (1 - rust) + 56 * rust,
      baseRGB[2] * shade * (1 - rust) + 32 * rust,
      0.5 + rib * 0.36,
      clamp(0.46 + rust * 0.4, 0.28, 0.95),
    ];
  });
}

function makePolymerGrip(anisotropy: number): PBRTextureSet {
  return buildPBR(128, anisotropy, 1.4, (u, v) => {
    const n = tileableFbm(u, v, 32, 2, 701);
    const lum = 34 + (n - 0.5) * 14;
    return [lum, lum + 1, lum + 2, n, clamp(0.76 + (n - 0.5) * 0.1, 0.6, 0.92)];
  });
}

function makeTacticalFabric(anisotropy: number, baseRGB: [number, number, number], seed: number): PBRTextureSet {
  return buildPBR(128, anisotropy, 0.5, (u, v) => {
    const w = (Math.sin(u * Math.PI * 2 * 16) > 0 ? 1 : 0) ^ (Math.sin(v * Math.PI * 2 * 16) > 0 ? 1 : 0);
    const camo = tileableFbm(u, v, 4, 3, seed);
    const shade = 0.86 + camo * 0.28 + (w ? 0.03 : -0.02);
    return [baseRGB[0] * shade, baseRGB[1] * shade, baseRGB[2] * shade, 0.5 + camo * 0.1, 0.9];
  });
}

function makeHazardStripe(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#b88d1e';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillStyle = '#1b1d20';
  for (let i = -256; i < 512; i += 48) {
    ctx.beginPath();
    ctx.moveTo(i, 0); ctx.lineTo(i + 24, 0); ctx.lineTo(i - 232, 256); ctx.lineTo(i - 256, 256); ctx.closePath();
    ctx.fill();
  }
  return finalizeTexture(c, true, anisotropy, true);
}

function makeBulletHoleDecal(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 48);
  grad.addColorStop(0, 'rgba(8,8,8,0.98)');
  grad.addColorStop(0.24, 'rgba(26,24,22,0.92)');
  grad.addColorStop(0.45, 'rgba(130,126,120,0.65)');
  grad.addColorStop(0.72, 'rgba(85,82,78,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(c, true, anisotropy, false);
}

function makeBloodDecal(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + Math.sin(i * 4.7) * 0.5;
    const dist = i < 4 ? Math.random() * 14 : 12 + Math.random() * 32;
    const rad = i < 4 ? 14 + Math.random() * 16 : 4 + Math.random() * 10;
    const x = 64 + Math.cos(a) * dist;
    const y = 64 + Math.sin(a) * dist;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(92, 6, 8, 0.92)');
    g.addColorStop(0.65, 'rgba(64, 4, 6, 0.72)');
    g.addColorStop(1, 'rgba(40, 2, 4, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.fill();
  }
  return finalizeTexture(c, true, anisotropy, false);
}

function makePuddleAlpha(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 256);
  // Organic multi-lobe puddle silhouette (never a sharp rectangle!)
  const lobes: Array<[number, number, number]> = [
    [128, 128, 92], [86, 118, 62], [172, 136, 58], [134, 82, 54], [116, 174, 52],
  ];
  for (const [lx, ly, r] of lobes) {
    const g = ctx.createRadialGradient(lx, ly, r * 0.15, lx, ly, r);
    g.addColorStop(0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.62, 'rgba(215,215,215,0.82)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(lx, ly, r, 0, Math.PI * 2); ctx.fill();
  }
  return finalizeTexture(c, false, anisotropy, false);
}

function makeFlashlightCookie(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 256, 256);
  const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 118);
  g.addColorStop(0.0, '#fff7e8');
  g.addColorStop(0.11, '#f4f6ff');
  g.addColorStop(0.32, '#8b9eb8');
  g.addColorStop(0.65, '#2b3544');
  g.addColorStop(0.88, '#0c1016');
  g.addColorStop(1.0, '#000000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  return finalizeTexture(c, true, anisotropy, false);
}

function makeSoftSprite(anisotropy: number, color: string, innerAlpha: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, `rgba(${color},${innerAlpha})`);
  g.addColorStop(0.35, `rgba(${color},${innerAlpha * 0.52})`);
  g.addColorStop(0.7, `rgba(${color},${innerAlpha * 0.14})`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finalizeTexture(c, true, anisotropy, false);
}

function makeMuzzleFlashSprite(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256);
  const g = ctx.createRadialGradient(128, 128, 4, 128, 128, 120);
  g.addColorStop(0, 'rgba(255, 252, 220, 1.0)');
  g.addColorStop(0.22, 'rgba(255, 198, 92, 0.92)');
  g.addColorStop(0.55, 'rgba(255, 118, 28, 0.35)');
  g.addColorStop(1, 'rgba(255, 60, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.save();
  ctx.translate(128, 128);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    const sg = ctx.createLinearGradient(0, -14, 0, 118);
    sg.addColorStop(0, 'rgba(255, 245, 190, 0.95)');
    sg.addColorStop(0.45, 'rgba(255, 165, 50, 0.55)');
    sg.addColorStop(1, 'rgba(255, 90, 10, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(0, 116); ctx.lineTo(14, 0); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  return finalizeTexture(c, true, anisotropy, false);
}

let cachedLibrary: TextureLibrary | null = null;

export function getTextureLibrary(maxAnisotropy = 8): TextureLibrary {
  if (cachedLibrary) return cachedLibrary;
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  cachedLibrary = {
    concreteWall: makeSimpleFallback(aniso, [118, 116, 112], 0.88),
    concreteFloor: makeSimpleFallback(aniso, [86, 86, 84], 0.84),
    wetAsphalt: makeSimpleFallback(aniso, [48, 50, 54], 0.72),
    weatheredBrick: makeSimpleFallback(aniso, [115, 66, 52], 0.86),
    rustedSteel: makeSimpleFallback(aniso, [96, 62, 46], 0.58),
    containerBlue: makeContainer(aniso, [48, 76, 106], 431),
    containerRed: makeContainer(aniso, [116, 44, 38], 449),
    containerOlive: makeContainer(aniso, [70, 80, 56], 467),
    woodCrate: makeSimpleFallback(aniso, [120, 92, 64], 0.78),
    gunmetal: makeSimpleFallback(aniso, [46, 49, 54], 0.34, 0.9),
    polymerGrip: makePolymerGrip(aniso),
    tacticalFabricOlive: makeTacticalFabric(aniso, [76, 82, 62], 733),
    tacticalFabricDark: makeTacticalFabric(aniso, [42, 46, 52], 751),
    zombieFlesh: makeSimpleFallback(aniso, [96, 102, 88], 0.75),
    hazardStripe: makeHazardStripe(aniso),
    bulletHoleDecal: makeBulletHoleDecal(aniso),
    bloodDecal: makeBloodDecal(aniso),
    puddleAlpha: makePuddleAlpha(aniso),
    flashlightCookie: makeFlashlightCookie(aniso),
    dustSprite: makeSoftSprite(aniso, '220,224,230', 0.42),
    smokeSprite: makeSoftSprite(aniso, '150,154,160', 0.56),
    muzzleFlashSprite: makeMuzzleFlashSprite(aniso),
    sparkSprite: makeSoftSprite(aniso, '255,212,120', 1.0),
  };

  return cachedLibrary;
}

export function cloneTexRepeat(tex: THREE.Texture, rx: number, ry: number): THREE.Texture {
  const t = tex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

export function makeRepeatedStandardMaterial(
  set: PBRTextureSet,
  rx: number,
  ry: number,
  opts: Partial<THREE.MeshStandardMaterialParameters> = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: cloneTexRepeat(set.map, rx, ry),
    normalMap: cloneTexRepeat(set.normalMap, rx, ry),
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: cloneTexRepeat(set.roughnessMap, rx, ry),
    aoMap: set.aoMap ? cloneTexRepeat(set.aoMap, rx, ry) : undefined,
    aoMapIntensity: set.aoMap ? 0.95 : 0,
    roughness: 1.0,
    metalness: 0.08,
    ...opts,
  });
}

export function upgradeLibraryWithScannedPBR(
  lib: TextureLibrary,
  getScanned: (name: string) => PBRTextureSet | null
): void {
  const mapPairs: Array<[keyof TextureLibrary, string]> = [
    ['concreteWall', 'concrete_wall'],
    ['concreteFloor', 'concrete_floor'],
    ['wetAsphalt', 'asphalt'],
    ['weatheredBrick', 'brick'],
    ['rustedSteel', 'rust_metal'],
    ['woodCrate', 'wood'],
    ['gunmetal', 'gunmetal'],
    ['corrugated', 'corrugated'],
    ['concreteInterior', 'concrete_interior'],
    ['metalGrate', 'metal_grate'],
    ['debris', 'debris'],
  ];
  for (const [k, scanKey] of mapPairs) {
    const scanned = getScanned(scanKey);
    if (scanned) (lib as any)[k] = scanned;
  }
}
