import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  SMAAPreset,
  ToneMappingEffect,
  ToneMappingMode,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { GodraysPass, GodraysUpsampleQuality } from 'three-good-godrays';
import { GameSettings } from '../types/settings';
import { ExposureEffect } from './ExposureEffect';
import { BodycamOpticsEffect, BodycamOpticsParams } from './BodycamOpticsEffect';
import { ViewmodelRenderPass } from './ViewmodelRenderPass';
import { installAtmosphereFog } from './AtmosphereFog';
import { damp } from '../core/MathUtils';

export interface TelemetryStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  exposure: number;
}

export class RenderPipeline {
  public readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private n8aoPass: N8AOPostPass | null = null;
  private n8aoAvailable = true;
  private godraysPass: GodraysPass | null = null;
  private godraysLight: THREE.DirectionalLight | THREE.PointLight | null = null;
  private godraysOpts: { color?: number; maxDensity?: number; density?: number } = {};
  private vmPass: ViewmodelRenderPass;
  private bloomEffect: BloomEffect;
  private exposureEffect: ExposureEffect;
  private tonemapEffect: ToneMappingEffect;
  private smaaEffect: SMAAEffect;
  private opticsEffect: BodycamOpticsEffect;
  private exposurePass: EffectPass;
  private postEffectPass: EffectPass;
  private smaaPass: EffectPass;
  private opticsPass: EffectPass;

  private worldScene: THREE.Scene;
  private worldCamera: THREE.PerspectiveCamera;
  private settings: GameSettings;

  private currentExposure = 1.05;
  private targetExposure = 1.05;

  private frameAccum = 0;
  private frameCount = 0;
  public telemetry: TelemetryStats = {
    fps: 60,
    frameMs: 16.6,
    drawCalls: 0,
    triangles: 0,
    exposure: 1.05,
  };

  constructor(
    canvas: HTMLCanvasElement,
    worldScene: THREE.Scene,
    worldCamera: THREE.PerspectiveCamera,
    settings: GameSettings
  ) {
    installAtmosphereFog();

    this.worldScene = worldScene;
    this.worldCamera = worldCamera;
    this.settings = settings;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);

    this.composer = new EffectComposer(this.renderer, {
      frameBufferType: THREE.HalfFloatType,
    });

    this.renderPass = new RenderPass(worldScene, worldCamera);
    this.composer.addPass(this.renderPass);

    // N8AO contact shadows (scales from off on LOW -> full-res 16/8 on MAX!)
    try {
      this.n8aoPass = new N8AOPostPass(worldScene, worldCamera, w, h);
      this.n8aoPass.configuration.aoRadius = 1.85;
      this.n8aoPass.configuration.distanceFalloff = 1.15;
      this.n8aoPass.configuration.intensity = 2.85;
      this.n8aoPass.configuration.halfRes = true;
      this.n8aoPass.configuration.gammaCorrection = false;
      this.n8aoPass.configuration.aoSamples = 10;
      this.n8aoPass.configuration.denoiseSamples = 4;
      this.composer.addPass(this.n8aoPass);
    } catch (err) {
      console.warn('N8AO unavailable, continuing without AO pass:', err);
      this.n8aoAvailable = false;
      this.n8aoPass = null;
    }

    this.vmPass = new ViewmodelRenderPass();
    this.composer.addPass(this.vmPass);

    // Exposure runs BEFORE Bloom so auto-exposure spikes & blown skies actually glow!
    this.exposureEffect = new ExposureEffect();
    this.exposurePass = new EffectPass(worldCamera, this.exposureEffect);
    this.composer.addPass(this.exposurePass);

    this.bloomEffect = new BloomEffect({
      luminanceThreshold: 1.05,
      luminanceSmoothing: 0.38,
      intensity: settings.graphics.bloomIntensity,
      mipmapBlur: true,
    });

    this.tonemapEffect = new ToneMappingEffect({
      mode: ToneMappingMode.ACES_FILMIC,
    });

    this.postEffectPass = new EffectPass(
      worldCamera,
      this.bloomEffect,
      this.tonemapEffect
    );
    this.composer.addPass(this.postEffectPass);

    this.smaaEffect = new SMAAEffect({ preset: SMAAPreset.HIGH });
    this.smaaPass = new EffectPass(worldCamera, this.smaaEffect);
    this.composer.addPass(this.smaaPass);

