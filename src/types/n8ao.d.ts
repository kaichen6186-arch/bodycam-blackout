declare module 'n8ao' {
  import { Pass } from 'postprocessing';
  import * as THREE from 'three';

  export interface N8AOConfiguration {
    aoRadius: number;
    distanceFalloff: number;
    intensity: number;
    halfRes: boolean;
    gammaCorrection: boolean;
    aoSamples: number;
    denoiseSamples: number;
    denoiseRadius?: number;
    color?: THREE.Color;
    screenSpaceRadius?: boolean;
  }

  export class N8AOPostPass extends Pass {
    scene: THREE.Scene;
    camera: THREE.Camera;
    configuration: N8AOConfiguration;
    constructor(scene: THREE.Scene, camera: THREE.Camera, width?: number, height?: number);
    setSize(width: number, height: number): void;
  }
}
