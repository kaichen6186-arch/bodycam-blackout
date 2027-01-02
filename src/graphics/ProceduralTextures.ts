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
  bloodWallDripDecal: THREE.CanvasTexture;
  bloodPoolNormal: THREE.CanvasTexture;
  bloodSpraySprite: THREE.CanvasTexture;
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
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const cx = S * 0.5;
  const cy = S * 0.5;
  // Deterministic PRNG for organic photoreal arterial spatter
  let seed = 13371;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Deep coagulated central pooling lobes (dark venous/arterial core + translucent hemoglobin rim)
  for (let i = 0; i < 16; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = i < 4 ? rnd() * 24 : 18 + rnd() * 56;
    const rad = i < 4 ? 54 + rnd() * 44 : 20 + rnd() * 34;
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist;
    const g = ctx.createRadialGradient(x, y, rad * 0.08, x, y, rad);
    g.addColorStop(0.0, 'rgba(32, 2, 4, 0.97)');
    g.addColorStop(0.46, 'rgba(72, 4, 7, 0.93)');
    g.addColorStop(0.78, 'rgba(104, 7, 10, 0.72)');
    g.addColorStop(0.93, 'rgba(48, 3, 5, 0.42)');
    g.addColorStop(1.0, 'rgba(28, 2, 3, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2. High-velocity radial capillary streaks & impact fingers
  for (let i = 0; i < 38; i++) {
    const ang = (i / 38) * Math.PI * 2 + (rnd() - 0.5) * 0.22;
    const startR = 32 + rnd() * 30;
    const len = 34 + rnd() * 120;
    const w0 = 3.5 + rnd() * 7.5;
    const w1 = 0.8 + rnd() * 2.2;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const sg = ctx.createLinearGradient(startR, 0, startR + len, 0);
    sg.addColorStop(0, 'rgba(62, 3, 6, 0.92)');
    sg.addColorStop(0.65, 'rgba(92, 6, 9, 0.78)');
    sg.addColorStop(1, 'rgba(45, 2, 4, 0)');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(startR, -w0);
    ctx.quadraticCurveTo(startR + len * 0.55, -w1 * 1.4, startR + len, -w1 * 0.3);
    ctx.lineTo(startR + len, w1 * 0.3);
    ctx.quadraticCurveTo(startR + len * 0.55, w1 * 1.4, startR, w0);
    ctx.closePath();
    ctx.fill();
    // Elongated teardrop tip at end of radial streak
    if (rnd() > 0.35) {
      const tipX = startR + len + 4 + rnd() * 14;
      const tipR = 2.2 + rnd() * 4.5;
      ctx.fillStyle = 'rgba(78, 5, 8, 0.86)';
      ctx.beginPath();
      ctx.ellipse(tipX, 0, tipR * 1.65, tipR * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Fine arterial satellite micro-droplets scattered outward
  for (let i = 0; i < 85; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 75 + rnd() * 165;
    const r = 1.4 + rnd() * 4.2;
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = `rgba(${52 + Math.floor(rnd() * 46)}, 4, 6, ${0.58 + rnd() * 0.36})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (1.2 + rnd() * 0.9), r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return finalizeTexture(c, true, anisotropy, false);
}

function makeBloodWallDripDecal(anisotropy: number): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const cx = S * 0.5;
  const cy = S * 0.30; // Upper-center exit-wound splatter with gravity drips running straight down!
  let seed = 48271;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Impact spatter cluster in upper third
  for (let i = 0; i < 14; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = i < 4 ? rnd() * 18 : 16 + rnd() * 64;
    const rad = i < 4 ? 38 + rnd() * 28 : 12 + rnd() * 24;
    const x = cx + Math.cos(ang) * dist * 1.15;
    const y = cy + Math.sin(ang) * dist * 0.85;
    const g = ctx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, 'rgba(36, 2, 4, 0.96)');
    g.addColorStop(0.55, 'rgba(84, 5, 8, 0.88)');
    g.addColorStop(0.88, 'rgba(52, 3, 5, 0.45)');
    g.addColorStop(1, 'rgba(30, 2, 3, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // High-velocity mist speckles around upper impact
  for (let i = 0; i < 70; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 36 + rnd() * 145;
    const x = cx + Math.cos(ang) * dist;
    const y = cy + Math.sin(ang) * dist * 0.72;
    if (y < 14 || y > S - 14 || x < 14 || x > S - 14) continue;
    const r = 1.5 + rnd() * 4.5;
    ctx.fillStyle = `rgba(${56 + Math.floor(rnd() * 44)}, 4, 6, ${0.55 + rnd() * 0.38})`;
    ctx.beginPath();
    ctx.ellipse(x, y, r * 1.3, r * 0.85, ang, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gravity-pulled wet vertical blood drip rivulets with bulbous tear tips
  const drips = 11;
  for (let i = 0; i < drips; i++) {
    const x0 = cx + (rnd() - 0.5) * 165;
    const y0 = cy + (rnd() - 0.35) * 58;
    const len = 95 + rnd() * 210;
    const w = 2.6 + rnd() * 4.8;
    const grad = ctx.createLinearGradient(x0, y0, x0, Math.min(S - 12, y0 + len));
    grad.addColorStop(0, 'rgba(42, 2, 4, 0.94)');
    grad.addColorStop(0.75, 'rgba(82, 5, 8, 0.88)');
    grad.addColorStop(1, 'rgba(46, 2, 4, 0.92)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = w;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    const sway1 = (rnd() - 0.5) * 9;
    const sway2 = (rnd() - 0.5) * 8;
    const endY = Math.min(S - 16, y0 + len);
    ctx.bezierCurveTo(x0 + sway1, y0 + len * 0.35, x0 + sway2, y0 + len * 0.72, x0 + sway2 * 0.5, endY);
    ctx.stroke();

    // Thick glossy bead at drip tip
    ctx.fillStyle = 'rgba(48, 3, 5, 0.96)';
    ctx.beginPath();
    ctx.ellipse(x0 + sway2 * 0.5, endY, w * 0.82, w * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  return finalizeTexture(c, true, anisotropy, false);
}

function makeBloodPoolNormal(anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const height = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    const dy = (v - 0.5) * 2.0;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const dx = (u - 0.5) * 2.0;
      const r = Math.sqrt(dx * dx + dy * dy);
      // Raised glossy liquid meniscus ridge + subtle organic viscosity ripples
      const n1 = tileableFbm(u, v, 5, 3, 911);
      const n2 = tileableFbm(u, v, 14, 2, 977);
      const dome = Math.max(0, 1.0 - r * r * 1.15);
      const meniscus = Math.exp(-Math.pow((r - 0.62) * 5.2, 2)) * 0.24;
      height[y * S + x] = dome * 0.45 + meniscus + (n1 - 0.5) * 0.26 + (n2 - 0.5) * 0.08;
    }
  }
  return finalizeTexture(heightToNormalCanvas(height, S, 2.2), false, anisotropy, false);
}

function makeBloodSpraySprite(anisotropy: number): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  let seed = 7919;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Fine hemorrhagic vapor core (subtle, NOT an opaque cartoon cloud!)
  const cg = ctx.createRadialGradient(128, 128, 4, 128, 128, 92);
  cg.addColorStop(0, 'rgba(98, 7, 10, 0.52)');
  cg.addColorStop(0.45, 'rgba(72, 4, 6, 0.28)');
  cg.addColorStop(1, 'rgba(40, 2, 4, 0)');
  ctx.fillStyle = cg;
  ctx.fillRect(0, 0, S, S);

  // Sharp dense arterial micro-droplets & velocity streaks
  for (let i = 0; i < 64; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = Math.pow(rnd(), 0.72) * 102;
    const x = 128 + Math.cos(ang) * dist;
    const y = 128 + Math.sin(ang) * dist;
    const r = 1.6 + rnd() * 5.6 * (1 - dist / 128);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    ctx.fillStyle = `rgba(${78 + Math.floor(rnd() * 56)}, 6, 9, ${0.65 + rnd() * 0.35})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * (1.1 + rnd() * 1.3), r * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
    bloodWallDripDecal: makeBloodWallDripDecal(aniso),
    bloodPoolNormal: makeBloodPoolNormal(aniso),
    bloodSpraySprite: makeBloodSpraySprite(aniso),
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