    this.opticsEffect = new BodycamOpticsEffect();
    this.opticsPass = new EffectPass(worldCamera, this.opticsEffect);
    this.composer.addPass(this.opticsPass);

    this.applySettings(settings);
    this.resize(w, h);
  }

  getMaxAnisotropy(): number {
    return this.renderer.capabilities.getMaxAnisotropy();
  }

  setWorldScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    this.worldScene = scene;
    this.worldCamera = camera;
    this.renderPass.mainScene = scene;
    this.renderPass.mainCamera = camera;
    if (this.n8aoPass) {
      this.n8aoPass.scene = scene;
      this.n8aoPass.camera = camera;
    }
    this.exposurePass.mainCamera = camera;
    this.postEffectPass.mainCamera = camera;
    this.smaaPass.mainCamera = camera;
    this.opticsPass.mainCamera = camera;
    this.setGodraysLight(null);
  }

  /**
   * Attaches real raymarched volumetric godrays (`three-good-godrays`) to a shadowed
   * DirectionalLight or PointLight when enabled on ULTRA / MAX presets.
   */
  setGodraysLight(
    light: THREE.DirectionalLight | THREE.PointLight | null,
    opts: { color?: number; maxDensity?: number; density?: number } = {}
  ): void {
    if (this.godraysPass) {
      this.composer.removePass(this.godraysPass);
      this.godraysPass.dispose();
      this.godraysPass = null;
    }
    this.godraysLight = light;
    this.godraysOpts = opts;

    if (!light || !this.settings.graphics.godrays || !this.settings.graphics.volumetrics) {
      return;
    }

    try {
      const isMax = this.settings.graphics.preset === 'max';
      const gr = new GodraysPass(light, this.worldCamera, {
        density: opts.density ?? 1 / 72,
        maxDensity: opts.maxDensity ?? 0.48,
        distanceAttenuation: 1.55,
        color: new THREE.Color(opts.color ?? 0xeef4fa),
        raymarchSteps: isMax ? 24 : 16,
        blur: true,
        gammaCorrection: false,
        resolutionScale: isMax ? 0.35 : 0.25,
        upsampleQuality: isMax ? GodraysUpsampleQuality.HIGH : GodraysUpsampleQuality.LOW,
      });
      // Insert right before ViewmodelRenderPass so shafts sit behind the player's rifle!
      const vmIdx = this.composer.passes.indexOf(this.vmPass);
      if (vmIdx >= 0) {
        this.composer.addPass(gr, vmIdx);
      } else {
        this.composer.addPass(gr);
      }
      this.godraysPass = gr;
      const dbSize = new THREE.Vector2();
      this.renderer.getDrawingBufferSize(dbSize);
      gr.setSize(Math.max(2, Math.floor(dbSize.x)), Math.max(2, Math.floor(dbSize.y)));
    } catch (err) {
      console.warn('GodraysPass unavailable on this GPU/driver, continuing gracefully:', err);
      this.godraysPass = null;
    }
  }

  setViewmodelScene(scene: THREE.Scene | null, camera: THREE.Camera | null): void {
    this.vmPass.setSceneAndCamera(scene, camera);
    this.vmPass.active = Boolean(scene && camera);
  }

  applySettings(settings: GameSettings): void {
    this.settings = settings;
    const baseDpr = Math.min(window.devicePixelRatio || 1, 1.4);
    const maxCap = settings.graphics.preset === 'max' ? 1.35 : settings.graphics.preset === 'ultra' ? 1.2 : 1.0;
    const scale = Math.max(0.5, Math.min(1.5, settings.graphics.resolutionScale));
    this.renderer.setPixelRatio(Math.min(baseDpr, scale, maxCap));

    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type =
      settings.graphics.shadowQuality === 'low'
        ? THREE.PCFShadowMap
        : THREE.PCFSoftShadowMap;

    // N8AO quality scaling (MAX = full-res 16/8; ULTRA = half-res 10/4; HIGH = 6/2; LOW = off)
    if (this.n8aoPass && this.n8aoAvailable) {
      const ao = settings.graphics.aoQuality;
      this.n8aoPass.enabled = ao !== 'off';
      if (ao === 'low') {
        this.n8aoPass.configuration.halfRes = true;
        this.n8aoPass.configuration.aoSamples = 4;
        this.n8aoPass.configuration.denoiseSamples = 2;
        this.n8aoPass.configuration.aoRadius = 1.25;
        this.n8aoPass.configuration.intensity = 2.0;
      } else if (ao === 'high') {
        this.n8aoPass.configuration.halfRes = true;
        this.n8aoPass.configuration.aoSamples = 6;
        this.n8aoPass.configuration.denoiseSamples = 2;
        this.n8aoPass.configuration.aoRadius = 1.45;
        this.n8aoPass.configuration.intensity = 2.35;
      } else if (ao === 'ultra') {
        this.n8aoPass.configuration.halfRes = true;
        this.n8aoPass.configuration.aoSamples = 10;
        this.n8aoPass.configuration.denoiseSamples = 4;
        this.n8aoPass.configuration.aoRadius = 1.7;
        this.n8aoPass.configuration.intensity = 2.75;
      } else if (ao === 'max') {
        this.n8aoPass.configuration.halfRes = false;
        this.n8aoPass.configuration.aoSamples = 12;
        this.n8aoPass.configuration.denoiseSamples = 6;
        this.n8aoPass.configuration.aoRadius = 0.90;
        this.n8aoPass.configuration.intensity = 3.35;
      }
    }

    this.bloomEffect.blendMode.opacity.value = settings.graphics.bloom
      ? Math.max(0, Math.min(1.5, settings.graphics.bloomIntensity))
      : 0;

    this.smaaPass.enabled = settings.graphics.smaa;

    if (this.godraysLight) {
      this.setGodraysLight(this.godraysLight, this.godraysOpts);
    }

    this.resize(window.innerWidth, window.innerHeight);
  }

  resize(width: number, height: number): void {
    const w = Math.max(2, Math.floor(width));
    const h = Math.max(2, Math.floor(height));
    this.worldCamera.aspect = w / h;
    this.worldCamera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    // CRITICAL: Lock AO & godrays buffers to actual drawingBuffer size so ZERO ghost offset occurs at ANY DPR!
    const dbSize = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(dbSize);
    const dw = Math.max(2, Math.floor(dbSize.x));
    const dh = Math.max(2, Math.floor(dbSize.y));
    if (this.n8aoPass) this.n8aoPass.setSize(dw, dh);
    if (this.godraysPass) this.godraysPass.setSize(dw, dh);
  }

  updateExposure(
    dt: number,
    baseExposure: number,
    zoneBrightness: number,
    lookingUpAmount: number,
    flashlightOn: boolean,
    muzzleFlashSpike: number
  ): number {
    const evMult = Math.pow(2, this.settings.bodycam.exposureBias * 0.65);
    if (!this.settings.bodycam.autoExposure) {
      this.targetExposure = baseExposure * evMult;
    } else {
      const perceivedLight =
        zoneBrightness * 0.85 +
        Math.max(0, lookingUpAmount) * 0.55 * zoneBrightness +
        (flashlightOn ? 0.14 : 0) +
        muzzleFlashSpike * 0.9;
      const desired = baseExposure * Math.pow(1.0 / Math.max(0.28, perceivedLight), 0.34) * evMult;
      this.targetExposure = Math.max(0.58, Math.min(1.62, desired));
    }
    this.currentExposure = damp(this.currentExposure, this.targetExposure, 2.6, dt);
    return this.currentExposure;
  }

  render(
    dt: number,
    flashbang: number,
    damageFlash: number,
    nvgMode: number,
    optics: BodycamOpticsParams
  ): void {
    this.exposureEffect.setParams(this.currentExposure, flashbang, damageFlash, nvgMode);
    this.opticsEffect.updateParams({
      ...optics,
      halation: this.settings.bodycam.lensHalation,
      aspect: this.worldCamera.aspect || 1.6,
    });

    this.composer.render(dt);

    this.frameAccum += dt;
    this.frameCount++;
    if (this.frameAccum >= 0.35) {
      const avgDt = this.frameAccum / Math.max(1, this.frameCount);
      this.telemetry.fps = Math.round(1 / Math.max(0.001, avgDt));
      this.telemetry.frameMs = Math.round(avgDt * 10000) / 10;
      this.telemetry.drawCalls = this.renderer.info.render.calls;
      this.telemetry.triangles = this.renderer.info.render.triangles;
      this.telemetry.exposure = Math.round(this.currentExposure * 100) / 100;
      this.frameAccum = 0;
      this.frameCount = 0;
    }
  }

  setN8AOEnabled(enabled: boolean): void {
    if (this.n8aoPass && this.n8aoAvailable) {
      this.n8aoPass.enabled = enabled;
    }
  }

  dispose(): void {
    if (this.godraysPass) this.godraysPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
