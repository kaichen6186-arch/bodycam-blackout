import { Pass } from 'postprocessing';
import * as THREE from 'three';

/**
 * Renders the first-person weapon viewmodel into the active HDR render target
 * after clearing only the depth buffer — preventing wall clipping while keeping
 * full HDR bloom, ACES tone mapping, and bodycam lens distortion on the weapon.
 */
export class ViewmodelRenderPass extends Pass {
  private vmScene: THREE.Scene | null;
  private vmCamera: THREE.Camera | null;
  public active = true;

  constructor(vmScene: THREE.Scene | null = null, vmCamera: THREE.Camera | null = null) {
    super('ViewmodelRenderPass');
    this.vmScene = vmScene;
    this.vmCamera = vmCamera;
    this.needsSwap = false;
  }

  setSceneAndCamera(scene: THREE.Scene | null, camera: THREE.Camera | null): void {
    this.vmScene = scene;
    this.vmCamera = camera;
  }

  override render(
    renderer: THREE.WebGLRenderer,
    inputBuffer: THREE.WebGLRenderTarget
  ): void {
    if (!this.active || !this.vmScene || !this.vmCamera) return;
    const prevAutoClear = renderer.autoClear;
    const prevTarget = renderer.getRenderTarget();
    renderer.autoClear = false;
    renderer.setRenderTarget(this.renderToScreen ? null : inputBuffer);
    renderer.clearDepth();
    renderer.render(this.vmScene, this.vmCamera);
    renderer.autoClear = prevAutoClear;
    renderer.setRenderTarget(prevTarget);
  }
}
