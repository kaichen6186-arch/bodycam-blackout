import * as THREE from 'three';

/**
 * Shared global shader uniforms patched onto every world/prop MeshStandardMaterial.
 * Breaks tiling with world-space macro grime, grounds walls with rising damp,
 * adds wet puddle gloss & animated raindrop ripples outdoors, and attenuates
 * sky IBL inside dark building interiors so doorways blow out like real Bodycam!
 */
export const UNIFY_UNIFORMS = {
  uTime: { value: 0 },
  uWetness: { value: 0.35 },
  uRain: { value: 0.0 },
  uOutdoorTint: { value: new THREE.Color(0xdfe5ec) },
  // Up to 4 indoor volumes: (minX, maxX, minZ, maxZ) — lowers sky bounce inside!
  uIndoorCount: { value: 0 },
  uIndoorMin: {
    value: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
    ],
  },
  uIndoorMax: {
    value: [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, 0),
    ],
  },
};

export interface IndoorVolume {
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
}

export function setUnifyEnvironment(
  wetness: number,
  rain: number,
  indoorVolumes: IndoorVolume[] = []
): void {
  UNIFY_UNIFORMS.uWetness.value = wetness;
  UNIFY_UNIFORMS.uRain.value = rain;
  const count = Math.min(4, indoorVolumes.length);
  UNIFY_UNIFORMS.uIndoorCount.value = count;
  for (let i = 0; i < count; i++) {
    const v = indoorVolumes[i];
    UNIFY_UNIFORMS.uIndoorMin.value[i].set(v.minX, v.minY, v.minZ);
    UNIFY_UNIFORMS.uIndoorMax.value[i].set(v.maxX, v.maxY, v.maxZ);
  }
}

export function updateUnifyTime(elapsedSec: number): void {
  UNIFY_UNIFORMS.uTime.value = elapsedSec;
}

export type UnifyPreset = 'level' | 'prop' | 'ground' | 'character';

/**
 * Patches a MeshStandardMaterial or MeshPhysicalMaterial via onBeforeCompile
 * so every asset shares one gritty, weathered, wet bodycam material response.
 */
