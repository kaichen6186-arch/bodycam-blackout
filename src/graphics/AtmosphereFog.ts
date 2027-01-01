import * as THREE from 'three';

/**
 * Installs realistic exponential height fog + directional overcast/sun Mie
 * forward-scattering haze onto Three.js's global FogExp2 shader chunks.
 * Uses `transpose(mat3(viewMatrix)) * mvPosition.xyz` so it compiles cleanly on
 * EVERY Three.js material (MeshStandard, Sprite, Points, Line) with ZERO errors!
 */
let installed = false;

export function installAtmosphereFog(): void {
  if (installed) return;
  installed = true;

  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
  #ifdef USE_FOG
    varying float vFogDepth;
    varying vec3 vAtmRelPos;
  #endif
  `;

  THREE.ShaderChunk.fog_vertex = /* glsl */ `
  #ifdef USE_FOG
    vFogDepth = - mvPosition.z;
    vAtmRelPos = transpose( mat3( viewMatrix ) ) * mvPosition.xyz;
  #endif
  `;

  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
  #ifdef USE_FOG
    uniform vec3 fogColor;
    varying float vFogDepth;
    varying vec3 vAtmRelPos;
    #ifdef FOG_EXP2
      uniform float fogDensity;
    #else
      uniform float fogNear;
      uniform float fogFar;
    #endif
  #endif
  `;

  THREE.ShaderChunk.fog_fragment = /* glsl */ `
  #ifdef USE_FOG
    vec3 atmWp = cameraPosition + vAtmRelPos;
    #ifdef FOG_EXP2
      float atmHeight = exp( -max( 0.0, atmWp.y - 1.2 ) * 0.065 );
      float atmDensity = fogDensity * mix( 0.36, 1.18, atmHeight );
      float fogFactor = 1.0 - exp( - atmDensity * atmDensity * vFogDepth * vFogDepth );
    #else
      float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
    #endif
    vec3 atmViewDir = normalize( vAtmRelPos + vec3( 0.0, 0.0001, 0.0 ) );
    float atmMie = pow( max( dot( atmViewDir, normalize( vec3( 0.55, 0.36, -0.75 ) ) ), 0.0 ), 4.0 );
    // Only add bright milky Mie glow on bright overcast/daytime fog (never bleach dark night/dusk!)
    float isDayFog = smoothstep( 0.85, 1.45, fogColor.r + fogColor.g + fogColor.b );
    vec3 atmFinalFog = mix( fogColor, vec3( 0.96, 0.98, 1.02 ), atmMie * 0.30 * isDayFog );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, atmFinalFog, clamp( fogFactor, 0.0, 0.94 ) );
  #endif
  `;
}
