import * as THREE from 'three';
import { GameSettings } from '../types/settings';
import { PlayerProfile } from '../types/game';
import { ComputedWeaponStats, WeaponDefinition, WeaponRuntimeState } from '../types/weapons';
import { computeWeaponStats } from '../data/attachmentsData';
import { getWeaponById } from '../data/weaponsData';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { InputManager } from '../core/InputManager';
import { ViewmodelController } from '../weapons/ViewmodelController';
import { SoundBank } from '../audio/SoundBank';
import { clamp, damp } from '../core/MathUtils';
import { bus } from '../core/EventBus';

export class PlayerController {
  public readonly feetPos = new THREE.Vector3(0, 0.1, 14);
  public readonly vel = new THREE.Vector3();
  public yaw = 0;
  public pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  public onGround = true;
  public alive = true;
  public deathTimer = 0;
  public spawnInvulnTimer = 0;

  // Vitals & tactical inventory
  public hp = 100;
  public maxHp = 100;
  public armor = 0;
  public maxArmor = 100;
  public stamina = 100;
  public bleeding = false;
  public frags = 2;
  public flashbangs = 2;
  public medkits = 1;
  public sparePlates = 2;
  public nvgActive = false;

  // Weapon slots
  public activeSlot: 'primary' | 'secondary' = 'primary';
  public slots: Record<'primary' | 'secondary', WeaponRuntimeState>;
  private fireCooldown = 0;
  public meleeCooldown = 0;
  public readonly meleeCooldownMax = 0.90;
  private triggerWasHeld = false;
  private burstRemaining = 0;
  private footstepDist = 0;
  private currentHeight = 1.68;
  private currentLean = 0;
  private landingDip = 0;
  private damageShake = 0;
  private recoilRoll = 0;
  private camBobPhase = 0;
  private camBobAmp = 0;
  private smoothFeetY: number | null = null;
  private fireSprintBlockTimer = 0;
  public flashbangBlind = 0;
  public suppression = 0;
  public damageFlash = 0;
  public bloodDrops = 0;
  public isAds = false;
  public isSprinting = false;
  public isMoving = false;
  public isCrouching = false;

  public lastTurnVelX = 0;
  public lastTurnVelY = 0;

  private profile: PlayerProfile;
  private settings: GameSettings;

  constructor(profile: PlayerProfile, settings: GameSettings) {
    this.profile = profile;
    this.settings = settings;
    this.slots = {
      primary: this.makeRuntimeState(profile.equippedPrimary),
      secondary: this.makeRuntimeState(profile.equippedSecondary),
    };
  }

  private makeRuntimeState(weaponId: string): WeaponRuntimeState {
    const def = getWeaponById(weaponId);
    const stats = computeWeaponStats(def, this.profile.weaponAttachments[weaponId]);
    return {
      weaponId: def.id,
      ammoInMag: stats.magSize,
      reserveAmmo: stats.reserveAmmo,
      fireModeIndex: 0,
      reloading: false,
      reloadTimer: 0,
      reloadDuration: stats.reloadTime,
      reloadEmpty: false,
      cycleTimer: 0,
      overclockTier: 0,
    };
  }

  updateReferences(profile: PlayerProfile, settings: GameSettings): void {
    this.profile = profile;
    this.settings = settings;
  }

  hasPerk(perkId: string): boolean {
    return this.profile.activePerks.includes(perkId);
  }

  getActiveWeaponState(): WeaponRuntimeState {
    return this.slots[this.activeSlot];
  }

  getActiveWeaponDef(): WeaponDefinition {
    return getWeaponById(this.getActiveWeaponState().weaponId);
  }

  getActiveWeaponStats(): ComputedWeaponStats {
    const st = this.getActiveWeaponState();
    const def = getWeaponById(st.weaponId);
    const stats = computeWeaponStats(def, this.profile.weaponAttachments[def.id], st.overclockTier);
    if (this.hasPerk('sleight_of_hand')) {
      stats.reloadTime *= 0.75;
      stats.emptyReloadTime *= 0.75;
    }
    if (this.hasPerk('quick_draw')) {
      stats.adsTime *= 0.8;
    }
    if (this.hasPerk('hollow_point')) {
      stats.headshotMult *= 1.15;
    }
    return stats;
  }

