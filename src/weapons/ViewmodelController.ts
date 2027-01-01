import * as THREE from 'three';
import { ComputedWeaponStats, WeaponDefinition, WeaponLoadoutConfig } from '../types/weapons';
import { GameSettings } from '../types/settings';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { BuiltWeaponModel, buildWeaponModel } from './WeaponModelBuilder';
import { SpringDamper1D, SpringDamper3D, clamp, damp } from '../core/MathUtils';
import { PhysicsWorld } from '../world/PhysicsWorld';

export class ViewmodelController {
  public readonly scene = new THREE.Scene();
  public readonly camera = new THREE.PerspectiveCamera(54, window.innerWidth / window.innerHeight, 0.01, 20);
  private mountGroup = new THREE.Group();
  private currentModel: BuiltWeaponModel | null = null;
  private textures: TextureLibrary;

  // Lighting inside viewmodel scene (synced with player's world light zone!)
  private hemiLight = new THREE.HemisphereLight(0xaab8c8, 0x2c2a28, 1.0);
  private keyLight = new THREE.DirectionalLight(0xfff4e6, 1.6);
  private rimLight = new THREE.DirectionalLight(0x9bc4f0, 0.65);
  private muzzleLightVM = new THREE.PointLight(0xffb44c, 0, 5.0);

  // World-space tactical attachments
  public flashlight: THREE.SpotLight;
  public flashlightTarget = new THREE.Object3D();
  private flashlightBounce: THREE.PointLight;
  private flashlightCone: THREE.Mesh;
  public flashlightOn = false;
  public laserOn = true;
  private laserBeam: THREE.Mesh;
  private laserDot: THREE.Sprite;

  // Muzzle flash sprite inside viewmodel
  private muzzleSprite: THREE.Sprite;
  private muzzleTimer = 0;

  // Free-aim deadzone (Unrecord/Bodycam signature feel!)
  public freeAimX = 0; // radians yaw offset relative to camera
  public freeAimY = 0; // radians pitch offset relative to camera

  // Spring-damper physical kinematics
  private recoilPos = new SpringDamper3D(290, 24);
  private recoilRot = new SpringDamper3D(260, 20);
  private swayPos = new SpringDamper3D(140, 16);
  private swayRot = new SpringDamper3D(140, 16);
  private boltKick = new SpringDamper1D(0, 420, 28);
  private pumpOffset = 0;
  private boltActionTimer = 0;

  // Transitions & states
  public adsAmount = 0; // 0 hip -> 1 full ADS
  public scopeBlend = 0; // 0 unscoped -> 1 full optical scope overlay
  public scopeType: 'none' | 'mildot' | 'pso1' = 'none';
  public scopeSwayX = 0;
  public scopeSwayY = 0;
  public currentZoom = 1;
  private sprintBlend = 0;
  private wallPullback = 0;
  private bobPhase = 0;
  private inspectTimer = 0;
  private meleeTimer = 0;
  private swapDip = 0;
  private activeDef: WeaponDefinition | null = null;
  private activeStats: ComputedWeaponStats | null = null;

