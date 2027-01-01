import * as THREE from 'three';
import { AssetManager } from '../assets/AssetManager';

export type EnvMood = 'overcast' | 'duskRain' | 'underground' | 'workbench';

export interface EnvironmentRig {
  envTexture: THREE.Texture;
  skyBackground: THREE.Texture | null;
  skyMesh: THREE.Mesh | null;
  fog: THREE.FogExp2;
  backgroundColor: THREE.Color;
  baseExposure: number;
  backgroundBlurriness: number;
  backgroundIntensity: number;
  environmentIntensity: number;
}

function addEmissivePanel(
  scene: THREE.Scene,
  w: number,
  h: number,
  pos: [number, number, number],
  lookAt: [number, number, number],
  color: number,
  intensity: number
): void {
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(intensity),
    side: THREE.DoubleSide,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(pos[0], pos[1], pos[2]);
  m.lookAt(lookAt[0], lookAt[1], lookAt[2]);
  scene.add(m);
}

const envCache = new Map<EnvMood, EnvironmentRig>();

export function buildEnvironment(
  renderer: THREE.WebGLRenderer,
  mood: EnvMood
): EnvironmentRig {
  const cached = envCache.get(mood);
  if (cached) return cached;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const assets = AssetManager.get();
  // Use true bright milky overcast pure sky (`overcast.hdr`) for Unrecord/Bodycam contrast on Millworks,
  // and gritty `burnt_warehouse.hdr` for rich metallic gunsmith reflections!
  const scannedHdri =
    mood === 'overcast' ? (assets.getHdri('overcast') ?? assets.getHdri('millworks')) :
    mood === 'duskRain' ? assets.getHdri('pripyat') :
    mood === 'underground' ? assets.getHdri('quarantine') :
    (assets.getHdri('burnt_warehouse') ?? assets.getHdri('workbench'));

  let fogColor = 0xbec6ce;
  let fogDensity = 0.014;
  let baseExposure = 1.02;
  let backgroundBlurriness = 0.01;
  let backgroundIntensity = 1.38;
  let environmentIntensity = 0.62;
  let bgColor = 0xb8c0c8;

  if (mood === 'overcast') {
    // Authentic Bodycam/Unrecord bright milky overcast sky vs crisp deep shadowed concrete (low fog kills gray soup!)
    bgColor = 0xc8d0d8;
    fogColor = 0x9aa4b0;
    fogDensity = 0.0040;
    baseExposure = 0.94;
    backgroundBlurriness = 0.01;
    backgroundIntensity = 2.15;
    environmentIntensity = 0.44;
  } else if (mood === 'duskRain') {
    bgColor = 0x162232;
    fogColor = 0x182536;
    fogDensity = 0.016;
    baseExposure = 0.98;
    backgroundBlurriness = 0.015;
    backgroundIntensity = 1.15;
    environmentIntensity = 0.34;
  } else if (mood === 'underground') {
    bgColor = 0x05070a;
    fogColor = 0x06080c;
    fogDensity = 0.026;
    baseExposure = 1.04;
    backgroundBlurriness = 0.08;
    backgroundIntensity = 0.0;
    environmentIntensity = 0.28;
  } else {
    // Gritty tactical gunsmith workshop
    bgColor = 0x0c0f14;
    fogColor = 0x0d1016;
    fogDensity = 0.055;
    baseExposure = 1.06;
    backgroundBlurriness = 0.28;
    backgroundIntensity = 0.0;
    environmentIntensity = 1.25;
  }

  if (scannedHdri) {
    const rt = pmrem.fromEquirectangular(scannedHdri);
    pmrem.dispose();
    let skyBg: THREE.Texture | null = mood === 'underground' || mood === 'workbench' ? null : scannedHdri;
    if (mood === 'duskRain') {
      // Smooth procedural multi-octave FBM brooding twilight storm sky (zero comic ellipses!)
      const w = 512;
      const h = 256;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d')!;
      const img = ctx.createImageData(w, h);
      const hash = (x: number, y: number) => {
        const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
        return s - Math.floor(s);
      };
      const vnoise = (x: number, y: number) => {
        const ix = Math.floor(x), iy = Math.floor(y);
        const fx = x - ix, fy = y - iy;
        const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
        const a = hash(ix, iy), b = hash(ix + 1, iy);
        const d = hash(ix, iy + 1), e = hash(ix + 1, iy + 1);
        return (a + (b - a) * ux) + ((d - a) + (a - b - d + e) * ux) * uy;
      };
      const fbm = (x: number, y: number) =>
        vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 7.3, y * 2.1 + 2.9) * 0.28 +
        vnoise(x * 4.3 - 3.1, y * 4.3 + 11.4) * 0.12 + vnoise(x * 8.5, y * 8.5) * 0.05;
      for (let py = 0; py < h; py++) {
        const v = py / h;
        // Zenith dark slate-blue -> bruised misty horizon glow -> dark ground
        const horizon = Math.exp(-Math.pow((v - 0.49) / 0.16, 2));
        for (let px = 0; px < w; px++) {
          const u = px / w;
          const cl = fbm(u * 9.0, v * 5.2);
          const clDark = 0.72 + cl * 0.48;
          let r = (14 + horizon * 60) * clDark;
          let g = (24 + horizon * 74) * clDark;
          let b = (38 + horizon * 88) * clDark;
          if (v > 0.54) {
            const gFade = Math.min(1, (v - 0.54) / 0.16);
            r *= 1 - gFade * 0.65;
            g *= 1 - gFade * 0.65;
            b *= 1 - gFade * 0.65;
          }
          const idx = (py * w + px) * 4;
          img.data[idx] = Math.min(255, Math.max(0, r));
          img.data[idx + 1] = Math.min(255, Math.max(0, g));
          img.data[idx + 2] = Math.min(255, Math.max(0, b));
          img.data[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      const duskTex = new THREE.CanvasTexture(c);
      duskTex.mapping = THREE.EquirectangularReflectionMapping;
      duskTex.colorSpace = THREE.SRGBColorSpace;
      skyBg = duskTex;
    }
    const rig: EnvironmentRig = {
      envTexture: rt.texture,
      skyBackground: skyBg,
      skyMesh: null,
      fog: new THREE.FogExp2(fogColor, fogDensity),
      backgroundColor: new THREE.Color(bgColor),
      baseExposure,
      backgroundBlurriness: mood === 'duskRain' ? 0.0 : backgroundBlurriness,
      backgroundIntensity: mood === 'duskRain' ? 1.0 : backgroundIntensity,
      environmentIntensity,
    };
    envCache.set(mood, rig);
    return rig;
  }

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(bgColor);
  addEmissivePanel(envScene, 36, 36, [0, 14, 0], [0, 0, 0], 0xdde6ee, 2.0);
  addEmissivePanel(envScene, 18, 8, [12, 6, 10], [0, 0, 0], 0xfff0dd, 2.2);
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  const rig: EnvironmentRig = {
    envTexture: rt.texture,
    skyBackground: null,
    skyMesh: null,
    fog: new THREE.FogExp2(fogColor, fogDensity),
    backgroundColor: new THREE.Color(bgColor),
    baseExposure,
    backgroundBlurriness,
    backgroundIntensity,
    environmentIntensity,
  };
  envCache.set(mood, rig);
  return rig;
}