export function applyMaterialUnify(
  mat: THREE.Material,
  preset: UnifyPreset = 'level'
): void {
  if (!(mat instanceof THREE.MeshStandardMaterial)) return;
  if (mat.transparent && mat.opacity < 0.9 && !mat.alphaTest) return;
  if (mat.userData.__unified) return;
  mat.userData.__unified = true;
  mat.customProgramCacheKey = () => `bc_unify_${preset}`;

  const isGround = preset === 'ground';
  const grimeAmt = preset === 'character' ? 0.12 : isGround ? 0.34 : preset === 'prop' ? 0.22 : 0.30;
  const dampAmt = preset === 'character' ? 0.10 : isGround ? 0.18 : 0.42;
  const wetMult = preset === 'character' ? 0.30 : isGround ? 1.0 : 0.65;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uUnifyTime = UNIFY_UNIFORMS.uTime;
    shader.uniforms.uUnifyWetness = UNIFY_UNIFORMS.uWetness;
    shader.uniforms.uUnifyRain = UNIFY_UNIFORMS.uRain;
    shader.uniforms.uIndoorCount = UNIFY_UNIFORMS.uIndoorCount;
    shader.uniforms.uIndoorMin = UNIFY_UNIFORMS.uIndoorMin;
    shader.uniforms.uIndoorMax = UNIFY_UNIFORMS.uIndoorMax;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vUnifyWorldPos;
        varying vec3 vUnifyWorldNormal;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 unifyWp = vec4( transformed, 1.0 );
        #ifdef USE_INSTANCING
          unifyWp = instanceMatrix * unifyWp;
        #endif
        unifyWp = modelMatrix * unifyWp;
        vUnifyWorldPos = unifyWp.xyz;
        vec3 unifyWn = objectNormal;
        #ifdef USE_INSTANCING
          unifyWn = mat3( instanceMatrix ) * unifyWn;
        #endif
        vUnifyWorldNormal = normalize( mat3( modelMatrix ) * unifyWn );
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vUnifyWorldPos;
        varying vec3 vUnifyWorldNormal;
        uniform float uUnifyTime;
        uniform float uUnifyWetness;
        uniform float uUnifyRain;
        uniform int uIndoorCount;
        uniform vec3 uIndoorMin[4];
        uniform vec3 uIndoorMax[4];

        float uHash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float uNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = uHash21(i);
          float b = uHash21(i + vec2(1.0, 0.0));
          float c = uHash21(i + vec2(0.0, 1.0));
          float d = uHash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        float uFbm(vec2 p) {
          return uNoise(p) * 0.62 + uNoise(p * 2.13 + vec2(11.4, 7.2)) * 0.28 + uNoise(p * 4.71 - vec2(3.1, 19.7)) * 0.10;
        }
        float uInsideMask(vec3 wp) {
          float inside = 0.0;
          for (int i = 0; i < 4; i++) {
            if (i >= uIndoorCount) break;
            vec3 bmin = uIndoorMin[i];
            vec3 bmax = uIndoorMax[i];
            vec3 s = step(bmin, wp) * step(wp, bmax);
            float inBox = s.x * s.y * s.z;
            inside = max(inside, inBox);
          }
          return inside;
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        // 1. Macro world-space anti-tiling & organic grime
        float uMacro = uFbm(vUnifyWorldPos.xz * 0.16 + vUnifyWorldPos.y * 0.14);
        float uFine = uNoise(vUnifyWorldPos.xz * 0.85 + vUnifyWorldPos.y * 0.65);
        float uGrime = mix(1.0 - ${grimeAmt.toFixed(2)}, 1.0 + ${(grimeAmt * 0.38).toFixed(2)}, uMacro * 0.72 + uFine * 0.28);
        diffuseColor.rgb *= uGrime;

        // 2. Desaturate slightly toward gritty muted Bodycam/Unrecord film palette
        float uLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        diffuseColor.rgb = mix(vec3(uLum), diffuseColor.rgb, ${preset === 'character' ? '0.88' : '0.80'});

        // 3. Rising damp + tight ground-contact crevice darkening band (grounds every wall & barrier!)
        float uUp = clamp(vUnifyWorldNormal.y, -1.0, 1.0);
        float uVert = 1.0 - abs(uUp);
        float uDamp = (1.0 - smoothstep(0.0, 1.85, max(0.0, vUnifyWorldPos.y))) * uVert * 0.54;
        float uBaseCrevice = (1.0 - smoothstep(0.0, 0.34, max(0.0, vUnifyWorldPos.y))) * uVert * 0.42;
        float uDampVar = mix(0.68, 1.25, uNoise(vec2(vUnifyWorldPos.x + vUnifyWorldPos.z, vUnifyWorldPos.y * 1.4) * 1.2));
        diffuseColor.rgb *= 1.0 - clamp((uDamp + uBaseCrevice) * uDampVar, 0.0, 0.72);

        // 4. Outdoor rain streaks on upper walls & wet albedo darkening
        float uInRoom = uInsideMask(vUnifyWorldPos);
        float uWet = uUnifyWetness * (1.0 - uInRoom * 0.85) * ${wetMult.toFixed(2)};
        float uPuddleField = uFbm(vUnifyWorldPos.xz * 0.22 + vec2(4.2, -7.1));
        float uPuddle = smoothstep(0.56, 0.72, uPuddleField) * max(0.0, uUp) * step(0.5, ${isGround ? '1.0' : '0.0'}) * clamp(uWet * 1.35, 0.0, 1.0);
        // Darken wet asphalt/concrete realistically
        diffuseColor.rgb *= mix(1.0, 0.62, uWet * (0.35 + 0.65 * max(0.0, uUp)));
        diffuseColor.rgb *= mix(1.0, 0.55, uPuddle);
        `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        /* glsl */ `
        #include <roughnessmap_fragment>
        // Break uniform plastic sheen with macro roughness variation & mirror puddles
        roughnessFactor = clamp(roughnessFactor * mix(0.84, 1.18, uFine) + (1.0 - uMacro) * 0.08, 0.06, 0.98);
        roughnessFactor = mix(roughnessFactor, 0.14, uWet * max(0.0, uUp) * 0.62);
        roughnessFactor = mix(roughnessFactor, 0.04, uPuddle);
        `
      )
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        #include <lights_fragment_end>
        // 5. Attenuate indirect sky IBL inside building rooms so doorways stay moody & blown-out!
        float uRoomDim = mix(1.0, 0.19, uInRoom);
        reflectedLight.indirectDiffuse *= uRoomDim;
        reflectedLight.indirectSpecular *= mix(1.0, 0.24, uInRoom);

        // 6. Subtle animated raindrop micro-glint inside outdoor puddles
        if (uUnifyRain > 0.05 && uPuddle > 0.15) {
          vec2 rp = vUnifyWorldPos.xz * 2.8;
          vec2 rid = floor(rp);
          vec2 rf = fract(rp) - 0.5;
          float rSeed = uHash21(rid);
          float rPhase = fract(uUnifyTime * 1.6 + rSeed * 7.3);
          float rDist = length(rf);
          float ring = smoothstep(0.06, 0.0, abs(rDist - rPhase * 0.48)) * (1.0 - rPhase);
          reflectedLight.indirectSpecular += vec3(ring * 0.16 * uPuddle * uUnifyRain);
        }
        `
      );
  };
  mat.needsUpdate = true;
}

/**
 * Recursively applies shared weathering/wetness/damp shader unification across an Object3D tree.
 */
export function unifyObjectMaterials(root: THREE.Object3D, preset: UnifyPreset = 'prop'): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.material) return;
    if (Array.isArray(m.material)) {
      m.material.forEach((mt) => applyMaterialUnify(mt, preset));
    } else {
      applyMaterialUnify(m.material, preset);
    }
  });
}
