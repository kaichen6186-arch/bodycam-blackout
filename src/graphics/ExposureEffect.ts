import { Effect } from 'postprocessing';
import { Uniform } from 'three';

const fragmentShader = /* glsl */ `
uniform float uExposure;
uniform float uFlashbang;
uniform float uDamageFlash;
uniform int uNvgMode; // 0 = off, 1 = white phosphor, 2 = green phosphor, 3 = amber thermal

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 col = max(inputColor.rgb, vec3(0.0)) * (uNvgMode > 0 ? uExposure * 0.68 : uExposure);

  // Authentic filmic knee L3Harris GPNVG-18 white phosphor (deep slate shadows -> crisp icy cyan-silver!)
  if (uNvgMode > 0) {
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float g = clamp(lum * 5.8 + 0.016, 0.0, 5.2);
    float boosted = g / (1.0 + g * 0.78);
    boosted = clamp(boosted, 0.0, 1.0);
    boosted = smoothstep(0.018, 0.92, boosted);
    // Bright emitters/lasers punch through NVG bloom with icy phosphor halation
    float hot = smoothstep(0.75, 2.2, lum) * 0.85;
    if (uNvgMode == 1) {
      col = mix(vec3(0.012, 0.044, 0.072), vec3(0.56, 0.98, 1.22), boosted) + vec3(0.45, 0.85, 1.05) * hot;
    } else if (uNvgMode == 2) {
      col = mix(vec3(0.01, 0.05, 0.015), vec3(0.28, 1.18, 0.36), boosted) + vec3(0.25, 0.95, 0.35) * hot;
    } else {
      float t = clamp(boosted * 1.15, 0.0, 1.0);
      vec3 cold = vec3(0.03, 0.05, 0.18);
      vec3 mid = vec3(0.82, 0.25, 0.10);
      vec3 hotCol = vec3(1.42, 1.32, 0.70);
      col = t < 0.5 ? mix(cold, mid, t * 2.0) : mix(mid, hotCol, (t - 0.5) * 2.0);
    }
  } else {
    // Let true overcast sky/lamps (>1.45 linear) blow out naturally into Bloom + ACES
    // without prematurely washing mid-lit concrete chalky white!
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float hi = smoothstep(1.45, 3.2, lum);
    col = mix(col, col * vec3(1.06, 1.05, 1.04) + vec3(0.08), hi * 0.42);
    // Crisp dark shadow toe matching small cheap CMOS body-worn sensors
    col = max(col - vec3(0.005, 0.004, 0.003), vec3(0.0));
  }

  // Subtle damage blood vignette in linear HDR
  if (uDamageFlash > 0.001) {
    vec2 cc = uv - 0.5;
    float edge = smoothstep(0.24, 0.72, length(cc));
    col = mix(col, col * vec3(1.18, 0.28, 0.25) + vec3(0.30, 0.02, 0.02), edge * uDamageFlash);
  }

  // Flashbang blinding whiteout
  if (uFlashbang > 0.001) {
    col = mix(col, vec3(3.4, 3.4, 3.2), clamp(uFlashbang, 0.0, 1.0));
  }

  outputColor = vec4(col, inputColor.a);
}
`;

export class ExposureEffect extends Effect {
  constructor() {
    super('ExposureEffect', fragmentShader, {
      uniforms: new Map<string, Uniform<any>>([
        ['uExposure', new Uniform(1.0)],
        ['uFlashbang', new Uniform(0.0)],
        ['uDamageFlash', new Uniform(0.0)],
        ['uNvgMode', new Uniform(0)],
      ]),
    });
  }

  setParams(exposure: number, flashbang: number, damageFlash: number, nvgMode: number): void {
    this.uniforms.get('uExposure')!.value = exposure;
    this.uniforms.get('uFlashbang')!.value = flashbang;
    this.uniforms.get('uDamageFlash')!.value = damageFlash;
    this.uniforms.get('uNvgMode')!.value = nvgMode;
  }
}
