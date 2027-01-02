import * as THREE from 'three';
import { GameSettings } from '../types/settings';
import {
  HitZone,
  MapId,
  MatchConfig,
  MatchSummary,
  PlayerProfile,
  ScoreboardRow,
  SquadOrder,
  TeamId,
  ZombieArchetype,
} from '../types/game';
import { ComputedWeaponStats, WeaponDefinition } from '../types/weapons';
import { StorageManager } from '../core/StorageManager';
import { InputManager } from '../core/InputManager';
import { bus } from '../core/EventBus';
import { getTextureLibrary, TextureLibrary, upgradeLibraryWithScannedPBR } from '../graphics/ProceduralTextures';
import { buildEnvironment, EnvironmentRig } from '../graphics/EnvironmentBuilder';
import { DetectedHardwareInfo, detectHardwarePreset } from '../graphics/HardwareDetect';
import { RenderPipeline } from '../graphics/RenderPipeline';
import { updateUnifyTime } from '../graphics/MaterialUnify';
import { AssetManager } from '../assets/AssetManager';
import { BodycamAudioEngine } from '../audio/BodycamAudioEngine';
import { SoundBank } from '../audio/SoundBank';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { BuiltMap } from '../world/MapBuilder';
import { buildMillworksMap } from '../world/maps/millworksMap';
import { buildPripyatMap } from '../world/maps/pripyatMap';
import { buildQuarantineMap } from '../world/maps/quarantineMap';
import { buildRangeMap } from '../world/maps/rangeMap';
import { ViewmodelController } from '../weapons/ViewmodelController';
import { BallisticsSystem } from '../weapons/BallisticsSystem';
import { buildWeaponModel } from '../weapons/WeaponModelBuilder';
import { prewarmBossModels } from '../entities/CharacterModelBuilder';
import { PlayerController } from '../entities/PlayerController';
import { BotAIController, BotEntity, TargetableEntity } from '../entities/BotAIController';
import { ZombieAIController } from '../entities/ZombieAIController';
import { ALPHA_BOT_NAMES, SYNDICATE_BOT_NAMES, getRankFromXp } from '../data/ranksData';
import { CONTRACTS, computeWeaponStats } from '../data/attachmentsData';
import { getWeaponById } from '../data/weaponsData';
import { applyQualityPreset } from '../types/settings';
import { clamp, damp } from '../core/MathUtils';

export type EngineScreen = 'menu' | 'loading' | 'playing' | 'paused' | 'summary';

export class GameEngine {
  public readonly canvas: HTMLCanvasElement;
  public settings: GameSettings;
  public profile: PlayerProfile;
  public readonly input: InputManager;
  public readonly audio: BodycamAudioEngine;
  public readonly sound: SoundBank;
  public readonly pipeline: RenderPipeline;
  public readonly textures: TextureLibrary;

  public screen: EngineScreen = 'menu';
  public detectedHardware: DetectedHardwareInfo | null = null;
  public loadingProgress = 0;
  public loadingStage = '';
  public loadingMapName = '';
  public currentConfig: MatchConfig = {
    mode: 'tdm',
    map: 'millworks',
    difficulty: 'veteran',
    teamSize: 5,
    scoreLimit: 40,
    timeLimitSeconds: 480,
    allyBotsZombies: 2,
    timeOfDay: 'default',
  };