  constructor(worldScene: THREE.Scene, textures: TextureLibrary) {
    this.textures = textures;
    this.scene.add(this.hemiLight);
    this.scene.add(this.keyLight);
    this.keyLight.position.set(1.6, 2.8, 1.4);
    this.rimLight.position.set(-2.2, 1.2, -1.6);
    this.scene.add(this.rimLight);
    this.scene.add(this.muzzleLightVM);
    this.scene.add(this.mountGroup);

    // Muzzle flash HDR sprite
    const mfMat = new THREE.SpriteMaterial({
      map: textures.muzzleFlashSprite,
      color: new THREE.Color(0xffdf99).multiplyScalar(3.5),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.muzzleSprite = new THREE.Sprite(mfMat);
    this.muzzleSprite.visible = false;
    this.muzzleSprite.scale.set(0.28, 0.28, 1);
    this.scene.add(this.muzzleSprite);

    // World-space tactical flashlight (strong unified cone illuminating dark corridors!)
    this.flashlight = new THREE.SpotLight(0xfff6ea, 0, 64, Math.PI * 0.25, 0.84, 0.85);
    this.flashlight.castShadow = true;
    this.flashlight.shadow.mapSize.set(512, 512);
    this.flashlight.shadow.bias = -0.0005;
    this.flashlight.map = textures.flashlightCookie;
    this.flashlightBounce = new THREE.PointLight(0xdce8f8, 0, 14, 1.6);
    worldScene.add(this.flashlight);
    worldScene.add(this.flashlightTarget);
    worldScene.add(this.flashlightBounce);
    this.flashlight.target = this.flashlightTarget;

    // Soft Fresnel-faded volumetric light cone (no hard polygon edge ever!)
    const coneGeo = new THREE.ConeGeometry(1.35, 6.4, 32, 1, true);
    coneGeo.translate(0, -3.2, 0);
    coneGeo.rotateX(-Math.PI / 2);
    const coneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0xd8e8ff) },
        uOpacity: { value: 0.055 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          // Soft longitudinal fade: bright near lens (vUv.y ~ 1), zero well before cone end (vUv.y ~ 0)
          float along = smoothstep(0.0, 0.72, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
          // Fresnel edge softness so cylinder edges dissolve smoothly into darkness
          vec3 vd = normalize(vViewPos);
          float fres = pow(abs(dot(normalize(vNormalV), vd)), 1.9);
          float a = along * fres * uOpacity;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    this.flashlightCone = new THREE.Mesh(coneGeo, coneMat);
    this.flashlightCone.visible = false;
    worldScene.add(this.flashlightCone);

    // Soft radial Fresnel-faded PEQ-15 green laser beam + impact dot (never looks like a plastic straw!)
    const beamGeo = new THREE.CylinderGeometry(0.0012, 0.0022, 1, 8, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5);
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(0x30ff66) },
        uOpacity: { value: 0.22 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float fade = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.12, vUv.y);
          float a = fade * uOpacity;
          gl_FragColor = vec4(uColor * a * 1.6, a);
        }
      `,
    });
    this.laserBeam = new THREE.Mesh(beamGeo, beamMat);
    this.laserBeam.visible = false;
    worldScene.add(this.laserBeam);

    const dotMat = new THREE.SpriteMaterial({
      map: textures.sparkSprite,
      color: new THREE.Color(0x3aff6c).multiplyScalar(4.2),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.laserDot = new THREE.Sprite(dotMat);
    this.laserDot.scale.set(0.09, 0.09, 1);
    this.laserDot.visible = false;
    worldScene.add(this.laserDot);
  }

  reattachWorldRig(worldScene: THREE.Scene): void {
    worldScene.add(this.flashlight);
    worldScene.add(this.flashlightTarget);
    worldScene.add(this.flashlightBounce);
    worldScene.add(this.flashlightCone);
    worldScene.add(this.laserBeam);
    worldScene.add(this.laserDot);
  }

  equipWeapon(
    def: WeaponDefinition,
    stats: ComputedWeaponStats,
    config: Partial<WeaponLoadoutConfig>,
    skinId: string
  ): void {
    if (this.currentModel) {
      this.mountGroup.remove(this.currentModel.root);
    }
    this.activeDef = def;
    this.activeStats = stats;
    this.currentModel = buildWeaponModel(def, config, skinId, this.textures, true);
    this.mountGroup.add(this.currentModel.root);
    this.swapDip = 1.0;
    this.inspectTimer = 0;
    this.boltActionTimer = 0;
    this.pumpOffset = 0;
    this.freeAimX *= 0.3;
    this.freeAimY *= 0.3;
  }

  updateEnvironmentLighting(zoneBrightness: number, moodColor: THREE.Color, envMap: THREE.Texture | null): void {
    this.scene.environment = envMap;
    const b = clamp(zoneBrightness, 0.12, 1.25);
    // CRITICAL: scale IBL environmentIntensity too so rifles don't glow pale gray in dark tunnels!
    this.scene.environmentIntensity = clamp(0.08 + b * 0.56, 0.08, 0.72);
    this.hemiLight.intensity = 0.04 + b * 0.50;
    this.hemiLight.color.copy(moodColor);
    this.keyLight.intensity = 0.08 + b * 0.90;
    this.rimLight.intensity = 0.06 + b * 0.42;
  }

  resize(width: number, height: number): void {
    this.camera.aspect = Math.max(1, width) / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  applyMouseInput(rawDX: number, rawDY: number, settings: GameSettings, isAds: boolean): { turnYaw: number; turnPitch: number } {
    const sens = 0.0018 * settings.controls.sensitivity * (isAds ? settings.controls.adsSensitivity : 1.0);
    const inv = settings.controls.invertY ? -1 : 1;
    const dYaw = -rawDX * sens;
    const dPitch = -rawDY * sens * inv;

    // Weapon inertia sway impulse
    this.swayRot.impulse(dPitch * 2.2 * settings.bodycam.weaponSway, dYaw * 2.2 * settings.bodycam.weaponSway, dYaw * 1.8 * settings.bodycam.weaponSway);
    this.swayPos.impulse(dYaw * 0.35 * settings.bodycam.weaponSway, -dPitch * 0.35 * settings.bodycam.weaponSway, 0);

    // Subtle Free-Aim lead (keeps laser & barrel tightly aligned with camera center!)
    const maxDeadzone = settings.bodycam.freeAimDeadzone * (isAds ? 0.025 : 0.045);
    if (maxDeadzone < 0.004) {
      this.freeAimX = 0;
      this.freeAimY = 0;
      return { turnYaw: dYaw, turnPitch: dPitch };
    }

    let turnYaw = 0;
    let turnPitch = 0;

    // Camera turning is always primary & immediate so hip-fire aim never lags or drifts off-axis!
    const directShare = isAds ? 0.96 : 0.90;
    turnYaw += dYaw * directShare;
    turnPitch += dPitch * directShare;

    this.freeAimX += dYaw * (1 - directShare);
    this.freeAimY += dPitch * (1 - directShare);

    if (this.freeAimX > maxDeadzone) {
      turnYaw += this.freeAimX - maxDeadzone;
      this.freeAimX = maxDeadzone;
    } else if (this.freeAimX < -maxDeadzone) {
      turnYaw += this.freeAimX + maxDeadzone;
      this.freeAimX = -maxDeadzone;
    }
    const maxY = maxDeadzone * 0.72;
    if (this.freeAimY > maxY) {
      turnPitch += this.freeAimY - maxY;
      this.freeAimY = maxY;
    } else if (this.freeAimY < -maxY) {
      turnPitch += this.freeAimY + maxY;
      this.freeAimY = -maxY;
    }

    return { turnYaw, turnPitch };
  }

  triggerFireRecoil(stats: ComputedWeaponStats, def: WeaponDefinition): void {
    const kick = stats.recoilKickBack;
    this.recoilPos.impulse(
      (Math.random() - 0.5) * kick * 0.45,
      kick * 0.68,
      kick * 5.4
    );
    this.recoilRot.impulse(
      stats.recoilPitch * 10.5,
      (Math.random() - 0.5) * stats.recoilYaw * 8.5,
      (Math.random() - 0.5) * 2.4
    );
    this.boltKick.impulse(1.85);
    this.sprintBlend *= 0.15; // snap level immediately when firing

    this.muzzleTimer = 0.048 * Math.max(0.5, stats.muzzleFlashMult);
    if (def.pumpAction) this.pumpOffset = 0.45;
    if (def.boltAction) this.boltActionTimer = 0.85;
  }

  triggerInspect(): void {
    if (this.inspectTimer <= 0) this.inspectTimer = 2.6;
  }

  triggerMelee(): void {
    this.meleeTimer = 0.38;
  }

  getMuzzleFlashIntensity(): number {
    return this.muzzleTimer > 0 ? Math.min(1, this.muzzleTimer / 0.045) : 0;
  }

  getBarrelRay(worldCamera: THREE.PerspectiveCamera): { origin: THREE.Vector3; dir: THREE.Vector3 } {
    const origin = worldCamera.position.clone();
    // Keep bullets & PEQ-15 laser tightly locked to camera aim center (tiny subtle sway only while hip-firing!)
    const swayScale = this.adsAmount > 0.35 ? 0 : 0.15;
    const localDir = new THREE.Vector3(
      -Math.sin(this.freeAimX) * swayScale,
      Math.sin(this.freeAimY) * swayScale,
      -1
    ).normalize();
    const dir = localDir.applyQuaternion(worldCamera.quaternion).normalize();
    return { origin, dir };
  }

  update(
    dt: number,
    worldCamera: THREE.PerspectiveCamera,
    physics: PhysicsWorld,
    settings: GameSettings,
    state: {
      isAds: boolean;
      isSprinting: boolean;
      isMoving: boolean;
      moveSpeed: number;
      onGround: boolean;
      reloading: boolean;
      reloadProgress: number; // 0..1
      leanAmount: number;
      nvgActive: boolean;
    }
  ): void {
    if (!this.currentModel || !this.activeDef || !this.activeStats) return;

    // ADS transition (snappy curve driven directly by adsTime!)
    const adsTarget = state.isAds && !state.reloading && !state.isSprinting ? 1 : 0;
    const adsLambda = 3.2 / Math.max(0.08, this.activeStats.adsTime);
    this.adsAmount = damp(this.adsAmount, adsTarget, adsLambda, dt);

    // Sprint high-ready pose (snaps back level rapidly when stopping sprint or firing)
    const sprintRate = state.isSprinting && !state.reloading ? 10 : 24;
    this.sprintBlend = damp(this.sprintBlend, state.isSprinting && !state.reloading ? 1 : 0, sprintRate, dt);

    // Swap dip recovery
    this.swapDip = damp(this.swapDip, 0, 10, dt);

    // Smooth camera FOV zoom when ADSing!
    const baseFov = settings.graphics.fov;
    const zoom = this.activeStats.zoom;
    this.currentZoom = zoom;
    const targetFov = baseFov / (1 + (zoom - 1) * this.adsAmount);
    worldCamera.fov = damp(worldCamera.fov, targetFov, Math.max(16, adsLambda * 1.15), dt);
    worldCamera.updateProjectionMatrix();

    // Always smoothly recenter free-aim inertia in both hip-fire and ADS so laser/aim never drift!
    this.freeAimX = damp(this.freeAimX, 0, state.isAds ? 18 : 11, dt);
    this.freeAimY = damp(this.freeAimY, 0, state.isAds ? 18 : 11, dt);

    // Sniper optical scope overlay transition (hides 3D scope tube when eye reaches lens!)
    this.scopeType = this.currentModel.scopeType;
    const scopeTarget =
      this.scopeType !== 'none' &&
      this.adsAmount > 0.62 &&
      this.boltActionTimer <= 0.15 &&
      !state.reloading
        ? 1
        : 0;
    this.scopeBlend = damp(this.scopeBlend, scopeTarget, 22, dt);
    this.mountGroup.visible = this.scopeBlend < 0.55;
    this.scopeSwayX = Math.sin(this.bobPhase * 0.7) * 0.004 + this.recoilRot.y.value * 0.08;
    this.scopeSwayY = Math.cos(this.bobPhase * 1.1) * 0.003 - this.recoilRot.x.value * 0.08;

    // Wall proximity collision pullback
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(worldCamera.quaternion).normalize();
    const wallHit = physics.raycastWorld(worldCamera.position, fwd, 0.95);
    const targetPull = wallHit && wallHit.distance < 0.85 ? clamp((0.85 - wallHit.distance) / 0.65, 0, 1) : 0;
    this.wallPullback = damp(this.wallPullback, targetPull, 16, dt);

    // Headbob / weapon walk sway
    const bobScale = settings.bodycam.headbob * (1 - this.adsAmount * 0.85);
    if (state.isMoving && state.onGround) {
      this.bobPhase += dt * (state.isSprinting ? 9.6 : 7.8);
    } else {
      this.bobPhase += dt * 1.4; // subtle breathing idle
    }
    const moveAmp = state.isMoving && state.onGround ? (state.isSprinting ? 0.010 : 0.007) : 0.0016;
    const bobX = Math.cos(this.bobPhase) * moveAmp * bobScale;
    const bobY = Math.sin(this.bobPhase * 2) * moveAmp * 0.72 * bobScale;

    // Update springs
    this.recoilPos.update(dt);
    this.recoilRot.update(dt);
    this.swayPos.update(dt);
    this.swayRot.update(dt);
    this.boltKick.update(dt);

    // Reload choreography
    let relX = 0, relY = 0, relZ = 0, relPitch = 0, relRoll = 0;
    if (state.reloading) {
      const p = state.reloadProgress;
      const bell = Math.sin(p * Math.PI);
      relY = -bell * 0.075;
      relX = -bell * 0.035;
      relZ = bell * 0.04;
      relPitch = -0.32 * bell;
      relRoll = 0.58 * bell;
      // Drop magazine smoothly during middle of reload
      const magDrop = p > 0.14 && p < 0.68 ? Math.sin(((p - 0.14) / 0.54) * Math.PI) : 0;
      this.currentModel.magGroup.position.y = -magDrop * 0.18;
      this.currentModel.magGroup.position.x = -magDrop * 0.05;
    } else {
      this.currentModel.magGroup.position.set(0, 0, 0);
    }

    // Weapon Inspect tilt (`I`)
    let insRoll = 0, insYaw = 0, insX = 0, insY = 0;
    if (this.inspectTimer > 0) {
      this.inspectTimer = Math.max(0, this.inspectTimer - dt);
      const t = Math.sin((1 - this.inspectTimer / 2.6) * Math.PI);
      insRoll = -0.78 * t;
      insYaw = 0.42 * t;
      insX = -0.045 * t;
      insY = 0.025 * t;
    }

    // Melee bash lunge (`V`)
    let melZ = 0, melYaw = 0, melRoll = 0;
    if (this.meleeTimer > 0) {
      this.meleeTimer = Math.max(0, this.meleeTimer - dt);
      const t = Math.sin((this.meleeTimer / 0.38) * Math.PI);
      melZ = -0.22 * t;
      melYaw = 0.62 * t;
      melRoll = 0.4 * t;
    }

    // Pump / Bolt-action animation
    if (this.pumpOffset > 0) {
      this.pumpOffset = Math.max(0, this.pumpOffset - dt * 1.6);
      const pp = Math.sin(this.pumpOffset / 0.45 * Math.PI);
      this.currentModel.pumpGroup.position.z = pp * 0.09;
    } else {
      this.currentModel.pumpGroup.position.z = 0;
    }
    if (this.boltActionTimer > 0) {
      this.boltActionTimer = Math.max(0, this.boltActionTimer - dt);
      const bp = Math.sin((this.boltActionTimer / 0.85) * Math.PI);
      this.currentModel.boltGroup.position.z = bp * 0.075;
      this.currentModel.boltGroup.rotation.z = bp * 0.65;
    } else {
      this.currentModel.boltGroup.position.z = clamp(this.boltKick.value, 0, 1) * 0.055;
      this.currentModel.boltGroup.rotation.z = 0;
    }

    // Blend hipfire -> optic-aligned ADS position using per-weapon calibrated adsZ & reticleOffsetY!
    const hip = this.activeDef.hipPosition;
    const adsX = 0;
    const adsY = -this.currentModel.reticleOffsetY;
    const adsZ = this.currentModel.adsZ;

    const px = hip[0] + (adsX - hip[0]) * this.adsAmount + bobX + this.swayPos.x.value * 0.014 + this.recoilPos.x.value + relX + insX - this.sprintBlend * 0.048;
    const py = hip[1] + (adsY - hip[1]) * this.adsAmount + bobY + this.swayPos.y.value * 0.014 + this.recoilPos.y.value + relY + insY - this.sprintBlend * 0.032 - this.swapDip * 0.24 - this.wallPullback * 0.06;
    const pz = hip[2] + (adsZ - hip[2]) * this.adsAmount + this.recoilPos.z.value + relZ + melZ + this.wallPullback * 0.24;

    this.mountGroup.position.set(px, py, pz);

    const hipCantZ = (1 - this.adsAmount) * 0.025;
    const rotX = this.freeAimY * (1 - this.adsAmount * 0.9) + this.recoilRot.x.value + this.swayRot.x.value * 0.02 + relPitch + this.sprintBlend * 0.32 + this.wallPullback * 0.42;
    const rotY = this.freeAimX * (1 - this.adsAmount * 0.9) + this.recoilRot.y.value + this.swayRot.y.value * 0.02 + insYaw + melYaw + this.sprintBlend * 0.30;
    const rotZ = hipCantZ + this.recoilRot.z.value + this.swayRot.z.value * 0.03 + relRoll + insRoll + melRoll - state.leanAmount * 0.1 - this.sprintBlend * 0.18;

    this.mountGroup.rotation.set(rotX, rotY, rotZ);

    // Muzzle flash sprite + dynamic room light
    if (this.muzzleTimer > 0) {
      this.muzzleTimer = Math.max(0, this.muzzleTimer - dt);
      const mp = new THREE.Vector3();
      this.currentModel.muzzlePoint.getWorldPosition(mp);
      this.muzzleSprite.visible = true;
      this.muzzleSprite.position.copy(mp);
      const sc = (0.22 + Math.random() * 0.16) * (this.activeStats.muzzleFlashMult);
      this.muzzleSprite.scale.set(sc, sc, 1);
      (this.muzzleSprite.material as THREE.SpriteMaterial).rotation = Math.random() * Math.PI * 2;
      this.muzzleLightVM.intensity = 6.5 * this.activeStats.muzzleFlashMult;
      this.muzzleLightVM.position.copy(mp);
    } else {
      this.muzzleSprite.visible = false;
      this.muzzleLightVM.intensity = 0;
    }

    // Update world-space tactical flashlight (wide feathered spill + punchy throw in dark corridors!)
    const barrelRay = this.getBarrelRay(worldCamera);
    if (this.flashlightOn) {
      this.flashlight.intensity = state.nvgActive ? 6.5 : 240;
      this.flashlight.angle = state.nvgActive ? Math.PI * 0.36 : Math.PI * 0.30;
      this.flashlight.penumbra = state.nvgActive ? 0.90 : 0.82;
      this.flashlight.castShadow = !state.nvgActive;
      this.flashlight.position.copy(worldCamera.position).addScaledVector(barrelRay.dir, 0.28);
      this.flashlightTarget.position.copy(worldCamera.position).addScaledVector(barrelRay.dir, 18);
      const cHit = physics.raycastWorld(this.flashlight.position, barrelRay.dir, 18);
      if (!state.nvgActive) {
        this.flashlightBounce.intensity = 3.2;
        if (cHit && cHit.distance < 6.0) {
          this.flashlightBounce.position.copy(cHit.point).addScaledVector(cHit.normal, 1.25);
        } else {
          this.flashlightBounce.position.copy(worldCamera.position).addScaledVector(barrelRay.dir, 1.85);
        }
        if (this.flashlightBounce.position.y < 1.35) this.flashlightBounce.position.y = 1.35;
      } else {
        this.flashlightBounce.intensity = 0;
      }
      this.flashlightCone.visible = settings.graphics.volumetrics && !state.nvgActive;
      this.flashlightCone.position.copy(this.flashlight.position);
      this.flashlightCone.lookAt(this.flashlightTarget.position);
      const cScale = cHit ? Math.max(0.25, Math.min(1.0, cHit.distance / 6.4)) : 1.0;
      this.flashlightCone.scale.set(cScale, cScale, cScale);
      const coneU = (this.flashlightCone.material as THREE.ShaderMaterial).uniforms;
      if (coneU?.uOpacity) coneU.uOpacity.value = 0.30;
    } else {
      this.flashlight.intensity = 0;
      this.flashlightBounce.intensity = 0;
      this.flashlight.castShadow = false;
      this.flashlightCone.visible = false;
    }

    // Update world-space PEQ-15 green laser beam & surface dot!
    if (this.activeStats.hasLaser && this.laserOn) {
      let lOrigin: THREE.Vector3;
      if (this.currentModel.laserPoint) {
        // Project the physical PEQ-15 emitter from viewmodelCamera (62° FOV) -> NDC -> worldCamera (96° FOV)
        // so the green laser ALWAYS shoots pixel-perfectly out of the mounted PEQ-15 lens at any FOV/recoil/sway!
        this.scene.updateMatrixWorld(true);
        const vmPt = new THREE.Vector3();
        this.currentModel.laserPoint.getWorldPosition(vmPt);
        const ndc = vmPt.clone().project(this.camera);
        if (Number.isFinite(ndc.x) && Number.isFinite(ndc.y) && ndc.z > -1 && ndc.z < 1) {
          const worldPt = new THREE.Vector3(ndc.x, ndc.y, 0.5).unproject(worldCamera);
          const rayDir = worldPt.sub(worldCamera.position).normalize();
          lOrigin = worldCamera.position.clone().addScaledVector(rayDir, 0.52);
        } else {
          const right = new THREE.Vector3(1, 0, 0).applyQuaternion(worldCamera.quaternion);
          const up = new THREE.Vector3(0, 1, 0).applyQuaternion(worldCamera.quaternion);
          lOrigin = worldCamera.position.clone().addScaledVector(right, 0.14).addScaledVector(up, -0.09).addScaledVector(barrelRay.dir, 0.48);
        }
      } else {
        const right = new THREE.Vector3(1, 0, 0).applyQuaternion(worldCamera.quaternion);
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(worldCamera.quaternion);
        lOrigin = worldCamera.position.clone().addScaledVector(right, 0.14).addScaledVector(up, -0.09).addScaledVector(barrelRay.dir, 0.48);
      }

      const hit = physics.raycastWorld(barrelRay.origin, barrelRay.dir, 90);
      const endPt = hit ? hit.point : barrelRay.origin.clone().addScaledVector(barrelRay.dir, 80);
      const dist = lOrigin.distanceTo(endPt);

      this.laserBeam.visible = true;
      this.laserBeam.position.copy(lOrigin);
      this.laserBeam.lookAt(endPt);
      this.laserBeam.scale.set(1, 1, Math.max(0.05, dist));
      const bMat = this.laserBeam.material as THREE.ShaderMaterial;
      if (bMat.uniforms?.uOpacity) {
        bMat.uniforms.uOpacity.value = state.nvgActive ? 0.52 : 0.24;
        bMat.uniforms.uColor.value.setHex(state.nvgActive ? 0xa8ffe0 : 0x30ff66);
      }

      this.laserDot.visible = Boolean(hit);
      if (hit) {
        this.laserDot.position.copy(hit.point).addScaledVector(hit.normal, 0.02);
        const s = clamp(0.06 + dist * 0.007, 0.08, 0.28);
        this.laserDot.scale.set(s, s, 1);
      }
    } else {
      this.laserBeam.visible = false;
      this.laserDot.visible = false;
    }
  }
}