  respawn(spawnPos: THREE.Vector3, lookYaw: number, vm: ViewmodelController): void {
    this.feetPos.copy(spawnPos);
    this.smoothFeetY = spawnPos.y;
    this.fireSprintBlockTimer = 0;
    this.meleeCooldown = 0;
    this.vel.set(0, 0, 0);
    this.yaw = lookYaw;
    this.pitch = 0;
    this.targetYaw = lookYaw;
    this.targetPitch = 0;
    this.hp = this.maxHp;
    this.armor = this.hasPerk('trauma_plates') ? 50 : 0;
    this.stamina = 100;
    this.bleeding = false;
    this.alive = true;
    this.deathTimer = 0;
    this.spawnInvulnTimer = 3.0;
    this.flashbangBlind = 0;
    this.suppression = 0;
    this.damageFlash = 0;
    this.bloodDrops = 0;
    this.frags = 2;
    this.flashbangs = 2;
    this.medkits = 1;
    this.sparePlates = this.hasPerk('trauma_plates') ? 3 : 2;

    this.slots.primary = this.makeRuntimeState(this.profile.equippedPrimary);
    this.slots.secondary = this.makeRuntimeState(this.profile.equippedSecondary);
    this.activeSlot = 'primary';
    this.syncViewmodelWeapon(vm);
  }

  swapWeapon(slot: 'primary' | 'secondary', vm: ViewmodelController, sound: SoundBank): void {
    if (slot === this.activeSlot) return;
    const cur = this.getActiveWeaponState();
    cur.reloading = false;
    this.burstRemaining = 0;
    this.activeSlot = slot;
    sound.playToggleSwitch(true);
    this.syncViewmodelWeapon(vm);
    bus.emit('ammoChanged', undefined);
  }

  hotEquipWeapon(weaponId: string, vm: ViewmodelController): void {
    const def = getWeaponById(weaponId);
    const slot = def.slot;
    this.slots[slot] = this.makeRuntimeState(weaponId);
    this.activeSlot = slot;
    this.syncViewmodelWeapon(vm);
    bus.emit('ammoChanged', undefined);
  }

  syncViewmodelWeapon(vm: ViewmodelController): void {
    const def = this.getActiveWeaponDef();
    const stats = this.getActiveWeaponStats();
    const cfg = this.profile.weaponAttachments[def.id] ?? {};
    const skin = this.profile.weaponSkins[def.id] ?? 'matte_black';
    vm.equipWeapon(def, stats, cfg, skin);
  }

  refillAmmo(): void {
    for (const key of ['primary', 'secondary'] as const) {
      const s = this.slots[key];
      const def = getWeaponById(s.weaponId);
      const stats = computeWeaponStats(def, this.profile.weaponAttachments[def.id], s.overclockTier);
      s.ammoInMag = stats.magSize;
      s.reserveAmmo = stats.reserveAmmo;
    }
    bus.emit('ammoChanged', undefined);
  }

  applyDamage(amount: number, fromPos?: THREE.Vector3): boolean {
    if (!this.alive || this.spawnInvulnTimer > 0) return false;
    let remaining = amount;
    if (this.armor > 0) {
      const absorbed = Math.min(this.armor, amount * 0.55);
      this.armor -= absorbed;
      remaining -= absorbed;
    }
    this.hp = Math.max(0, this.hp - remaining);
    this.damageFlash = Math.min(1, this.damageFlash + 0.55);
    this.suppression = Math.min(1, this.suppression + 0.35);
    this.bloodDrops = Math.min(1, this.bloodDrops + 0.25);
    this.damageShake = Math.min(1, this.damageShake + 0.6);

    if (amount >= 20 && Math.random() < 0.35) {
      this.bleeding = true;
    }

    let dirAngle = 0;
    if (fromPos) {
      const dx = fromPos.x - this.feetPos.x;
      const dz = fromPos.z - this.feetPos.z;
      const worldAngle = Math.atan2(dx, dz);
      dirAngle = worldAngle - this.yaw;
    }
    bus.emit('playerDamaged', { amount: remaining, directionAngle: dirAngle, bleed: this.bleeding });

    if (this.hp <= 0) {
      this.alive = false;
      this.deathTimer = 3.5;
      return true;
    }
    return false;
  }