  // Menu / Armory 3D Workbench scene
  private menuScene = new THREE.Scene();
  private menuCamera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.05, 40);
  private workbenchPivot = new THREE.Group();
  private workbenchWeaponMesh: THREE.Object3D | null = null;
  private workbenchStands = new THREE.Group();
  private menuEnv: EnvironmentRig;
  public orbitYaw = 0.28;
  public orbitPitch = 0.14;
  public orbitZoom = 1.75;
  public inspectWeaponId = 'mk18';

  // Active Match scenes & controllers
  private worldScene = new THREE.Scene();
  private worldCamera = new THREE.PerspectiveCamera(96, window.innerWidth / window.innerHeight, 0.06, 280);
  private physics = new PhysicsWorld();
  private activeMap: BuiltMap | null = null;
  private activeEnv: EnvironmentRig | null = null;
  public vm: ViewmodelController;
  private ballistics: BallisticsSystem;
  public player: PlayerController;
  public botAI: BotAIController;
  public zombieAI: ZombieAIController;

  // Match telemetry & state
  private rafId = 0;
  private lastTime = 0;
  private elapsedTime = 0;
  private killFeedCounter = 0;
  public matchTime = 0;
  public alphaScore = 0;
  public syndicateScore = 0;
  public playerKills = 0;
  public playerDeaths = 0;
  public playerHeadshots = 0;
  public playerShotsFired = 0;
  public playerShotsHit = 0;
  public zombiePoints = 500;
  public zombieWave = 0;
  public zombiesToSpawn = 0;
  public zombieSpawnTimer = 0;
  public zombieIntermission = 0;
  public zombieIsBlackout = false;
  public bossesKilledThisMatch = 0;
  public rangeBlackout = false;
  private matchEndedFlag = false;
  private hitRaycaster = new THREE.Raycaster();
  private signalGlitch = 0;

  // Menu camera mode (shifted slightly when Armory is open for hero turntable)
  public armoryFocus = false;
  public hudModalOpen = false;
  public shopPaused = false;
  private userDismissedFullscreen = false;
  private hadPointerLockInMatch = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.settings = StorageManager.loadSettings();
    this.profile = StorageManager.loadProfile();
    this.inspectWeaponId = this.profile.equippedPrimary;

    this.input = new InputManager(canvas, this.settings);
    this.audio = new BodycamAudioEngine(this.settings.audio);
    this.sound = new SoundBank(this.audio);
    this.pipeline = new RenderPipeline(canvas, this.menuScene, this.menuCamera, this.settings);
    this.runAutoDetectPreset(!StorageManager.hasSavedSettings());
    this.textures = getTextureLibrary(this.pipeline.getMaxAnisotropy());
    upgradeLibraryWithScannedPBR(this.textures, (name) => AssetManager.get().getTexture(name));

    this.menuEnv = buildEnvironment(this.pipeline.renderer, 'workbench');
    this.buildMenuWorkbenchScene();

    this.vm = new ViewmodelController(this.worldScene, this.textures);
    this.ballistics = new BallisticsSystem(this.worldScene, this.textures, this.sound);
    this.player = new PlayerController(this.profile, this.settings);
    this.botAI = new BotAIController(this.worldScene, this.textures);
    this.zombieAI = new ZombieAIController(this.worldScene, this.textures);

    this.setupGlobalListeners();
    this.setWorkbenchWeapon(this.inspectWeaponId);
    this.enterMenuCamera();

    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private setupGlobalListeners(): void {
    window.addEventListener('resize', this.onResize);
    document.addEventListener('fullscreenchange', this.onFullscreenChange);
    window.addEventListener('keydown', this.onGlobalKeyDown);
    window.addEventListener('pointerdown', this.onFirstUserGesture, { passive: true });
    bus.on('gunshotWorld', (ev) => {
      this.botAI.alertSound(ev.x, ev.y, ev.z, ev.team, ev.radius);
    });
    bus.on('pointerLockChanged', (locked) => {
      if (this.screen !== 'playing') return;
      if (locked) {
        this.hadPointerLockInMatch = true;
      } else if (this.hadPointerLockInMatch && !this.hudModalOpen) {
        this.pauseMatch();
      }
    });
  }

  private isFullscreen(): boolean {
    return Boolean(document.fullscreenElement || (document as any).webkitFullscreenElement);
  }

  applyFullscreen(enable: boolean): void {
    try {
      if (enable) {
        this.userDismissedFullscreen = false;
        if (!this.isFullscreen()) {
          const el = document.documentElement as any;
          const req = el.requestFullscreen ?? el.webkitRequestFullscreen;
          const p = req?.call(el);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      } else {
        this.userDismissedFullscreen = true;
        if (this.isFullscreen()) {
          const exit = document.exitFullscreen ?? (document as any).webkitExitFullscreen;
          const p = exit?.call(document);
          if (p && typeof p.catch === 'function') p.catch(() => {});
        }
      }
    } catch {
      // Browser may block fullscreen outside user gesture; gesture handler will retry cleanly
    }
  }

  private onFirstUserGesture = (): void => {
    if (this.settings.graphics.fullscreen && !this.userDismissedFullscreen && !this.isFullscreen()) {
      this.applyFullscreen(true);
    }
  };

  private onGlobalKeyDown = (e: KeyboardEvent): void => {
    if (e.code === 'F11') {
      e.preventDefault();
      const next = !this.isFullscreen();
      this.settings.graphics.fullscreen = next;
      this.updateSettings(this.settings);
      this.applyFullscreen(next);
    }
  };

  private onFullscreenChange = (): void => {
    if (!this.isFullscreen() && this.settings.graphics.fullscreen) {
      this.userDismissedFullscreen = true;
    }
    this.onResize();
  };

  private onResize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.menuCamera.aspect = w / h;
    this.menuCamera.updateProjectionMatrix();
    this.vm.resize(w, h);
    this.pipeline.resize(w, h);
  };

  private buildMenuWorkbenchScene(): void {
    // 360° gunsmith concrete bunker enclosure so weapons read crisply without whiteout sky leak!
    this.menuScene.background = new THREE.Color(0x0c0f14);
    this.menuScene.backgroundBlurriness = 0;
    this.menuScene.backgroundIntensity = 0;
    this.menuScene.environmentIntensity = this.menuEnv.environmentIntensity;
    this.menuScene.fog = new THREE.FogExp2(0x0c0f14, 0.04);
    this.menuScene.environment = this.menuEnv.envTexture;

    const repeatTex = (t: THREE.Texture, rx: number, ry: number) => {
      const c = t.clone();
      c.wrapS = THREE.RepeatWrapping;
      c.wrapT = THREE.RepeatWrapping;
      c.repeat.set(rx, ry);
      c.needsUpdate = true;
      return c;
    };

    // Moody repeated concrete floor (low envMapIntensity kills blue ocean wash!)
    const floorMat = new THREE.MeshStandardMaterial({
      map: repeatTex(this.textures.concreteFloor.map, 6, 6),
      normalMap: repeatTex(this.textures.concreteFloor.normalMap, 6, 6),
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: repeatTex(this.textures.concreteFloor.roughnessMap, 6, 6),
      color: 0x1e2126,
      roughness: 0.94,
      metalness: 0.02,
      envMapIntensity: 0.14,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.58;
    floor.receiveShadow = true;
    this.menuScene.add(floor);

    // Recessed dark gunsmith bunker walls + steel pilasters (kills flat blurry brown drum cylinder!)
    const backWallMat = new THREE.MeshStandardMaterial({
      map: repeatTex(this.textures.concreteFloor.map, 4, 2),
      normalMap: repeatTex(this.textures.concreteFloor.normalMap, 4, 2),
      color: 0x1b1e23,
      roughness: 0.92,
      envMapIntensity: 0.16,
    });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(10, 5.2, 0.3), backWallMat);
    backWall.position.set(0, 1.8, -2.1);
    backWall.receiveShadow = true;
    this.menuScene.add(backWall);

    // Perforated dark gunsmith pegboard panel & vertical steel I-beams behind turntable
    const pc = document.createElement('canvas');
    pc.width = 512;
    pc.height = 256;
    const pctx = pc.getContext('2d')!;
    const pgrad = pctx.createLinearGradient(0, 0, 0, 256);
    pgrad.addColorStop(0, '#101318');
    pgrad.addColorStop(0.5, '#171b22');
    pgrad.addColorStop(1, '#0e1116');
    pctx.fillStyle = pgrad;
    pctx.fillRect(0, 0, 512, 256);
    // Subtle brushed steel horizontal streaks
    pctx.fillStyle = 'rgba(255,255,255,0.015)';
    for (let y = 0; y < 256; y += 3) pctx.fillRect(0, y, 512, 1);
    // Neat perforated peg-hole grid
    pctx.fillStyle = '#07090c';
    for (let y = 18; y < 244; y += 16) {
      for (let x = 18; x < 498; x += 16) {
        pctx.beginPath();
        pctx.arc(x, y, 2.4, 0, Math.PI * 2);
        pctx.fill();
        pctx.strokeStyle = 'rgba(255,255,255,0.04)';
        pctx.lineWidth = 0.8;
        pctx.beginPath();
        pctx.arc(x, y + 0.6, 2.6, 0, Math.PI);
        pctx.stroke();
      }
    }
    // Riveted steel frame border
    pctx.strokeStyle = '#252a33';
    pctx.lineWidth = 8;
    pctx.strokeRect(4, 4, 504, 248);
    pctx.fillStyle = '#313742';
    for (const rx of [16, 128, 256, 384, 496]) {
      for (const ry of [12, 244]) {
        pctx.beginPath();
        pctx.arc(rx, ry, 2.5, 0, Math.PI * 2);
        pctx.fill();
      }
    }
    const pegTex = new THREE.CanvasTexture(pc);
    pegTex.colorSpace = THREE.SRGBColorSpace;
    const pegMat = new THREE.MeshStandardMaterial({ map: pegTex, roughness: 0.78, metalness: 0.42, envMapIntensity: 0.25 });
    const peg = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.4, 0.06), pegMat);
    peg.position.set(0, 0.45, -1.92);
    this.menuScene.add(peg);
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x20242a, metalness: 0.72, roughness: 0.48, envMapIntensity: 0.35 });
    for (const bx of [-1.45, 1.45, -3.1, 3.1]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 5.0, 0.24), beamMat);
      beam.position.set(bx, 1.8, -1.95);
      this.menuScene.add(beam);
    }

    // Grounded gritty gunsmith tactical table + steel legs + cross-brace + beveled angle-iron lip!
    const assets = AssetManager.get();
    const benchTex = assets.getTexture('Concrete047A') ?? this.textures.concreteFloor;
    const bench = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.12, 1.35),
      new THREE.MeshStandardMaterial({
        map: repeatTex(benchTex.map, 2.5, 1.0),
        normalMap: repeatTex(benchTex.normalMap, 2.5, 1.0),
        roughnessMap: repeatTex(benchTex.roughnessMap, 2.5, 1.0),
        color: 0x111419,
        roughness: 0.94,
        metalness: 0.06,
        envMapIntensity: 0.08,
      })
    );
    bench.position.set(0, -0.20, 0);
    bench.castShadow = true;
    bench.receiveShadow = true;
    this.menuScene.add(bench);
    // Steel trim lip & grounded legs reaching y = -0.58 floor
    const frontLip = new THREE.Mesh(new THREE.BoxGeometry(3.44, 0.035, 0.04), beamMat);
    frontLip.position.set(0, -0.155, 0.67);
    this.menuScene.add(frontLip);
    for (const lx of [-1.45, 1.45]) {
      for (const lz of [-0.52, 0.52]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.40, 0.08), beamMat);
        leg.position.set(lx, -0.39, lz);
        leg.castShadow = true;
        this.menuScene.add(leg);
      }
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1.04), beamMat);
      brace.position.set(lx, -0.46, 0);
      this.menuScene.add(brace);
    }

    // Centered gunsmith pegboard tool silhouettes with real steel J-hooks anchored into pegboard face!
    const toolMat = new THREE.MeshStandardMaterial({ color: 0x1d222a, metalness: 0.72, roughness: 0.44, envMapIntensity: 0.32 });
    const hookMat = new THREE.MeshStandardMaterial({ color: 0x5c6470, metalness: 0.88, roughness: 0.28 });
    const addJHook = (hx: number, hy: number) => {
      // Peg shaft spanning from pegboard face (-1.89) out to -1.845
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0045, 0.055, 8), hookMat);
      shaft.rotation.x = Math.PI / 2;
      shaft.position.set(hx, hy, -1.868);
      this.menuScene.add(shaft);
      // Upturned J-lip catching the hanging mag/suppressor
      const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.022, 8), hookMat);
      lip.position.set(hx, hy + 0.010, -1.842);
      this.menuScene.add(lip);
      // Wall collar plate flush against pegboard hole
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.010, 0.006, 8), hookMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(hx, hy, -1.890);
      this.menuScene.add(collar);
    };
    for (const mx of [-0.34, -0.22]) {
      const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.19, 0.026), toolMat);
      mag.position.set(mx, 0.28, -1.864);
      mag.rotation.z = 0.08;
      this.menuScene.add(mag);
      addJHook(mx, 0.36);
      addJHook(mx, 0.185);
    }
    const rightMag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.19, 0.026), toolMat);
    rightMag.position.set(0.14, 0.28, -1.864);
    rightMag.rotation.z = -0.07;
    this.menuScene.add(rightMag);
    addJHook(0.14, 0.36);
    addJHook(0.14, 0.185);
    for (const [sx, sy, len] of [[-0.28, 0.08, 0.22]] as Array<[number, number, number]>) {
      const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, len, 12), toolMat);
      sup.rotation.z = Math.PI / 2;
      sup.position.set(sx, sy, -1.862);
      this.menuScene.add(sup);
      for (const hx of [-len * 0.32, len * 0.32]) {
        addJHook(sx + hx, sy - 0.022);
      }
    }

    // High-res 1024x512 anisotropic rubber armorer's TekMat (razor-sharp typography!)
    const mc = document.createElement('canvas');
    mc.width = 1024;
    mc.height = 512;
    const mctx = mc.getContext('2d')!;
    mctx.fillStyle = '#12151a';
    mctx.fillRect(0, 0, 1024, 512);
    mctx.strokeStyle = 'rgba(205, 220, 238, 0.34)';
    mctx.lineWidth = 2;
    for (let x = 64; x < 1024; x += 64) { mctx.beginPath(); mctx.moveTo(x, 24); mctx.lineTo(x, 488); mctx.stroke(); }
    for (let y = 64; y < 512; y += 64) { mctx.beginPath(); mctx.moveTo(24, y); mctx.lineTo(1000, y); mctx.stroke(); }
    mctx.strokeStyle = 'rgba(240, 185, 75, 0.68)';
    mctx.lineWidth = 5;
    mctx.strokeRect(18, 18, 988, 476);
    mctx.fillStyle = 'rgba(232, 238, 248, 0.65)';
    for (let rx = 48; rx < 980; rx += 32) mctx.fillRect(rx, 466, 3, rx % 128 === 0 ? 22 : 11);
    mctx.fillStyle = '#f0b94b';
    mctx.font = 'bold 28px monospace';
    mctx.fillText('ARMORER BENCH // SPEC-04', 44, 444);
    mctx.fillStyle = 'rgba(232, 238, 248, 0.45)';
    mctx.font = 'bold 20px monospace';
    mctx.fillText('5.56 / 7.62 / .338', 755, 444);
    const matTex = new THREE.CanvasTexture(mc);
    matTex.colorSpace = THREE.SRGBColorSpace;
    matTex.anisotropy = Math.min(8, this.pipeline.getMaxAnisotropy());
    const ped = new THREE.Mesh(
      new THREE.BoxGeometry(0.76, 0.010, 0.36),
      new THREE.MeshStandardMaterial({ map: matTex, color: 0xe2e8f0, metalness: 0.04, roughness: 0.94, envMapIntensity: 0.10 })
    );
    ped.position.set(0, -0.135, 0);
    ped.receiveShadow = true;
    this.menuScene.add(ped);

    // Subtle grounded prop dressing kept clear of both Armory sidebars!
    const placeDeskProp = (slug: string, x: number, y: number, z: number, rotY: number, scale: number, darken = 0.68) => {
      const p = assets.cloneProp(slug);
      if (!p) return;
      p.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.castShadow = true;
          m.receiveShadow = true;
          if ((m.material as THREE.MeshStandardMaterial)?.color) {
            m.material = (m.material as THREE.MeshStandardMaterial).clone();
            (m.material as THREE.MeshStandardMaterial).color.multiplyScalar(darken);
          }
        }
      });
      p.scale.setScalar(scale);
      p.rotation.y = rotY;
      p.updateMatrixWorld(true);
      const bx = new THREE.Box3().setFromObject(p);
      const c = new THREE.Vector3();
      bx.getCenter(c);
      p.position.set(x - c.x, y - bx.min.y, z - c.z);
      this.menuScene.add(p);
    };
    placeDeskProp('ammo_box', -0.68, -0.14, -0.34, 0.34, 0.92, 0.56);

    // Sculpted chiaroscuro gunsmith lighting WITH real contact shadows & rear rim!
    const hemi = new THREE.HemisphereLight(0x88a4c6, 0x101318, 0.36);
    this.menuScene.add(hemi);

    const key = new THREE.SpotLight(0xfff4e6, 32, 12, Math.PI * 0.28, 0.88, 1.3);
    key.position.set(1.6, 2.3, 2.2);
    key.target.position.set(0, 0.02, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    this.menuScene.add(key);
    this.menuScene.add(key.target);

    const frontFill = new THREE.DirectionalLight(0xdce8f8, 1.05);
    frontFill.position.set(-1.1, 0.55, 2.4);
    this.menuScene.add(frontFill);

    const coolRim = new THREE.DirectionalLight(0xd4e6ff, 5.5);
    coolRim.position.set(0.2, 1.35, -1.2);
    this.menuScene.add(coolRim);

    const backLeftRim = new THREE.DirectionalLight(0xcdd9ea, 1.35);
    backLeftRim.position.set(-1.6, 1.1, -1.4);
    this.menuScene.add(backLeftRim);

    // Ultra-subtle ambient dust (never creates bright white pill specks above gun barrel!)
    const dPos = new Float32Array(70 * 3);
    for (let i = 0; i < 70; i++) {
      dPos[i * 3] = (Math.random() - 0.5) * 4.5;
      dPos[i * 3 + 1] = 0.35 + Math.random() * 1.8;
      dPos[i * 3 + 2] = -0.8 - Math.random() * 1.6;
    }
    const dGeo = new THREE.BufferGeometry();
    dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
    this.menuScene.add(
      new THREE.Points(
        dGeo,
        new THREE.PointsMaterial({
          map: this.textures.dustSprite,
          color: 0x9aa6b4,
          size: 0.014,
          transparent: true,
          opacity: 0.08,
          depthWrite: false,
        })
      )
    );

    this.menuScene.add(this.workbenchPivot);
    this.workbenchPivot.add(this.workbenchStands);
  }

  setWorkbenchWeapon(weaponId: string, previewAttachment?: { slot: string; id: string }, previewSkin?: string): void {
    this.inspectWeaponId = weaponId;
    if (this.workbenchWeaponMesh) {
      this.workbenchPivot.remove(this.workbenchWeaponMesh);
      this.workbenchWeaponMesh = null;
    }
    this.workbenchStands.clear();

    const def = getWeaponById(weaponId);
    const cfg = { ...(this.profile.weaponAttachments[weaponId] ?? {}) };
    if (previewAttachment) {
      (cfg as any)[previewAttachment.slot] = previewAttachment.id;
    }
    const skin = previewSkin ?? this.profile.weaponSkins[weaponId] ?? 'matte_black';
    const built = buildWeaponModel(def, cfg, skin, this.textures, false);

    // Align weapon profile along X-axis and auto-fit longest dimension to 0.56m (full AWM clears both sidebars!)
    built.root.rotation.y = Math.PI / 2;
    built.root.updateMatrixWorld(true);
    // Compute tight bounds strictly from VISIBLE meshes (never affected by hidden spare mags!)
    const visBox = (obj: THREE.Object3D): THREE.Box3 => {
      const b = new THREE.Box3();
      obj.traverseVisible((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh && m.geometry) {
          m.geometry.computeBoundingBox();
          if (m.geometry.boundingBox) {
            b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld));
          }
        }
      });
      return b.isEmpty() ? new THREE.Box3().setFromObject(obj) : b;
    };

    const rawBox = visBox(built.root);
    const rawSize = new THREE.Vector3();
    rawBox.getSize(rawSize);
    const maxDim = Math.max(0.15, rawSize.x, rawSize.y, rawSize.z);
    const isPistolFit = def.archetype.startsWith('pistol');
    const s = (isPistolFit ? 0.48 : 0.62) / maxDim;
    built.root.scale.setScalar(s);
    built.root.updateMatrixWorld(true);

    const fitBox = visBox(built.root);
    const fitCenter = new THREE.Vector3();
    fitBox.getCenter(fitCenter);
    const isAwmFit = def.id === 'awm338';
    // Seat AWM slightly lower so deployed bipod feet kiss closer to TekMat!
    built.root.position.set(-fitCenter.x, (isAwmFit ? -0.068 : -0.04) - fitBox.min.y, -fitCenter.z);
    this.workbenchWeaponMesh = built.root;
    this.workbenchPivot.add(built.root);
    built.root.updateMatrixWorld(true);

    // Slim sleek gunsmith stands anchored cleanly outside magwell/bipod spans!
    const visMeshes: THREE.Object3D[] = [];
    built.root.traverseVisible((c) => { if ((c as THREE.Mesh).isMesh) visMeshes.push(c); });
    const standMat = new THREE.MeshStandardMaterial({ color: 0x1d2128, metalness: 0.85, roughness: 0.38 });
    const pedTop = -0.13;
    const isPistol = def.archetype.startsWith('pistol');
    const isAwm = def.id === 'awm338';
    const spanFront = isAwm ? Math.max(0.05, rawSize.x * s * 0.11) : Math.max(0.11, Math.min(0.18, rawSize.x * s * 0.28));
    const spanRear = isAwm ? Math.max(0.15, rawSize.x * s * 0.34) : Math.max(0.10, Math.min(0.16, rawSize.x * s * 0.25));
    const standXs = isPistol ? [0] : [-spanFront, spanRear];
    const upRay = new THREE.Raycaster();
    for (const baseSx of standXs) {
      // Probe inward toward x=0 if the nominal X misses a slim stock or pistol grip (ZERO floating stands!)
      const dir = baseSx > 0 ? -1 : 1;
      const probes = isPistol ? [0, -0.02, 0.02] : [0, dir * 0.025, dir * 0.05, -dir * 0.025];
      let sx = baseSx;
      let touchY = 0.02;
      let found = false;
      for (const dx of probes) {
        const candX = baseSx + dx;
        upRay.set(new THREE.Vector3(candX, pedTop, 0), new THREE.Vector3(0, 1, 0));
        const hits = upRay.intersectObjects(visMeshes, false);
        if (hits.length > 0 && hits[0].point.y > pedTop + 0.02 && hits[0].point.y < 0.32) {
          sx = candX;
          touchY = hits[0].point.y + 0.002;
          found = true;
          break;
        }
      }
      if (!found) {
        const postFit = visBox(built.root);
        touchY = postFit.min.y + (postFit.max.y - postFit.min.y) * 0.38;
      }
      const postH = Math.max(0.03, touchY - pedTop);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0065, postH, 10), standMat);
      post.position.set(sx, pedTop + postH / 2, 0);
      post.castShadow = true;
      this.workbenchStands.add(post);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.030, 0.009, 14), standMat);
      foot.position.set(sx, pedTop + 0.0045, 0);
      this.workbenchStands.add(foot);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.036), standMat);
      pad.position.set(sx, touchY, 0);
      this.workbenchStands.add(pad);
      // Rubberized Y-cradle side cheeks holding receiver/stock naturally
      const rubberMat = new THREE.MeshStandardMaterial({ color: 0x101216, metalness: 0.05, roughness: 0.92 });
      for (const sz of [-0.017, 0.017]) {
        const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.022, 0.006), rubberMat);
        cheek.position.set(sx, touchY + 0.010, sz);
        cheek.rotation.x = sz < 0 ? 0.28 : -0.28;
        this.workbenchStands.add(cheek);
      }
    }
  }

  private enterMenuCamera(): void {
    this.pipeline.setWorldScene(this.menuScene, this.menuCamera);
    this.pipeline.setViewmodelScene(null, null);
    this.pipeline.setN8AOEnabled(true);
    this.audio.startAmbience('menu');
  }

  updateSettings(next: GameSettings): void {
    this.settings = next;
    StorageManager.saveSettings(next);
    this.input.updateSettings(next);
    this.audio.applySettings(next.audio);
    this.player.updateReferences(this.profile, next);
    this.pipeline.applySettings(next);
    this.ballistics.setDecalLimit(next.graphics.decalLimit);
    this.ballistics.setGoreLevel(next.gameplay.goreLevel);
    bus.emit('settingsChanged', next);
  }

  updateProfile(next: PlayerProfile): void {
    this.profile = next;
    StorageManager.saveProfile(next);
    this.player.updateReferences(next, this.settings);
    bus.emit('profileChanged', next);
  }

  runAutoDetectPreset(applyNow: boolean): DetectedHardwareInfo {
    const info = detectHardwarePreset(this.pipeline.renderer.getContext());
    this.detectedHardware = info;
    if (applyNow) {
      const next = applyQualityPreset(this.settings, info.recommendedPreset);
      this.settings = next;
      StorageManager.saveSettings(next);
      this.input.updateSettings(next);
      this.player?.updateReferences(this.profile, next);
      this.pipeline.applySettings(next);
      bus.emit('settingsChanged', next);
    }
    return info;
  }

  // ======================= MATCH LIFECYCLE =======================
  async startMatch(config: MatchConfig): Promise<void> {
    if (this.screen === 'loading') return;
    this.audio.unlock();
    this.currentConfig = { ...config };
    this.screen = 'loading';
    this.loadingProgress = 8;
    this.loadingStage = 'INITIALIZING TACTICAL SECTOR...';
    this.loadingMapName =
      config.map === 'millworks' ? 'SECTOR 04: MILLWORKS' :
      config.map === 'pripyat' ? 'PRIPYAT COURT' :
      config.map === 'quarantine' ? 'SITE 19: SUBWAY' :
      'KILLHOUSE RANGE';
    this.input.setGameplayActive(false);
    this.input.exitPointerLock();

    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await nextFrame();

    this.matchEndedFlag = false;
    this.matchTime = 0;
    this.alphaScore = 0;
    this.syndicateScore = 0;
    this.playerKills = 0;
    this.playerDeaths = 0;
    this.playerHeadshots = 0;
    this.playerShotsFired = 0;
    this.playerShotsHit = 0;
    this.zombiePoints = 600;
    this.zombieWave = 0;
    this.zombiesToSpawn = 0;
    this.zombieIntermission = 0;
    this.zombieIsBlackout = false;
    this.bossesKilledThisMatch = 0;
    this.rangeBlackout = config.timeOfDay === 'blackout';
    this.signalGlitch = 0;
    this.hadPointerLockInMatch = false;
    this.hudModalOpen = false;

    this.loadingProgress = 25;
    this.loadingStage = 'BUILDING MAP GEOMETRY & COLLIDERS...';
    await nextFrame();

    // Fresh world scene
    this.worldScene = new THREE.Scene();
    this.physics.clear();

    const isBlackout = config.timeOfDay === 'blackout';
    const sq = this.settings.graphics.shadowQuality;
    const shadowSize = sq === 'max' ? 4096 : sq === 'ultra' ? 2048 : sq === 'high' ? 2048 : sq === 'medium' ? 1024 : 512;
    const enablePlanar = this.settings.graphics.planarReflections;
    if (config.map === 'millworks') this.activeMap = buildMillworksMap(this.physics, this.textures, isBlackout, enablePlanar, shadowSize);
    else if (config.map === 'pripyat') this.activeMap = buildPripyatMap(this.physics, this.textures, isBlackout, enablePlanar, shadowSize);
    else if (config.map === 'quarantine') this.activeMap = buildQuarantineMap(this.physics, this.textures, isBlackout, enablePlanar, shadowSize);
    else this.activeMap = buildRangeMap(this.physics, this.textures, isBlackout);

    this.loadingProgress = 52;
    this.loadingStage = 'CALIBRATING LIGHTING & ATMOSPHERE...';
    await nextFrame();

    this.activeEnv = buildEnvironment(this.pipeline.renderer, this.activeMap.mood);
    this.worldScene.background = this.activeEnv.skyBackground ?? this.activeEnv.backgroundColor;
    this.worldScene.backgroundBlurriness = this.activeEnv.backgroundBlurriness;
    this.worldScene.backgroundIntensity = this.activeEnv.backgroundIntensity;
    this.worldScene.environmentIntensity = this.activeEnv.environmentIntensity;
    this.worldScene.fog = this.activeEnv.fog;
    this.worldScene.environment = this.activeEnv.envTexture;
    if (this.activeEnv.skyMesh) this.worldScene.add(this.activeEnv.skyMesh);
    this.worldScene.add(this.activeMap.group);

    this.ballistics.setScene(this.worldScene);
    this.ballistics.prewarm();
    this.ballistics.setDecalLimit(this.settings.graphics.decalLimit);
    this.ballistics.setGoreLevel(this.settings.gameplay.goreLevel);
    this.botAI.setScene(this.worldScene);
    this.botAI.setDifficulty(config.difficulty);
    this.zombieAI.setScene(this.worldScene);
    if (config.mode === 'zombies') prewarmBossModels();
    this.vm.reattachWorldRig(this.worldScene);
    if (this.settings.graphics.fullscreen) this.applyFullscreen(true);

    // Dark maps auto-toggle flashlight ON so player can immediately see dramatically!
    this.vm.flashlightOn = config.map === 'quarantine' || isBlackout;
    this.player.nvgActive = false;

    const spawn = this.activeMap.alphaSpawns[0] ?? new THREE.Vector3(0, 0.1, 14);
    this.player.respawn(spawn, 0, this.vm);

    this.loadingProgress = 72;
    this.loadingStage = 'DEPLOYING SQUAD & HOSTILES...';
    await nextFrame();

    // Spawn bots / waves by mode
    if (config.mode === 'tdm') {
      const allies = Math.max(1, config.teamSize - 1);
      for (let i = 0; i < allies; i++) {
        const sp = this.activeMap.alphaSpawns[(i + 1) % this.activeMap.alphaSpawns.length].clone();
        this.botAI.spawnBot(`alpha_${i}`, ALPHA_BOT_NAMES[i % ALPHA_BOT_NAMES.length], 'alpha', sp);
      }
      for (let i = 0; i < config.teamSize; i++) {
        const sp = this.activeMap.syndicateSpawns[i % this.activeMap.syndicateSpawns.length].clone();
        this.botAI.spawnBot(`syn_${i}`, SYNDICATE_BOT_NAMES[i % SYNDICATE_BOT_NAMES.length], 'syndicate', sp);
      }
      bus.emit('radio', { sender: 'ALPHA-2 "VIKING"', text: 'Team Alpha online. Weapons hot, push sector!', team: 'alpha', priority: 'info', timestamp: Date.now() });
    } else if (config.mode === 'ffa') {
      for (let i = 0; i < 7; i++) {
        const sp = this.activeMap.ffaSpawns[(i + 1) % this.activeMap.ffaSpawns.length].clone();
        this.botAI.spawnBot(`ffa_${i}`, SYNDICATE_BOT_NAMES[i % SYNDICATE_BOT_NAMES.length], 'ffa', sp);
      }
      bus.emit('banner', { title: 'KILLHOUSE FFA', subtitle: `FIRST TO ${config.scoreLimit} ELIMINATIONS`, color: 'amber', duration: 2.6 });
    } else if (config.mode === 'zombies') {
      const allies = clamp(config.allyBotsZombies, 0, 3);
      for (let i = 0; i < allies; i++) {
        const sp = this.activeMap.alphaSpawns[(i + 1) % this.activeMap.alphaSpawns.length].clone();
        this.botAI.spawnBot(`alpha_${i}`, ALPHA_BOT_NAMES[i % ALPHA_BOT_NAMES.length], 'alpha', sp);
      }
      this.startNextZombieWave();
    } else {
      bus.emit('banner', { title: 'TACTICAL RANGE', subtitle: '[B] SWAP WEAPON  •  [L] BLACKOUT TOGGLE', color: 'cyan', duration: 3.2 });
    }

    this.pipeline.setWorldScene(this.worldScene, this.worldCamera);
    this.pipeline.setViewmodelScene(this.vm.scene, this.vm.camera);
    this.pipeline.setN8AOEnabled(this.settings.graphics.aoQuality !== 'off');
    if (this.activeMap.mood === 'overcast') {
      this.pipeline.setGodraysLight(this.activeMap.sunLight, { color: 0xeef4fa, maxDensity: 0.46, density: 1 / 72 });
    } else if (this.activeMap.mood === 'duskRain') {
      this.pipeline.setGodraysLight(this.activeMap.sunLight, { color: 0x1e324d, maxDensity: 0.12, density: 1 / 190 });
    } else {
      this.pipeline.setGodraysLight(null);
    }

    this.loadingProgress = 90;
    this.loadingStage = 'PRE-COMPILING GPU SHADERS...';
    await nextFrame();

    // Pre-compile all world & viewmodel shaders up front so first shot & deploy NEVER hitch!
    try {
      this.pipeline.renderer.compile(this.worldScene, this.worldCamera);
      this.pipeline.renderer.compile(this.vm.scene, this.vm.camera);
    } catch {
      // safe fallback
    }

    this.loadingProgress = 100;
    this.loadingStage = 'OPTICS ONLINE // DEPLOYING';
    await nextFrame();

    this.audio.startAmbience(this.activeMap.mood === 'underground' ? 'underground' : this.activeMap.mood === 'duskRain' ? 'duskRain' : 'overcast');
    this.screen = 'playing';
    this.input.setGameplayActive(true);
    this.input.requestPointerLock();
    bus.emit('ammoChanged', undefined);
  }

  private startNextZombieWave(): void {
    this.zombieWave++;
    this.zombieIsBlackout = this.zombieWave % 4 === 0;
    const isBoss = this.zombieWave % 5 === 0;
    this.zombiesToSpawn = 5 + this.zombieWave * 3;
    this.zombieSpawnTimer = 0.6;
    this.zombieIntermission = 0;

    if (this.zombieIsBlackout) {
      this.vm.flashlightOn = true;
    }

    // On Wave 1, immediately spawn 2-3 walkers in the forward sightline so the scene opens with action!
    if (this.zombieWave === 1 && this.activeMap) {
      const immediatePts =
        this.currentConfig.map === 'quarantine'
          ? [new THREE.Vector3(-1.8, 0.1, -6.8), new THREE.Vector3(1.6, 0.1, -9.8), new THREE.Vector3(0.0, 0.1, -12.6)]
          : this.currentConfig.map === 'pripyat'
            ? [new THREE.Vector3(-1.6, 0.1, 7.5), new THREE.Vector3(2.8, 0.1, 3.8), new THREE.Vector3(-2.6, 0.1, 0.5)]
            : [new THREE.Vector3(-3.0, 0.1, 6.0), new THREE.Vector3(3.0, 0.1, 5.5)];
      for (const sp of immediatePts) {
        if (this.zombiesToSpawn > 0) {
          this.zombieAI.spawnZombie('walker', sp, 1.0);
          this.zombiesToSpawn--;
        }
      }
    }

    bus.emit('banner', {
      title: isBoss ? `WAVE ${this.zombieWave} // BOSS DETECTED` : this.zombieIsBlackout ? `WAVE ${this.zombieWave} // BLACKOUT` : `WAVE ${this.zombieWave}`,
      subtitle: isBoss ? 'ABOMINATION JUGGERNAUT INBOUND' : this.zombieIsBlackout ? 'POWER FAILURE — USE FLASHLIGHT / NVG [N]' : `${this.zombiesToSpawn} INFECTED INBOUND`,
      color: isBoss ? 'red' : this.zombieIsBlackout ? 'cyan' : 'amber',
      duration: 3.2,
    });
    if (this.zombieIsBlackout) {
      bus.emit('radio', { sender: 'COMMAND', text: 'Grid power lost! Switch to NVGs or weapon lights!', team: 'alpha', priority: 'critical', timestamp: Date.now() });
    }
    this.profile.careerStats.highestWave = Math.max(this.profile.careerStats.highestWave, this.zombieWave);
  }

  pauseMatch(): void {
    if (this.screen !== 'playing') return;
    this.shopPaused = false;
    this.screen = 'paused';
    this.input.setGameplayActive(false);
    this.input.exitPointerLock();
  }

  resumeMatch(): void {
    if (this.screen !== 'paused') return;
    this.shopPaused = false;
    this.screen = 'playing';
    this.input.setGameplayActive(true);
    this.input.requestPointerLock();
  }

  returnToMenu(): void {
    this.shopPaused = false;
    this.screen = 'menu';
    this.input.setGameplayActive(false);
    this.input.exitPointerLock();
    this.setWorkbenchWeapon(this.profile.equippedPrimary);
    this.enterMenuCamera();
  }

  // In-Match Field Supply Shop purchases (Zombies & Range)
  buySupplyItem(itemId: string): boolean {
    if (this.currentConfig.mode === 'range') {
      this.player.refillAmmo();
      this.sound.playUI('buy');
      return true;
    }
    const prices: Record<string, number> = {
      ammo: 250,
      plate: 300,
      medkit: 350,
      grenades: 300,
      heal: 400,
      overclock: 1200,
    };
    const cost = prices[itemId] ?? 500;
    if (this.zombiePoints < cost) return false;

    const st = this.player.getActiveWeaponState();
    if (itemId === 'overclock' && st.overclockTier >= 3) return false;

    this.zombiePoints -= cost;
    this.sound.playUI('buy');
    if (itemId === 'ammo') this.player.refillAmmo();
    else if (itemId === 'plate') { this.player.sparePlates += 2; this.player.armor = 100; }
    else if (itemId === 'medkit') this.player.medkits += 2;
    else if (itemId === 'grenades') { this.player.frags += 2; this.player.flashbangs += 2; }
    else if (itemId === 'heal') { this.player.hp = 100; this.player.bleeding = false; }
    else if (itemId === 'overclock') {
      st.overclockTier++;
      bus.emit('banner', { title: `AP OVERCLOCK TIER ${st.overclockTier}`, subtitle: '+28% WEAPON DAMAGE', color: 'cyan', duration: 2.0 });
    }
    bus.emit('ammoChanged', undefined);
    return true;
  }

  issueSquadOrder(order: SquadOrder): void {
    this.botAI.setSquadOrder(order);
    this.sound.playRadioChirp();
  }

  toggleRangeBlackout(): void {
    if (!this.activeMap || this.currentConfig.map !== 'range') return;
    this.rangeBlackout = !this.rangeBlackout;
    if (this.activeMap.sunLight) this.activeMap.sunLight.intensity = this.rangeBlackout ? 0.25 : 2.3;
    this.activeMap.hemiLight.intensity = this.rangeBlackout ? 0.16 : 0.78;
    if (this.rangeBlackout) this.vm.flashlightOn = true;
    this.sound.playToggleSwitch(!this.rangeBlackout);
  }

  getProjectedIndicators(): Array<{
    id: string;
    name: string;
    team: 'alpha' | 'syndicate' | 'ffa' | 'zombie';
    xPct: number;
    yPct: number;
    dist: number;
    hpFrac: number;
    occluded: boolean;
  }> {
    const mode = this.settings.gameplay.iffIndicators;
    if (mode === 'off' || !this.player.alive) return [];
    const out: Array<{
      id: string;
      name: string;
      team: 'alpha' | 'syndicate' | 'ffa' | 'zombie';
      xPct: number;
      yPct: number;
      dist: number;
      hpFrac: number;
      occluded: boolean;
    }> = [];
    const cam = this.worldCamera;
    const camPos = cam.position;
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const tmp = new THREE.Vector3();
    const eyeTmp = new THREE.Vector3();
    const toTmp = new THREE.Vector3();

    const tryProject = (
      id: string,
      name: string,
      team: 'alpha' | 'syndicate' | 'ffa' | 'zombie',
      basePos: THREE.Vector3,
      heightOffset: number,
      maxDist: number,
      hp: number,
      maxHp: number,
      requireLos: boolean
    ) => {
      const dist = camPos.distanceTo(basePos);
      if (dist > maxDist || dist < 1.2) return;
      tmp.set(basePos.x, basePos.y + heightOffset, basePos.z);
      toTmp.subVectors(tmp, camPos);
      if (toTmp.dot(camFwd) <= 0.1) return;
      eyeTmp.set(basePos.x, basePos.y + Math.min(1.5, heightOffset * 0.72), basePos.z);
      const occluded = !this.physics.hasLineOfSight(camPos, eyeTmp);
      if (requireLos && occluded) return;
      const ndc = tmp.project(cam);
      if (ndc.z < -1 || ndc.z > 1) return;
      const xPct = (ndc.x * 0.5 + 0.5) * 100;
      const yPct = (-ndc.y * 0.5 + 0.5) * 100;
      if (xPct < 2 || xPct > 98 || yPct < 4 || yPct > 96) return;
      out.push({
        id,
        name,
        team,
        xPct,
        yPct,
        dist: Math.round(dist),
        hpFrac: Math.max(0, Math.min(1, hp / Math.max(1, maxHp))),
        occluded,
      });
    };

    for (const b of this.botAI.bots) {
      if (!b.alive) continue;
      if (b.team === 'alpha') {
        tryProject(b.id, b.name, 'alpha', b.pos, 2.02, 65, b.hp, b.maxHp, false);
      } else if (mode === 'both') {
        tryProject(b.id, b.name, b.team === 'ffa' ? 'ffa' : 'syndicate', b.pos, 2.02, 32, b.hp, b.maxHp, true);
      }
    }
    if (mode === 'both' && this.currentConfig.mode === 'zombies') {
      for (const z of this.zombieAI.zombies) {
        if (!z.alive) continue;
        if (z.archetype === 'boss' || z.archetype === 'brute' || z.archetype === 'spitter') {
          const h = z.archetype === 'boss' ? 2.75 : z.archetype === 'brute' ? 2.25 : 2.0;
          tryProject(z.id, z.archetype.toUpperCase(), 'zombie', z.pos, h, 36, z.hp, z.maxHp, true);
        }
      }
    }
    return out;
  }

  getScoreboardRows(): ScoreboardRow[] {
    const rows: ScoreboardRow[] = [
      {
        id: 'player',
        name: this.settings.bodycam.callsign || 'SPECTRE-1',
        team: this.currentConfig.mode === 'ffa' ? 'ffa' : 'alpha',
        isPlayer: true,
        kills: this.playerKills,
        deaths: this.playerDeaths,
        assists: 0,
        headshots: this.playerHeadshots,
        score: this.currentConfig.mode === 'zombies' ? this.zombiePoints : this.playerKills * 100 + this.playerHeadshots * 50,
        alive: this.player.alive,
        ping: 14,
      },
    ];
    for (const b of this.botAI.bots) {
      rows.push({
        id: b.id,
        name: b.name,
        team: b.team,
        isPlayer: false,
        kills: b.kills,
        deaths: b.deaths,
        assists: b.assists,
        headshots: b.headshots,
        score: b.score,
        alive: b.alive,
        ping: 22 + Math.floor(Math.random() * 18),
      });
    }
    rows.sort((a, b) => b.score - a.score || b.kills - a.kills);
    return rows;
  }

  // ======================= COMBAT & BALLISTICS =======================
  private handlePlayerFire(def: WeaponDefinition, stats: ComputedWeaponStats, origin: THREE.Vector3, dir: THREE.Vector3): void {
    this.playerShotsFired++;
    this.profile.careerStats.shotsFired++;

    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.worldCamera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.worldCamera.quaternion);
    this.ballistics.spawnShell(
      origin.clone().addScaledVector(right, 0.2).addScaledVector(up, -0.06).addScaledVector(dir, 0.35),
      right,
      up,
      def.caliber === '12ga'
    );

    if (!stats.suppressed) {
      this.ballistics.spawnFlashLight(origin.clone().addScaledVector(dir, 0.65), 0xffb858, 18, 15, 0.045);
      bus.emit('gunshotWorld', { x: origin.x, y: origin.y, z: origin.z, team: 'alpha', suppressed: false, radius: 38 });
    } else {
      bus.emit('gunshotWorld', { x: origin.x, y: origin.y, z: origin.z, team: 'alpha', suppressed: true, radius: 10 });
    }

    const entityMeshes = [...this.botAI.getHitMeshes(), ...this.zombieAI.getHitMeshes()];
    const spreadRad = this.player.isAds ? stats.adsSpread : stats.hipSpread;
    let anyHit = false;

    for (let p = 0; p < stats.pelletCount; p++) {
      const shotDir = dir.clone();
      shotDir.x += (Math.random() - 0.5) * spreadRad * 2;
      shotDir.y += (Math.random() - 0.5) * spreadRad * 2;
      shotDir.z += (Math.random() - 0.5) * spreadRad * 2;
      shotDir.normalize();

      const worldHit = this.physics.raycastWorld(origin, shotDir, 180);
      this.hitRaycaster.set(origin, shotDir);
      this.hitRaycaster.near = 0.05;
      this.hitRaycaster.far = worldHit ? worldHit.distance + 0.05 : 180;

      const entityHits = entityMeshes.length > 0 ? this.hitRaycaster.intersectObjects(entityMeshes, false) : [];
      const firstEnt = entityHits[0];

      // Steel range target or explosive barrel check
      const worldObjData = worldHit?.object?.userData ?? {};
      if (firstEnt && (!worldHit || firstEnt.distance < worldHit.distance)) {
        anyHit = true;
        const entityId = firstEnt.object.userData.entityId as string;
        const zone = (firstEnt.object.userData.hitZone as HitZone) ?? 'torso';
        const dist = firstEnt.distance;
        const falloff = dist > stats.range ? Math.max(0.55, 1 - (dist - stats.range) / 80) : 1.0;
        const zoneMult = zone === 'head' ? stats.headshotMult : zone === 'limb' ? 0.78 : 1.0;
        const rawDmg = stats.damage * falloff * zoneMult;

        this.ballistics.spawnTracer(origin.clone().addScaledVector(dir, 0.7), firstEnt.point);
        // allowDecal = false on moving entities so bullet holes NEVER float in mid-air!
        this.ballistics.spawnImpactFX(firstEnt.point, shotDir.clone().negate(), zone === 'armor' ? 'metal' : 'flesh', true, false);
        const killedEnt = this.applyBulletToEntity(entityId, rawDmg, zone, dist, def.shortName, stats.suppressed, shotDir);
        if (zone !== 'armor') {
          const heavyImpact =
            def.caliber === '12ga' || def.caliber === '338' || def.caliber === '50ae' || def.caliber === '357mag';
          this.ballistics.spawnBloodBurst(firstEnt.point, shotDir, zone === 'head', killedEnt, this.physics, heavyImpact);
          // Point-blank CQB (<3.5m) splashes arterial droplets onto bodycam lens!
          if (dist < 3.5 && this.settings.gameplay.goreLevel !== 'off') {
            const cqbSplash = (1 - dist / 3.5) * (zone === 'head' || killedEnt ? 0.42 : 0.22);
            this.player.bloodDrops = Math.min(1, this.player.bloodDrops + cqbSplash);
          }
        }
      } else if (worldHit) {
        this.ballistics.spawnTracer(origin.clone().addScaledVector(dir, 0.7), worldHit.point);
        this.ballistics.spawnImpactFX(worldHit.point, worldHit.normal, worldHit.material, true);

        if (worldObjData.targetId && this.activeMap) {
          const st = this.activeMap.steelTargets.find((t) => t.id === worldObjData.targetId);
          if (st) {
            anyHit = true;
            st.hitTimer = 1.2;
            const zone = (worldObjData.hitZone as HitZone) ?? 'torso';
            this.sound.playSteelTargetDing(worldHit.point);
            this.sound.playHitmarker(zone === 'head', false);
            const dmg = Math.round(stats.damage * (zone === 'head' ? stats.headshotMult : 1));
            bus.emit('hitConfirm', { zone, killed: false, damage: dmg, distance: Math.round(worldHit.distance) });
            bus.emit('damagePopup', { text: `${dmg} DMG`, sub: `${st.distanceLabel} • ${zone.toUpperCase()}`, color: zone === 'head' ? '#ef4444' : '#e5a93c' });
          }
        } else if (worldObjData.barrelId && this.activeMap) {
          const br = this.activeMap.barrels.find((b) => b.id === worldObjData.barrelId);
          if (br && !br.exploded) {
            br.hp -= stats.damage;
            if (br.hp <= 0 && br.ignitedTimer <= 0) br.ignitedTimer = 0.08;
          }
        }
      } else {
        this.ballistics.spawnTracer(origin.clone().addScaledVector(dir, 0.7), origin.clone().addScaledVector(shotDir, 120));
      }
    }

    if (anyHit) {
      this.playerShotsHit++;
      this.profile.careerStats.shotsHit++;
    }
  }

  private applyBulletToEntity(
    entityId: string,
    damage: number,
    zone: HitZone,
    distance: number,
    weaponName: string,
    suppressed: boolean,
    hitDir?: THREE.Vector3
  ): boolean {
    // Check bots
    const bot = this.botAI.bots.find((b) => b.id === entityId);
    if (bot && bot.alive) {
      if (this.currentConfig.mode === 'tdm' && bot.team === 'alpha') return false; // no friendly fire
      if (this.currentConfig.mode === 'zombies' && bot.team === 'alpha') return false;
      const killed = this.botAI.damageBot(bot, damage, zone, hitDir, zone === 'head', this.ballistics);
      this.sound.playHitmarker(zone === 'head', killed);
      this.profile.careerStats.damageDealt += Math.round(damage);
      bus.emit('hitConfirm', { zone, killed, damage: Math.round(damage), distance: Math.round(distance) });

      if (killed) {
        this.recordPlayerKill(bot.name, bot.team, weaponName, zone === 'head', distance, suppressed, false);
        this.botAI.bots.find((b) => b.id === entityId)!.respawnTimer = 4.5;
        if (this.currentConfig.mode === 'tdm') this.alphaScore++;
      }
      return killed;
    }

    // Check zombies
    const z = this.zombieAI.zombies.find((zz) => zz.id === entityId);
    if (z && z.alive) {
      const res = this.zombieAI.damageZombie(z, damage, zone, this.ballistics, this.sound, hitDir, zone === 'head');
      this.sound.playHitmarker(zone === 'head', res.killed);
      this.profile.careerStats.damageDealt += Math.round(res.actualDmg);
      this.zombiePoints += this.player.hasPerk('scavenger') ? 12 : 10;
      bus.emit('hitConfirm', { zone, killed: res.killed, damage: Math.round(res.actualDmg), distance: Math.round(distance) });

      if (res.killed) {
        const isBoss = z.archetype === 'boss';
        if (isBoss) this.bossesKilledThisMatch++;
        this.zombiePoints += Math.round(z.pointsValue * (zone === 'head' ? 1.5 : 1) * (this.player.hasPerk('scavenger') ? 1.15 : 1));
        this.recordPlayerKill(z.archetype.toUpperCase(), 'zombie', weaponName, zone === 'head', distance, suppressed, true);
      }
      return res.killed;
    }
    return false;
  }

  private recordPlayerKill(
    victimName: string,
    victimTeam: TeamId,
    weaponName: string,
    headshot: boolean,
    distance: number,
    suppressed: boolean,
    isZombie: boolean
  ): void {
    this.playerKills++;
    this.profile.careerStats.kills++;
    if (headshot) {
      this.playerHeadshots++;
      this.profile.careerStats.headshots++;
    }
    if (isZombie) this.profile.careerStats.zombieKills++;
    if (suppressed) this.profile.careerStats.suppressedKills++;
    if (distance <= 12) this.profile.careerStats.cqbKills++;
    if (distance >= 30) this.profile.careerStats.longshotKills++;

    if (this.player.hasPerk('scavenger')) {
      const w = this.player.getActiveWeaponState();
      w.reserveAmmo += Math.round(this.player.getActiveWeaponDef().magSize * 0.4);
      bus.emit('ammoChanged', undefined);
    }

    bus.emit('kill', {
      id: ++this.killFeedCounter,
      killerName: this.settings.bodycam.callsign || 'SPECTRE-1',
      killerTeam: 'alpha',
      victimName,
      victimTeam,
      weaponName,
      headshot,
      timestamp: Date.now(),
    });
  }

  private handleExplosion(pos: THREE.Vector3, type: 'frag' | 'flash' | 'barrel'): void {
    const pPos = this.player.feetPos.clone().add(new THREE.Vector3(0, 1.3, 0));
    const distP = pPos.distanceTo(pos);

    if (type === 'flash') {
      this.ballistics.spawnFlashLight(pos, 0xffffff, 80, 26, 0.25);
      const lookDir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.worldCamera.quaternion);
      const toFlash = new THREE.Vector3().subVectors(pos, this.worldCamera.position).normalize();
      const lookDot = clamp((lookDir.dot(toFlash) + 0.25) / 1.25, 0.15, 1.0);
      const blind = distP < 16 ? (1 - distP / 16) * lookDot : 0;
      this.player.flashbangBlind = Math.min(1, Math.max(this.player.flashbangBlind, blind * 1.15));
      this.sound.playFlashbang(blind);

      // Blind nearby bots & zombies!
      for (const b of this.botAI.bots) {
        if (b.pos.distanceTo(pos) < 14) b.blindTimer = 4.5;
      }
      for (const z of this.zombieAI.zombies) {
        if (z.pos.distanceTo(pos) < 14) z.blindTimer = 4.0;
      }
      return;
    }

    // Frag or Barrel high-explosive blast
    this.ballistics.spawnExplosionFX(pos, pPos);
    const radius = type === 'barrel' ? 9.5 : 8.5;
    if (distP < radius) {
      const dmg = (1 - distP / radius) * 95;
      this.player.applyDamage(dmg, pos);
    }
    for (const b of this.botAI.bots) {
      if (!b.alive) continue;
      const d = b.pos.distanceTo(pos);
      if (d < radius) {
        const dmg = (1 - d / radius) * 180;
        if (this.botAI.damageBot(b, dmg, 'torso', undefined, false, this.ballistics)) {
          const blastDir = b.pos.clone().sub(pos).normalize();
          this.ballistics.spawnBloodBurst(b.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), blastDir, false, true, this.physics, true);
          this.recordPlayerKill(b.name, b.team, type === 'barrel' ? 'EXPLOSION' : 'M67 FRAG', false, d, false, false);
          if (this.currentConfig.mode === 'tdm' && b.team !== 'alpha') this.alphaScore++;
        }
      }
    }
    for (const z of this.zombieAI.zombies) {
      if (!z.alive) continue;
      const d = z.pos.distanceTo(pos);
      if (d < radius) {
        const dmg = (1 - d / radius) * 260;
        const r = this.zombieAI.damageZombie(z, dmg, 'torso', this.ballistics, this.sound);
        if (r.killed) {
          const blastDir = z.pos.clone().sub(pos).normalize();
          this.ballistics.spawnBloodBurst(z.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), blastDir, false, true, this.physics, true);
          this.zombiePoints += z.pointsValue;
          this.recordPlayerKill(z.archetype.toUpperCase(), 'zombie', type === 'barrel' ? 'EXPLOSION' : 'M67 FRAG', false, d, false, true);
        }
      }
    }
  }

  private handleMelee(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const reach = 2.6;
    for (const z of this.zombieAI.zombies) {
      if (!z.alive) continue;
      const to = new THREE.Vector3().subVectors(z.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), origin);
      if (to.length() <= reach && to.normalize().dot(dir) > 0.45) {
        const r = this.zombieAI.damageZombie(z, 65, 'torso', this.ballistics, this.sound, dir, false);
        z.vel.addScaledVector(dir, 6.5);
        this.ballistics.spawnBloodBurst(z.pos.clone().add(new THREE.Vector3(0, 1.15, 0)), dir, false, r.killed, this.physics, true);
        if (this.settings.gameplay.goreLevel !== 'off') {
          this.player.bloodDrops = Math.min(1, this.player.bloodDrops + 0.36);
        }
        this.sound.playMeleeHit(true);
        this.sound.playHitmarker(false, r.killed);
        if (r.killed) {
          this.zombiePoints += z.pointsValue;
          this.recordPlayerKill(z.archetype.toUpperCase(), 'zombie', 'MELEE', false, 1.5, true, true);
        }
        return;
      }
    }
    for (const b of this.botAI.bots) {
      if (!b.alive || (this.currentConfig.mode === 'tdm' && b.team === 'alpha')) continue;
      const to = new THREE.Vector3().subVectors(b.pos.clone().add(new THREE.Vector3(0, 1.1, 0)), origin);
      if (to.length() <= reach && to.normalize().dot(dir) > 0.45) {
        const killed = this.botAI.damageBot(b, 85, 'torso', dir, false, this.ballistics);
        this.ballistics.spawnBloodBurst(b.pos.clone().add(new THREE.Vector3(0, 1.15, 0)), dir, false, killed, this.physics, true);
        if (this.settings.gameplay.goreLevel !== 'off') {
          this.player.bloodDrops = Math.min(1, this.player.bloodDrops + 0.32);
        }
        this.sound.playMeleeHit(true);
        this.sound.playHitmarker(false, killed);
        if (killed) {
          this.recordPlayerKill(b.name, b.team, 'MELEE', false, 1.5, true, false);
          if (this.currentConfig.mode === 'tdm') this.alphaScore++;
        }
        return;
      }
    }
    const wallHit = this.physics.raycastWorld(origin, dir, 2.0);
    if (wallHit) {
      this.sound.playMeleeHit(false);
      this.ballistics.spawnImpactFX(wallHit.point, wallHit.normal, wallHit.material, false);
    }
  }

  private finishMatch(victory: boolean, headline: string, subline: string): void {
    if (this.matchEndedFlag) return;
    this.matchEndedFlag = true;
    this.screen = 'summary';
    this.input.setGameplayActive(false);
    this.input.exitPointerLock();

    const oldRank = this.profile.rank;
    const mode = this.currentConfig.mode;
    const xpEarned =
      mode === 'zombies'
        ? this.zombieWave * 180 + this.playerKills * 18 + this.playerHeadshots * 10
        : (victory ? 450 : 180) + this.playerKills * 65 + this.playerHeadshots * 35;
    const creditsEarned =
      mode === 'zombies'
        ? this.zombieWave * 140 + this.playerKills * 16 + this.bossesKilledThisMatch * 350
        : (victory ? 380 : 150) + this.playerKills * 45 + this.playerHeadshots * 25;

    this.profile.xp += xpEarned;
    this.profile.credits += creditsEarned;
    this.profile.careerStats.matchesPlayed++;
    if (victory && (mode === 'tdm' || mode === 'ffa')) this.profile.careerStats.matchesWon++;
    this.profile.careerStats.playTimeSeconds += Math.round(this.matchTime);
    this.profile.careerStats.bossKills += this.bossesKilledThisMatch;

    const rInfo = getRankFromXp(this.profile.xp);
    this.profile.rank = rInfo.rank;
    if (rInfo.rank > oldRank) this.sound.playUI('rankup');

    // Update contracts automatically
    const completedNames: string[] = [];
    for (const c of CONTRACTS) {
      let val = 0;
      if (c.metric === 'headshots') val = this.profile.careerStats.headshots;
      else if (c.metric === 'kills') val = this.profile.careerStats.kills;
      else if (c.metric === 'zombieWave') val = this.profile.careerStats.highestWave;
      else if (c.metric === 'tdmWins') val = this.profile.careerStats.matchesWon;
      else if (c.metric === 'suppressedKills') val = this.profile.careerStats.suppressedKills;
      else if (c.metric === 'cqbKills') val = this.profile.careerStats.cqbKills;
      else if (c.metric === 'longshotKills') val = this.profile.careerStats.longshotKills;
      else if (c.metric === 'bossKills') val = this.profile.careerStats.bossKills;
      else if (c.metric === 'weaponsOwned') val = this.profile.unlockedWeapons.length;

      this.profile.contractProgress[c.id] = val;
      if (val >= c.target && !this.profile.contractsClaimed.includes(c.id)) {
        this.profile.contractsClaimed.push(c.id);
        this.profile.credits += c.rewardCredits;
        this.profile.xp += c.rewardXp;
        completedNames.push(`${c.name} (+${c.rewardCredits} CR)`);
      }
    }

    this.updateProfile(this.profile);

    const summary: MatchSummary = {
      mode,
      map: this.currentConfig.map,
      victory,
      headline,
      subline,
      kills: this.playerKills,
      deaths: this.playerDeaths,
      headshots: this.playerHeadshots,
      accuracy: this.playerShotsFired > 0 ? Math.round((this.playerShotsHit / this.playerShotsFired) * 100) : 0,
      wavesSurvived: this.zombieWave,
      bossesKilled: this.bossesKilledThisMatch,
      scoreAlpha: this.alphaScore,
      scoreSyndicate: this.syndicateScore,
      xpEarned,
      creditsEarned,
      oldRank,
      newRank: this.profile.rank,
      contractsCompleted: completedNames,
      durationSeconds: Math.round(this.matchTime),
    };
    bus.emit('matchEnded', summary);
  }

  // ======================= MAIN LOOP =======================
  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.elapsedTime += dt;

    if (this.screen === 'menu' || this.screen === 'summary') {
      // Clean hero framing: Deploy puts full rifle in open upper-left; Armory centers full gun between sidebars!
      const targetX = this.armoryFocus ? 0.0 : 0.28;
      const targetY = this.armoryFocus ? 0.05 : -0.10;
      const dist = this.armoryFocus ? this.orbitZoom : 1.78;
      const yaw = this.armoryFocus ? this.orbitYaw : Math.sin(this.elapsedTime * 0.28) * 0.34 + 0.18;
      this.menuCamera.position.set(
        targetX + Math.sin(yaw) * dist * Math.cos(this.orbitPitch),
        targetY + 0.12 + Math.sin(this.orbitPitch) * dist,
        Math.cos(yaw) * dist * Math.cos(this.orbitPitch)
      );
      this.menuCamera.lookAt(targetX, targetY, 0.0);
      this.workbenchPivot.position.y = 0.0;

      this.pipeline.updateExposure(dt, this.menuEnv.baseExposure, 0.85, 0, false, 0);
      this.pipeline.render(dt, 0, 0, 0, {
        time: this.elapsedTime,
        distortion: 0,
        chromaticAberration: 0,
        grain: 0.015,
        sharpness: 0.2,
        vignette: 0.28,
        motionBlurX: 0,
        motionBlurY: 0,
        suppression: 0,
        bloodDrops: 0,
        rainDrops: 0,
        nvgMode: 0,
        signalGlitch: 0,
        lensActive: false,
      });
      return;
    }

    if (this.screen === 'playing' && !this.shopPaused) {
      this.updateActiveMatch(dt);
    }

    // Render active match even when paused (frozen behind smoked glass pause overlay!)
    const zone = this.activeMap ? this.physics.sampleZone(this.player.feetPos, this.activeMap.defaultBrightness) : { indoor: false, brightness: 0.9 };
    const lookingUp = new THREE.Vector3(0, 0, -1).applyQuaternion(this.worldCamera.quaternion).y;
    const nvgMode = this.player.nvgActive
      ? this.settings.bodycam.nvgPhosphor === 'white' ? 1 : this.settings.bodycam.nvgPhosphor === 'green' ? 2 : 3
      : 0;

    this.pipeline.updateExposure(
      dt,
      this.activeEnv?.baseExposure ?? 1.0,
      this.zombieIsBlackout || this.rangeBlackout ? 0.2 : zone.brightness,
      lookingUp,
      this.vm.flashlightOn,
      this.vm.getMuzzleFlashIntensity()
    );

    this.pipeline.render(dt, this.player.flashbangBlind, this.player.damageFlash, nvgMode, {
      time: this.elapsedTime,
      distortion: this.settings.bodycam.distortion * (1 - this.vm.scopeBlend * 0.92),
      chromaticAberration: this.settings.bodycam.chromaticAberration * (1 - this.vm.scopeBlend * 0.65),
      grain: this.settings.bodycam.grain,
      sharpness: this.settings.bodycam.sharpness,
      vignette: 0.56,
      halation: this.settings.bodycam.lensHalation,
      motionBlurX: this.player.lastTurnVelX * 0.55,
      motionBlurY: this.player.lastTurnVelY * 0.55,
      suppression: this.player.suppression,
      bloodDrops: this.settings.bodycam.lensDroplets && this.settings.gameplay.goreLevel !== 'off' ? this.player.bloodDrops : 0,
      rainDrops: this.settings.bodycam.lensDroplets && this.activeMap?.hasRain && !zone.indoor ? 0.85 : 0,
      nvgMode,
      signalGlitch: this.signalGlitch,
      lensActive: true,
    });

    this.input.endFrame();
  };

  private updateActiveMatch(dt: number): void {
    const map = this.activeMap;
    if (!map) return;

    this.matchTime += dt;

    // Hotkey shortcuts for overlays
    if (this.input.wasPressed('pause')) {
      this.pauseMatch();
      return;
    }
    if (this.input.wasPressed('fieldShop') && (this.currentConfig.mode === 'zombies' || this.currentConfig.mode === 'range')) {
      bus.emit('openShop', true);
    }
    if (this.input.wasPressed('squadCommand') && this.currentConfig.mode !== 'ffa' && this.currentConfig.mode !== 'range') {
      bus.emit('squadMenu', true);
    }
    if (this.currentConfig.mode === 'range' && this.input.wasCodePressed('KeyL')) {
      this.toggleRangeBlackout();
    }

    // Player update
    this.player.update(dt, this.input, this.physics, this.worldCamera, this.vm, this.sound, {
      onFireShot: (def, stats, o, d) => this.handlePlayerFire(def, stats, o, d),
      onThrowGrenade: (o, d, t) => this.ballistics.throwGrenade(o, d, t),
      onMelee: (o, d) => this.handleMelee(o, d),
    });

    // Death & respawn logic
    if (!this.player.alive) {
      this.signalGlitch = damp(this.signalGlitch, 0.85, 6, dt);
      if (this.player.deathTimer <= 0) {
        if (this.currentConfig.mode === 'zombies') {
          this.finishMatch(false, 'OPERATOR MIA', `SURVIVED TO WAVE ${this.zombieWave}`);
          return;
        } else {
          this.playerDeaths++;
          this.profile.careerStats.deaths++;
          const spPool = this.currentConfig.mode === 'ffa' ? map.ffaSpawns : map.alphaSpawns;
          const sp = spPool[Math.floor(Math.random() * spPool.length)].clone();
          this.player.respawn(sp, 0, this.vm);
          this.signalGlitch = 0;
        }
      }
    } else {
      this.signalGlitch = damp(this.signalGlitch, 0, 8, dt);
    }

    // Sync spatial audio listener & indoor/outdoor reverb
    const zone = this.physics.sampleZone(this.player.feetPos, map.defaultBrightness);
    this.audio.setEnvironmentIndoor(zone.indoor ? 1.0 : 0.0, dt);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.worldCamera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.worldCamera.quaternion);
    this.audio.updateListener(this.worldCamera.position, fwd, up);

    // Sync viewmodel lighting to player's live world zone
    const moodTint = map.mood === 'underground' ? 0x6c8299 : map.mood === 'duskRain' ? 0x7a92ab : 0xdde5ee;
    this.vm.updateEnvironmentLighting(
      this.zombieIsBlackout || this.rangeBlackout ? 0.22 : zone.brightness,
      new THREE.Color(moodTint),
      this.activeEnv?.envTexture ?? null
    );

    // Build unified targetable list for Bot AI
    const targets: TargetableEntity[] = [
      {
        id: 'player',
        name: this.settings.bodycam.callsign || 'SPECTRE-1',
        team: this.currentConfig.mode === 'ffa' ? 'ffa' : 'alpha',
        pos: this.player.feetPos,
        eyePos: this.worldCamera.position,
        alive: this.player.alive,
        isPlayer: true,
      },
      ...this.botAI.bots.map((b) => ({
        id: b.id,
        name: b.name,
        team: b.team,
        pos: b.pos,
        eyePos: new THREE.Vector3(b.pos.x, b.pos.y + 1.48, b.pos.z),
        alive: b.alive,
      })),
      ...this.zombieAI.zombies.map((z) => ({
        id: z.id,
        name: z.archetype.toUpperCase(),
        team: 'zombie' as TeamId,
        pos: z.pos,
        eyePos: new THREE.Vector3(z.pos.x, z.pos.y + 1.35, z.pos.z),
        alive: z.alive,
      })),
    ];

    this.botAI.update(
      dt,
      this.elapsedTime,
      this.physics,
      map.nav,
      this.sound,
      this.ballistics,
      targets,
      this.player.feetPos,
      this.currentConfig.mode === 'ffa',
      {
        onBotHitTarget: (attacker: BotEntity, target: TargetableEntity, damage: number, fromPos: THREE.Vector3) => {
          if (target.isPlayer) {
            const died = this.player.applyDamage(damage, fromPos);
            if (died) {
              attacker.kills++;
              attacker.score += 100;
              if (this.currentConfig.mode === 'tdm') this.syndicateScore++;
              bus.emit('kill', {
                id: ++this.killFeedCounter,
                killerName: attacker.name,
                killerTeam: attacker.team,
                victimName: this.settings.bodycam.callsign || 'SPECTRE-1',
                victimTeam: 'alpha',
                weaponName: 'CARBINE',
                headshot: false,
                timestamp: Date.now(),
              });
            }
          } else if (target.team === 'zombie') {
            const z = this.zombieAI.zombies.find((zz) => zz.id === target.id);
            if (z) {
              const r = this.zombieAI.damageZombie(z, damage * 1.45, 'torso', this.ballistics, this.sound);
              if (r.killed) {
                attacker.kills++;
                attacker.score += z.pointsValue;
                if (z.archetype === 'boss') this.bossesKilledThisMatch++;
                bus.emit('kill', {
                  id: ++this.killFeedCounter,
                  killerName: attacker.name,
                  killerTeam: attacker.team,
                  victimName: z.archetype.toUpperCase(),
                  victimTeam: 'zombie',
                  weaponName: 'CARBINE',
                  headshot: false,
                  timestamp: Date.now(),
                });
              }
            }
          } else {
            const victim = this.botAI.bots.find((bb) => bb.id === target.id);
            if (victim && this.botAI.damageBot(victim, damage * 1.65, 'torso', undefined, false, this.ballistics)) {
              attacker.kills++;
              attacker.score += 100;
              if (this.currentConfig.mode === 'tdm') {
                if (attacker.team === 'alpha') this.alphaScore++;
                else this.syndicateScore++;
              }
              bus.emit('kill', {
                id: ++this.killFeedCounter,
                killerName: attacker.name,
                killerTeam: attacker.team,
                victimName: victim.name,
                victimTeam: victim.team,
                weaponName: 'CARBINE',
                headshot: Math.random() < 0.25,
                timestamp: Date.now(),
              });
            }
          }
        },
        onRespawnRequested: (bot: BotEntity) => {
          const pool =
            this.currentConfig.mode === 'ffa' ? map.ffaSpawns :
            bot.team === 'alpha' ? map.alphaSpawns : map.syndicateSpawns;
          const sp = pool[Math.floor(Math.random() * pool.length)].clone();
          this.botAI.respawnBot(bot, sp);
        },
      }
    );

    // Zombie Mode wave progression
    if (this.currentConfig.mode === 'zombies') {
      const aliveZombies = this.zombieAI.zombies.filter((z) => z.alive).length;
      if (this.zombieIntermission > 0) {
        this.zombieIntermission -= dt;
        if (this.zombieIntermission <= 0) this.startNextZombieWave();
      } else if (this.zombiesToSpawn > 0) {
        this.zombieSpawnTimer -= dt;
        if (this.zombieSpawnTimer <= 0 && aliveZombies < 16) {
          this.zombieSpawnTimer = Math.max(0.45, 1.45 - this.zombieWave * 0.08);
          this.zombiesToSpawn--;
          const arch = this.pickZombieArchetype();
          const safeSpawns = map.zombieSpawns.filter((s) => s.distanceTo(this.player.feetPos) >= 11.0);
          const pool = safeSpawns.length > 0 ? safeSpawns : map.zombieSpawns;
          const sp = pool[Math.floor(Math.random() * pool.length)].clone();
          const scale = 1 + (this.zombieWave - 1) * 0.14;
          this.zombieAI.spawnZombie(arch, sp, scale);
        }
      } else if (aliveZombies === 0) {
        this.zombieIntermission = 12.0;
        this.zombiePoints += 300 + this.zombieWave * 75;
        this.zombieIsBlackout = false;
        bus.emit('banner', { title: `WAVE ${this.zombieWave} CLEARED`, subtitle: 'RESUPPLY [B] • NEXT WAVE IN 12S', color: 'green', duration: 3.5 });
      }

      bus.emit('waveChanged', {
        wave: this.zombieWave,
        remaining: aliveZombies + this.zombiesToSpawn,
        isBlackout: this.zombieIsBlackout,
        isBoss: Boolean(this.zombieAI.getActiveBoss()),
        intermission: this.zombieIntermission,
      });

      this.zombieAI.update(
        dt,
        this.elapsedTime,
        this.physics,
        map.nav,
        this.sound,
        this.player.feetPos,
        this.player.alive,
        this.botAI.bots.filter((b) => b.team === 'alpha').map((b) => ({ id: b.id, pos: b.pos, alive: b.alive })),
        (targetId, isPlayer, dmg, fromPos) => {
          if (isPlayer) this.player.applyDamage(dmg, fromPos);
          else {
            const ally = this.botAI.bots.find((b) => b.id === targetId);
            if (ally) this.botAI.damageBot(ally, dmg * 0.5, 'torso', undefined, false, this.ballistics);
          }
        }
      );
    }

    // Update ballistics, decals, shells, barrels, steel targets, grenades
    this.ballistics.update(dt, this.physics, map.barrels, map.steelTargets, (pos, type) => this.handleExplosion(pos, type));

    // Animate flickering fluorescent/emergency lights & blackout waves
    for (const fl of map.flickerLights) {
      let mult = this.zombieIsBlackout || this.rangeBlackout ? 0.14 : 1.0;
      if (fl.flickerSpeed > 0) {
        const wave = Math.sin(this.elapsedTime * fl.flickerSpeed * 6.0 + fl.phase);
        if (wave > 0.72) mult *= 0.25;
        else if (wave > 0.55) mult *= 0.75;
      }
      fl.light.intensity = fl.baseIntensity * mult;
      if (fl.bulbMat && fl.baseBulbColor) {
        fl.bulbMat.color.copy(fl.baseBulbColor).multiplyScalar(Math.max(0.08, mult));
      }
    }

    // Animate drifting smoke flipbook plumes & MaterialUnify raindrop ripples
    updateUnifyTime(this.elapsedTime);
    if (map.smokePlumes && map.smokePlumes.length > 0) {
      for (const pl of map.smokePlumes) {
        const idx = Math.floor(this.elapsedTime * pl.speed + pl.phase) % 64;
        const col = idx % 8;
        const row = Math.floor(idx / 8);
        pl.tex.offset.set(col / 8, 1 - (row + 1) / 8);
      }
    }

    // Animate rain streak curtain & drifting dust
    if (map.rainSystem) {
      const posAttr = map.rainSystem.geometry.attributes.position as THREE.BufferAttribute;
      const drop = dt * 22;
      for (let i = 0; i < posAttr.count; i += 2) {
        let y0 = posAttr.getY(i) - drop;
        let y1 = posAttr.getY(i + 1) - drop;
        if (y1 < 0) {
          const streakLen = y1 - y0;
          y0 = 16;
          y1 = 16 + streakLen;
        }
        posAttr.setY(i, y0);
        posAttr.setY(i + 1, y1);
      }
      posAttr.needsUpdate = true;
    }
    if (this.activeEnv?.skyMesh) {
      const mat = this.activeEnv.skyMesh.material as THREE.ShaderMaterial;
      if (mat.uniforms?.uTime) mat.uniforms.uTime.value = this.elapsedTime;
    }

    // Win/Time checks for TDM & FFA
    if (this.currentConfig.mode === 'tdm') {
      if (this.alphaScore >= this.currentConfig.scoreLimit) {
        this.finishMatch(true, 'OPERATION COMPLETE', `ALPHA ${this.alphaScore} — ${this.syndicateScore} SYNDICATE`);
      } else if (this.syndicateScore >= this.currentConfig.scoreLimit) {
        this.finishMatch(false, 'SECTOR LOST', `ALPHA ${this.alphaScore} — ${this.syndicateScore} SYNDICATE`);
      } else if (this.matchTime >= this.currentConfig.timeLimitSeconds) {
        const won = this.alphaScore >= this.syndicateScore;
        this.finishMatch(won, won ? 'VICTORY — TIME EXPIRED' : 'DEFEAT — TIME EXPIRED', `ALPHA ${this.alphaScore} — ${this.syndicateScore} SYNDICATE`);
      }
    } else if (this.currentConfig.mode === 'ffa') {
      const topBot = Math.max(0, ...this.botAI.bots.map((b) => b.kills));
      if (this.playerKills >= this.currentConfig.scoreLimit) {
        this.finishMatch(true, 'FFA CHAMPION', `${this.playerKills} ELIMINATIONS`);
      } else if (topBot >= this.currentConfig.scoreLimit) {
        this.finishMatch(false, 'MATCH OVER', `${this.playerKills} ELIMINATIONS`);
      }
    }
  }

  private pickZombieArchetype(): ZombieArchetype {
    if (this.zombieWave % 5 === 0 && this.zombiesToSpawn === 1) return 'boss';
    const r = Math.random();
    if (this.zombieWave >= 4 && r < 0.16) return 'spitter';
    if (this.zombieWave >= 3 && r < 0.34) return 'brute';
    if (this.zombieWave >= 2 && r < 0.62) return 'sprinter';
    return 'walker';
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('fullscreenchange', this.onFullscreenChange);
    window.removeEventListener('keydown', this.onGlobalKeyDown);
    window.removeEventListener('pointerdown', this.onFirstUserGesture);
    this.input.dispose();
    this.audio.stopAmbience();
    this.pipeline.dispose();
  }
}
