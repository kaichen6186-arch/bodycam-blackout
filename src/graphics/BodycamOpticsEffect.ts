import { Effect, EffectAttribute } from 'postprocessing';
import { Uniform, Vector2 } from 'three';

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uDistortion;
uniform float uChromaticAberration;
uniform float uGrain;
uniform float uSharpness;
uniform float uVignette;
uniform float uHalation;
uniform vec2 uMotionBlur;
uniform float uSuppression;
uniform float uBloodDrops;
uniform float uRainDrops;
uniform int uNvgMode;
uniform float uSignalGlitch;
uniform float uLensActive;
uniform float uAspect;

float bcHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Triangular-PDF organic CMOS sensor read noise
float cmosNoise(vec2 uv) {
  vec2 s = uv * 980.0 + fract(uTime * 29.7) * 137.3;
  return (bcHash(s) + bcHash(s + vec2(3.7, 1.9)) - 1.0) * 0.5;
}

// Gentle wide action-cam fisheye warp (aspect-aware corner-safe zoom — ZERO CRT side bars!)
vec2 barrelDistort(vec2 uv, float k) {
  vec2 cc = (uv - 0.5) * vec2(uAspect, 1.0);
  float r2 = dot(cc, cc);
  float r4 = r2 * r2;
  float k1 = k * 0.52;
  float k2 = k * 0.12;
  float rMax2 = 0.25 * uAspect * uAspect + 0.25;
  float zoom = 1.0 / (1.0 + k1 * rMax2 + k2 * rMax2 * rMax2);
  vec2 warped = cc * zoom * (1.0 + k1 * r2 + k2 * r4);
  return 0.5 + warped / vec2(uAspect, 1.0);
}