  update(
    dt: number,
    input: InputManager,
    physics: PhysicsWorld,
    camera: THREE.PerspectiveCamera,
    vm: ViewmodelController,
    sound: SoundBank,
    callbacks: {
      onFireShot: (def: WeaponDefinition, stats: ComputedWeaponStats, rayOrigin: THREE.Vector3, rayDir: THREE.Vector3) => void;
      onThrowGrenade: (origin: THREE.Vector3, dir: THREE.Vector3, type: 'frag' | 'flash') => void;
      onMelee: (origin: THREE.Vector3, dir: THREE.Vector3) => void;
    }
  ): void {
    // Decay FX & cooldowns
    this.meleeCooldown = Math.max(0, this.meleeCooldown - dt);
    this.spawnInvulnTimer = Math.max(0, this.spawnInvulnTimer - dt);
    this.flashbangBlind = Math.max(0, this.flashbangBlind - dt * 0.32);
    this.suppression = Math.max(0, this.suppression - dt * 0.38);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.4);
    this.bloodDrops = Math.max(0, this.bloodDrops - dt * 0.14);
    this.damageShake = Math.max(0, this.damageShake - dt * 3.8);
    this.recoilRoll = damp(this.recoilRoll, 0, 14, dt);

    if (!this.alive) {
      this.deathTimer = Math.max(0, this.deathTimer - dt);
      return;
    }

    // Bleeding drain
    if (this.bleeding && this.hp > 18) {
      this.hp = Math.max(18, this.hp - dt * 1.4);
    }

    // Mouse look routed through ViewmodelController + ultra-snappy micro-jitter smoothing
    // (smooths 0/2-event rAF-vs-mouse-polling judder on macOS without adding noticeable input lag!)
    const mouse = input.consumeMouseDelta();
    this.isAds = input.isHeld('ads');
    const look = vm.applyMouseInput(mouse.x, mouse.y, this.settings, this.isAds);
    this.targetYaw += look.turnYaw;
    this.targetPitch = clamp(this.targetPitch + look.turnPitch, -Math.PI * 0.46, Math.PI * 0.46);
    this.yaw = damp(this.yaw, this.targetYaw, 62, dt);
    this.pitch = damp(this.pitch, this.targetPitch, 62, dt);
    const frameNorm = 1 / Math.max(0.5, dt * 60);
    this.lastTurnVelX = damp(this.lastTurnVelX, clamp(mouse.x * 0.014 * frameNorm, -1, 1), 16, dt);
    this.lastTurnVelY = damp(this.lastTurnVelY, clamp(mouse.y * 0.014 * frameNorm, -1, 1), 16, dt);

    // Movement input
    let ix = 0, iz = 0;
    if (input.isHeld('moveForward')) iz -= 1;
    if (input.isHeld('moveBackward')) iz += 1;
    if (input.isHeld('moveLeft')) ix -= 1;
    if (input.isHeld('moveRight')) ix += 1;
    const hasMove = ix !== 0 || iz !== 0;
    if (hasMove) {
      const len = Math.hypot(ix, iz);
      ix /= len; iz /= len;
    }

    // Crouch clearance check
    const wantCrouch = input.isHeld('crouch');
    if (wantCrouch) {
      this.isCrouching = true;
    } else if (this.isCrouching && physics.canStandUp(this.feetPos, 0.34, 1.72)) {
      this.isCrouching = false;
    }

    const fireHeld = input.isHeld('fire');
    const wState = this.getActiveWeaponState();
    this.fireSprintBlockTimer = Math.max(0, this.fireSprintBlockTimer - dt);
    if (fireHeld || wState.reloading) {
      this.fireSprintBlockTimer = Math.max(this.fireSprintBlockTimer, 0.30);
    }

    const wantSprint =
      input.isHeld('sprint') &&
      iz < -0.1 &&
      !this.isCrouching &&
      !this.isAds &&
      !fireHeld &&
      this.fireSprintBlockTimer <= 0 &&
      this.stamina > 8;
    this.isSprinting = wantSprint && hasMove;
    const maxStamina = this.hasPerk('marathon_cardio') ? 135 : 100;
    if (this.isSprinting) {
      this.stamina = Math.max(0, this.stamina - dt * 16);
    } else {
      this.stamina = Math.min(maxStamina, this.stamina + dt * (this.hasPerk('marathon_cardio') ? 26 : 18));
    }

    const def = this.getActiveWeaponDef();
    const stats = this.getActiveWeaponStats();
    const mobility = def.mobility;
    const baseSpeed = this.isCrouching
      ? 2.15
      : this.isSprinting
        ? (this.hasPerk('marathon_cardio') ? 6.9 : 6.25)
        : this.isAds
          ? 2.65
          : 4.15;
    const moveSpeed = baseSpeed * mobility;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const wishX = (ix * cosY + iz * sinY) * moveSpeed;
    const wishZ = (-ix * sinY + iz * cosY) * moveSpeed;
    const accel = this.onGround ? 14 : 4.5;
    this.vel.x = damp(this.vel.x, wishX, accel, dt);
    this.vel.z = damp(this.vel.z, wishZ, accel, dt);

    if (input.wasPressed('jump') && this.onGround && !this.isCrouching) {
      this.vel.y = 7.4;
      this.onGround = false;
    }

    const wasGrounded = this.onGround;
    const prevVelY = this.vel.y;
    const targetHeight = this.isCrouching ? 1.05 : 1.68;
    this.currentHeight = damp(this.currentHeight, targetHeight, 11, dt);

    const step = physics.moveCapsule(this.feetPos, this.vel, 0.34, this.currentHeight, dt);
    this.onGround = step.onGround;
    if (!wasGrounded && this.onGround && prevVelY < -3.5) {
      this.landingDip = clamp(-prevVelY * 0.025, 0.05, 0.24);
      sound.playFootstep(physics.getSurfaceBelow(this.feetPos), true);
    }
    this.landingDip = damp(this.landingDip, 0, 10, dt);

    const horizSpeed = Math.hypot(this.vel.x, this.vel.z);
    this.isMoving = horizSpeed > 0.35;

    // Footsteps audio
    if (this.onGround && this.isMoving) {
      this.footstepDist += horizSpeed * dt;
      const stride = this.isSprinting ? 2.25 : this.isCrouching ? 1.45 : 1.85;
      if (this.footstepDist >= stride) {
        this.footstepDist = 0;
        sound.playFootstep(physics.getSurfaceBelow(this.feetPos), this.isSprinting);
      }
    }

    // Tactical Lean (Q / E) with real wall-clip raycast!
    const rawLean = (input.isHeld('leanRight') ? 1 : 0) - (input.isHeld('leanLeft') ? 1 : 0);
    const mountOffset =
      this.settings.bodycam.cameraMount === 'chest' ? -0.11 :
      this.settings.bodycam.cameraMount === 'helmet' ? 0.04 : 0;

    // Smooth tiny 1-3cm floor seam step-ups so camera never vibrates vertically
    if (this.smoothFeetY === null) this.smoothFeetY = this.feetPos.y;
    const yDiff = Math.abs(this.feetPos.y - this.smoothFeetY);
    this.smoothFeetY = yDiff > 0.45 ? this.feetPos.y : damp(this.smoothFeetY, this.feetPos.y, 24, dt);

    const baseEye = new THREE.Vector3(this.feetPos.x, this.smoothFeetY + this.currentHeight + mountOffset - this.landingDip, this.feetPos.z);
    const rightVec = new THREE.Vector3(cosY, 0, -sinY);
    let safeLean = 0;
    if (rawLean !== 0) {
      const dir = rightVec.clone().multiplyScalar(rawLean);
      safeLean = rawLean * physics.checkLeanOffset(baseEye, dir, 0.34);
    }
    this.currentLean = damp(this.currentLean, safeLean, 12, dt);

    // Continuous phase-integrated headbob (ZERO phase jump when toggling sprint/walk!)
    const targetFreq = this.isMoving && this.onGround ? (this.isSprinting ? 10.0 : this.isCrouching ? 6.5 : 8.2) : 1.5;
    const targetAmp = this.settings.bodycam.headbob * (this.isMoving && this.onGround ? (this.isSprinting ? 0.024 : 0.014) : 0.0025);
    this.camBobPhase = (this.camBobPhase + dt * targetFreq) % (Math.PI * 200);
    this.camBobAmp = damp(this.camBobAmp, targetAmp, 10, dt);