vec2 dropOffset(vec2 uv, float seed, float density) {
  vec2 gv = uv * vec2(10.0, 6.0) + seed;
  vec2 id = floor(gv);
  vec2 f = fract(gv) - 0.5;
  float n = bcHash(id + seed * 3.17);
  if (n < 1.0 - density) return vec2(0.0);
  vec2 center = vec2((bcHash(id + 1.3) - 0.5) * 0.55, (bcHash(id + 7.9) - 0.5) * 0.45);
  center.y -= fract(uTime * (0.04 + n * 0.08) + n) * 0.28 - 0.14;
  vec2 d = f - center;
  float r = length(d * vec2(1.0, 0.72));
  float rad = 0.09 + (n - 0.5) * 0.09;
  float mask = smoothstep(rad, rad * 0.25, r);
  return d * mask * 0.075;
}

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  if (uLensActive < 0.5) {
    vec3 col = inputColor.rgb;
    float vig = smoothstep(0.96, 0.28, length(uv - 0.5));
    col *= mix(0.72, 1.0, vig);
    float n = cmosNoise(uv) * 0.008;
    outputColor = vec4(max(col + n, vec3(0.0)), inputColor.a);
    return;
  }

  vec2 workUv = uv;
  float glitchBand = 0.0;
  if (uSignalGlitch > 0.01) {
    float row = floor(uv.y * 42.0);
    float rn = bcHash(vec2(row, floor(uTime * 28.0)));
    if (rn > 1.0 - uSignalGlitch * 0.55) {
      workUv.x += (rn - 0.5) * 0.16 * uSignalGlitch;
      glitchBand = 1.0;
    }
  }

  vec2 dUv = clamp(barrelDistort(workUv, uDistortion), 0.001, 0.999);

  // Soft rounded CORNER-ONLY bodycam lens housing bezel (full-bleed frame — ZERO CRT vertical pillars!)
  vec2 q = (uv - 0.5) * vec2(1.0, 1.14);
  float cornerFade = 1.0 - smoothstep(0.76, 1.02, length(q));
  float outMask = uNvgMode > 0 ? 1.0 : mix(1.0, cornerFade, smoothstep(0.02, 0.14, uDistortion));

  // Rain droplets only on lens refraction (blood uses peripheral edge staining below, never grid donuts!)
  vec2 refractOff = vec2(0.0);
  if (uRainDrops > 0.01) {
    refractOff += dropOffset(dUv, 1.1, uRainDrops * 0.42);
    refractOff += dropOffset(dUv * 1.45, 4.7, uRainDrops * 0.28) * 0.7;
  }
  dUv = clamp(dUv + refractOff, 0.001, 0.999);

  vec2 cc = dUv - 0.5;
  float r2 = dot(cc, cc);
  // Real cheap wide-angle glass shows clear R/B fringing toward the corners!
  vec2 caShift = cc * (r2 * uChromaticAberration * 4.8 + uSignalGlitch * 0.010);

  vec3 col;
  vec2 mb = uMotionBlur * 0.012;
  if (dot(mb, mb) > 0.000001) {
    vec3 acc = vec3(0.0);
    for (int i = -1; i <= 1; i++) {
      vec2 o = mb * float(i);
      float rr = texture2D(inputBuffer, clamp(dUv + caShift + o, 0.001, 0.999)).r;
      float gg = texture2D(inputBuffer, clamp(dUv + o, 0.001, 0.999)).g;
      float bb = texture2D(inputBuffer, clamp(dUv - caShift + o, 0.001, 0.999)).b;
      acc += vec3(rr, gg, bb);
    }
    col = acc / 3.0;
  } else {
    float rr = texture2D(inputBuffer, clamp(dUv + caShift, 0.001, 0.999)).r;
    float gg = texture2D(inputBuffer, dUv).g;
    float bb = texture2D(inputBuffer, clamp(dUv - caShift, 0.001, 0.999)).b;
    col = vec3(rr, gg, bb);
  }

  // Wide 12-tap warm amber halation + progressive corner optical softness (real bodycam glass!)
  float cornerSoft = smoothstep(0.13, 0.40, r2);
  vec2 rInner = texelSize * (4.0 + cornerSoft * 6.0);
  vec2 rOuter = texelSize * (14.0 + cornerSoft * 18.0);
  vec3 softBlur = (
    texture2D(inputBuffer, clamp(dUv + vec2(rInner.x, rInner.y), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(-rInner.x, rInner.y), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(rInner.x, -rInner.y), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(-rInner.x, -rInner.y), 0.001, 0.999)).rgb
  ) * 0.25;
  vec3 wideHalo = (
    texture2D(inputBuffer, clamp(dUv + vec2(rOuter.x, 0.0), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv - vec2(rOuter.x, 0.0), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(0.0, rOuter.y), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv - vec2(0.0, rOuter.y), 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(rOuter.x, rOuter.y) * 0.71, 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(-rOuter.x, rOuter.y) * 0.71, 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(rOuter.x, -rOuter.y) * 0.71, 0.001, 0.999)).rgb +
    texture2D(inputBuffer, clamp(dUv + vec2(-rOuter.x, -rOuter.y) * 0.71, 0.001, 0.999)).rgb
  ) * 0.125;
  float haloLum = max(0.0, dot(wideHalo, vec3(0.2126, 0.7152, 0.0722)) - 0.64);
  vec3 haloTint = uNvgMode > 0 ? vec3(0.75, 1.08, 1.22) : vec3(1.16, 0.92, 0.72);
  col += wideHalo * haloTint * haloLum * uHalation * (uNvgMode > 0 ? 1.45 : 0.85);
  if (cornerSoft > 0.05 && uNvgMode == 0) {
    col = mix(col, softBlur, cornerSoft * 0.34);
  } else if (uNvgMode > 0) {
    // Real infinity-focused GPNVG-18 tubes gently blur objects within <0.8m (lower-right foreground rifle/gloves!)
    float nearGun = smoothstep(0.50, 0.78, uv.x) * smoothstep(0.46, 0.22, uv.y);
    col = mix(col, softBlur, clamp(nearGun * 0.52 + cornerSoft * 0.26, 0.0, 0.62));
  }

  // Center-weighted unsharp mask (keeps gun & sights razor-crisp like compressed action cam)
  if (uSharpness > 0.02) {
    vec2 ts = texelSize * 1.1;
    vec3 blur = (
      texture2D(inputBuffer, clamp(dUv + vec2(ts.x, 0.0), 0.001, 0.999)).rgb +
      texture2D(inputBuffer, clamp(dUv - vec2(ts.x, 0.0), 0.001, 0.999)).rgb +
      texture2D(inputBuffer, clamp(dUv + vec2(0.0, ts.y), 0.001, 0.999)).rgb +
      texture2D(inputBuffer, clamp(dUv - vec2(0.0, ts.y), 0.001, 0.999)).rgb
    ) * 0.25;
    float sMask = (1.0 - cornerSoft * 0.75);
    col = max(col + (col - blur) * uSharpness * sMask, vec3(0.0));
  }

  // Photoreal peripheral arterial lens spatter + translucent glossy droplets on outer glass (center aim stays 100% clear!)
  if (uBloodDrops > 0.01) {
    float rDist = length(dUv - 0.5);
    float bloodEdge = smoothstep(0.28, 0.68, rDist);
    float bn = 0.62 + 0.38 * sin(dUv.x * 19.0 + sin(dUv.y * 13.0) * 1.6) * cos(dUv.y * 15.0 + dUv.x * 7.0);
    // Organic scattered arterial lens beads along outer rim with subtle gravity tail
    vec2 gUv = dUv * vec2(7.5, 4.5);
    vec2 gId = floor(gUv);
    vec2 gF = fract(gUv) - 0.5;
    float h = bcHash(gId + 19.7);
    vec2 dropC = vec2((bcHash(gId + 3.1) - 0.5) * 0.52, (bcHash(gId + 8.4) - 0.5) * 0.44);
    vec2 dd = gF - dropC;
    float dropR = length(dd * vec2(1.15, 0.72));
    float rad = 0.07 + h * 0.11;
    float bead = smoothstep(rad, rad * 0.32, dropR) * step(1.0 - uBloodDrops * 0.55, h) * smoothstep(0.22, 0.44, rDist);
    float bAmt = clamp(bloodEdge * uBloodDrops * bn * 0.52 + bead * 0.74, 0.0, 0.78);
    vec3 bloodCol = mix(vec3(0.28, 0.015, 0.018), vec3(0.14, 0.008, 0.010), bead * 0.65);
    // Subtle glossy wet meniscus glint on upper-left edge of arterial lens beads
    float glint = smoothstep(rad * 0.55, rad * 0.12, length((dd - vec2(-rad * 0.22, rad * 0.22)) * 1.5)) * bead * 0.22;
    col = mix(col, bloodCol, bAmt) + vec3(0.45, 0.08, 0.08) * glint;
  }

  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (uSuppression > 0.01) {
    col = mix(col, vec3(lum), uSuppression * 0.40);
    float tunnel = smoothstep(0.70, 0.20, length(cc));
    col *= mix(1.0 - uSuppression * 0.48, 1.0, tunnel);
  }

  float housingMask = 1.0;
  if (uNvgMode == 0) {
    // Raw gritty Bodycam/Unrecord grade: preserve moody dusk sky gradient without crushing to #000!
    col = mix(vec3(lum), col, 0.72);
    col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.14);
    col = pow(max(col, vec3(0.0)), vec3(1.01));
    // Subtle split-tone: cold olive-slate shadows, neutral-milky highlights
    col += mix(vec3(-0.006, -0.002, 0.006), vec3(0.006, 0.005, 0.001), clamp(lum, 0.0, 1.0));
  } else {
    // Authentic dual-tube GPNVG-18 overlapping circular rings with crisp center bridge notch
    float leftTube = length((cc - vec2(-0.185, 0.0)) * vec2(1.08, 1.24));
    float rightTube = length((cc - vec2(0.185, 0.0)) * vec2(1.08, 1.24));
    float tubeR = min(leftTube, rightTube);
    housingMask = smoothstep(0.415, 0.365, tubeR);
    col *= mix(0.60, 1.0, smoothstep(0.41, 0.12, tubeR));
  }

  // Deep physical bodycam lens vignette (frames action sharply like real Axon/GoPro!)
  float vig = 1.0 - smoothstep(0.24, 0.76, length(cc * vec2(1.05, 1.06)));
  col *= mix(1.0 - uVignette * 0.92, 1.0, vig);

  // Subtle shadow-weighted organic CMOS noise masked strictly inside active lens
  float nvgBoost = uNvgMode > 0 ? 2.45 : 1.0;
  float isoWeight = mix(1.05, 0.16, clamp(lum * 2.2, 0.0, 1.0));
  col += cmosNoise(uv) * uGrain * isoWeight * nvgBoost * housingMask * outMask;

  if (uSignalGlitch > 0.01) {
    float snow = bcHash(uv * 640.0 + uTime * 91.3);
    float sAmt = clamp(uSignalGlitch * (0.45 + glitchBand * 0.55), 0.0, 0.95);
    col = mix(col, vec3(snow * 0.8), sAmt * 0.78);
  }

  outputColor = vec4(clamp(col * outMask * housingMask, 0.0, 1.0), 1.0);
}
`;

export interface BodycamOpticsParams {
  time: number;
  distortion: number;
  chromaticAberration: number;
  grain: number;
  sharpness: number;
  vignette: number;
  halation?: number;
  motionBlurX: number;
  motionBlurY: number;
  suppression: number;
  bloodDrops: number;
  rainDrops: number;
  nvgMode: number;
  signalGlitch: number;
  lensActive: boolean;
  aspect?: number;
}

export class BodycamOpticsEffect extends Effect {
  constructor() {
    super('BodycamOpticsEffect', fragmentShader, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map<string, Uniform<any>>([
        ['uTime', new Uniform(0)],
        ['uDistortion', new Uniform(0.24)],
        ['uChromaticAberration', new Uniform(0.0042)],
        ['uGrain', new Uniform(0.016)],
        ['uSharpness', new Uniform(0.42)],
        ['uVignette', new Uniform(0.48)],
        ['uHalation', new Uniform(0.38)],
        ['uMotionBlur', new Uniform(new Vector2(0, 0))],
        ['uSuppression', new Uniform(0)],
        ['uBloodDrops', new Uniform(0)],
        ['uRainDrops', new Uniform(0)],
        ['uNvgMode', new Uniform(0)],
        ['uSignalGlitch', new Uniform(0)],
        ['uLensActive', new Uniform(0)],
        ['uAspect', new Uniform(1.6)],
      ]),
    });
  }

  updateParams(p: BodycamOpticsParams): void {
    this.uniforms.get('uTime')!.value = p.time;
    this.uniforms.get('uDistortion')!.value = p.distortion;
    this.uniforms.get('uChromaticAberration')!.value = p.chromaticAberration;
    this.uniforms.get('uGrain')!.value = p.grain;
    this.uniforms.get('uSharpness')!.value = p.sharpness;
    this.uniforms.get('uVignette')!.value = p.vignette;
    this.uniforms.get('uHalation')!.value = p.halation ?? 0.38;
    (this.uniforms.get('uMotionBlur')!.value as Vector2).set(p.motionBlurX, p.motionBlurY);
    this.uniforms.get('uSuppression')!.value = p.suppression;
    this.uniforms.get('uBloodDrops')!.value = p.bloodDrops;
    this.uniforms.get('uRainDrops')!.value = p.rainDrops;
    this.uniforms.get('uNvgMode')!.value = p.nvgMode;
    this.uniforms.get('uSignalGlitch')!.value = p.signalGlitch;
    this.uniforms.get('uLensActive')!.value = p.lensActive ? 1.0 : 0.0;
    this.uniforms.get('uAspect')!.value = p.aspect ?? 1.6;
  }
}