    const shakeX = (Math.random() - 0.5) * this.damageShake * 0.08;
    const shakeY = (Math.random() - 0.5) * this.damageShake * 0.08;

    camera.position.copy(baseEye).addScaledVector(rightVec, this.currentLean);
    camera.position.y += Math.sin(this.camBobPhase) * this.camBobAmp;

    const euler = new THREE.Euler(
      this.pitch + shakeY,
      this.yaw + shakeX,
      -this.currentLean * 0.24 + this.recoilRoll + Math.cos(this.camBobPhase * 0.5) * this.camBobAmp * 0.25,
      'YXZ'
    );
    camera.quaternion.setFromEuler(euler);

    // Weapon switching & wheel
    const wheel = input.consumeWheel();
    if (input.wasPressed('weaponPrimary')) this.swapWeapon('primary', vm, sound);
    if (input.wasPressed('weaponSecondary')) this.swapWeapon('secondary', vm, sound);
    if (wheel !== 0) {
      this.swapWeapon(this.activeSlot === 'primary' ? 'secondary' : 'primary', vm, sound);
    }

    // Tactical toggles: Flashlight / Laser / NVG / Fire Mode / Inspect
    if (input.wasPressed('flashlight')) {
      vm.flashlightOn = !vm.flashlightOn;
      sound.playToggleSwitch(vm.flashlightOn);
    }
    if (input.wasPressed('laser')) {
      vm.laserOn = !vm.laserOn;
      sound.playToggleSwitch(vm.laserOn);
    }
    if (input.wasPressed('nvg')) {
      this.nvgActive = !this.nvgActive;
      sound.playToggleSwitch(this.nvgActive, true);
    }
    if (input.wasPressed('inspect')) {
      vm.triggerInspect();
      sound.playToggleSwitch(true);
    }
    if (input.wasPressed('fireMode') && def.fireModes.length > 1) {
      wState.fireModeIndex = (wState.fireModeIndex + 1) % def.fireModes.length;
      sound.playToggleSwitch(true);
      bus.emit('ammoChanged', undefined);
    }

    // Consumables: Medkit / Armor Plate / Grenades / Melee
    if (input.wasPressed('medkit') && this.medkits > 0 && (this.hp < this.maxHp || this.bleeding)) {
      this.medkits--;
      this.hp = Math.min(this.maxHp, this.hp + 60);
      this.bleeding = false;
      this.bloodDrops = 0;
      sound.playHealOrPlate(false);
    }
    if (input.wasPressed('armorPlate') && this.sparePlates > 0 && this.armor < this.maxArmor) {
      this.sparePlates--;
      this.armor = Math.min(this.maxArmor, this.armor + 50);
      sound.playHealOrPlate(true);
    }
    if (input.wasPressed('fragGrenade') && this.frags > 0) {
      this.frags--;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      callbacks.onThrowGrenade(camera.position.clone(), fwd, 'frag');
      sound.playToggleSwitch(true);
    }
    if (input.wasPressed('flashbang') && this.flashbangs > 0) {
      this.flashbangs--;
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      callbacks.onThrowGrenade(camera.position.clone(), fwd, 'flash');
      sound.playToggleSwitch(true);
    }
    if (input.wasPressed('melee') && this.meleeCooldown <= 0 && !wState.reloading) {
      this.meleeCooldown = this.meleeCooldownMax;
      this.fireSprintBlockTimer = Math.max(this.fireSprintBlockTimer, 0.36);
      vm.triggerMelee();
      sound.playMeleeSwing();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
      callbacks.onMelee(camera.position.clone(), fwd);
    }

    // Reload logic
    if (input.wasPressed('reload') && !wState.reloading && wState.ammoInMag < stats.magSize && wState.reserveAmmo > 0) {
      wState.reloading = true;
      wState.reloadEmpty = wState.ammoInMag === 0;
      wState.reloadDuration = wState.reloadEmpty ? stats.emptyReloadTime : stats.reloadTime;
      wState.reloadTimer = 0;
      sound.playReloadStage('magOut');
    }

    if (wState.reloading) {
      const prevFrac = wState.reloadTimer / Math.max(0.1, wState.reloadDuration);
      wState.reloadTimer += dt;
      const frac = wState.reloadTimer / Math.max(0.1, wState.reloadDuration);
      if (prevFrac < 0.56 && frac >= 0.56) sound.playReloadStage('magIn');
      if (prevFrac < 0.8 && frac >= 0.8 && wState.reloadEmpty) sound.playReloadStage('bolt');
      if (wState.reloadTimer >= wState.reloadDuration) {
        const needed = stats.magSize - wState.ammoInMag;
        const take = Math.min(needed, wState.reserveAmmo);
        wState.ammoInMag += take;
        wState.reserveAmmo -= take;
        wState.reloading = false;
        bus.emit('ammoChanged', undefined);
      }
    }

    // Weapon firing
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    const mode = def.fireModes[wState.fireModeIndex] ?? 'auto';
    const meleeSwingActive = this.meleeCooldown > this.meleeCooldownMax - 0.34;
    let wantShot = false;
    if (!wState.reloading && !meleeSwingActive && this.fireCooldown <= 0) {
      if (mode === 'auto' && fireHeld) wantShot = true;
      else if (mode === 'semi' && fireHeld && !this.triggerWasHeld) wantShot = true;
      else if (mode === 'burst') {
        if (fireHeld && !this.triggerWasHeld && this.burstRemaining === 0) this.burstRemaining = 3;
        if (this.burstRemaining > 0) wantShot = true;
      }
    }
    this.triggerWasHeld = fireHeld;

    if (wantShot) {
      if (wState.ammoInMag > 0) {
        wState.ammoInMag--;
        if (this.burstRemaining > 0) this.burstRemaining--;
        this.fireSprintBlockTimer = 0.34;
        this.isSprinting = false;
        this.fireCooldown = 60 / Math.max(30, stats.rpm);
        const ray = vm.getBarrelRay(camera);
        callbacks.onFireShot(def, stats, ray.origin, ray.dir);
        vm.triggerFireRecoil(stats, def);
        this.targetPitch = clamp(this.targetPitch + stats.recoilPitch * (this.isAds ? 0.72 : 1.05), -Math.PI * 0.46, Math.PI * 0.46);
        this.targetYaw += (Math.random() - 0.5) * stats.recoilYaw * (this.isAds ? 0.65 : 1.10);
        this.pitch = this.targetPitch;
        this.yaw = this.targetYaw;
        this.recoilRoll = clamp(this.recoilRoll + (Math.random() - 0.5) * stats.recoilKickBack * 1.4, -0.14, 0.14);
        sound.playGunshot(def.caliber, stats.suppressed, undefined, true, stats.soundMult);
        if (def.pumpAction) setTimeout(() => sound.playReloadStage('pump'), 210);
        if (def.boltAction) setTimeout(() => sound.playReloadStage('boltAction'), 240);
        bus.emit('ammoChanged', undefined);
      } else if (!this.triggerWasHeld || mode !== 'auto') {
        sound.playDryFire();
        this.fireCooldown = 0.28;
        this.burstRemaining = 0;
        // Auto-reload convenience when clicking empty
        if (wState.reserveAmmo > 0 && !wState.reloading) {
          wState.reloading = true;
          wState.reloadEmpty = true;
          wState.reloadDuration = stats.emptyReloadTime;
          wState.reloadTimer = 0;
          sound.playReloadStage('magOut');
        }
      }
    }

    // Update Viewmodel rig
    vm.update(dt, camera, physics, this.settings, {
      isAds: this.isAds,
      isSprinting: this.isSprinting,
      isMoving: this.isMoving,
      moveSpeed: horizSpeed,
      onGround: this.onGround,
      reloading: wState.reloading,
      reloadProgress: wState.reloading ? clamp(wState.reloadTimer / Math.max(0.1, wState.reloadDuration), 0, 1) : 0,
      leanAmount: this.currentLean,
      nvgActive: this.nvgActive,
    });
  }
}
