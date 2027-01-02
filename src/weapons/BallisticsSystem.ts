import * as THREE from 'three';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { SoundBank } from '../audio/SoundBank';
import { GoreLevel } from '../types/settings';
import { ExplosiveBarrel, SteelTarget } from '../world/MapBuilder';
import { HitZone, SurfaceMaterial } from '../types/game';
import { AssetManager } from '../assets/AssetManager';
import { unifyObjectMaterials } from '../graphics/MaterialUnify';

interface Tracer {
  line: THREE.Mesh;
  active: boolean;
  age: number;
  maxAge: number;
}

interface ShellCasing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  bounced: boolean;
  active: boolean;
  isShotgun: boolean;
}

interface ParticlePuff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  grow: number;
  gravity: number;
  baseOpacity: number;
  active: boolean;
}

interface GrenadeObj {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  fuse: number;
  type: 'frag' | 'flash';
  bounced: boolean;
}

interface PooledLight {
  light: THREE.PointLight;
  life: number;
  maxLife: number;
  baseIntensity: number;
}

interface BloodGib {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  maxAge: number;
  bounced: boolean;
  active: boolean;
  isBone: boolean;
}

interface ExpandingPool {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  targetScale: number;
}

const FLASH_LIGHT_POOL_SIZE = 4;
const TRACER_POOL_SIZE = 24;
const SHELL_POOL_PER_TYPE = 20;
const PARTICLE_POOL_SIZE = 148;
const BLOOD_GIB_POOL_SIZE = 64;
const BONE_GIB_POOL_SIZE = 28;

/**
 * Zero-allocation, zero-shader-recompile ballistics FX system.
 * Uses fixed persistent PointLight slots (NUM_POINT_LIGHTS NEVER changes mid-match!),
 * shared pre-allocated materials, and ring-buffer object pools so shooting,
 * impacts, tracers, shells, and explosions NEVER trigger WebGL stalls or GC spikes.
 */
export class BallisticsSystem {
  private scene: THREE.Scene;
  private textures: TextureLibrary;
  private sound: SoundBank;
  private decalLimit = 120;
  private goreLevel: GoreLevel = 'high';

  private decals: THREE.Mesh[] = [];
  private decalCursor = 0;
  private tracers: Tracer[] = [];
  private tracerCursor = 0;
  private brassShells: ShellCasing[] = [];
  private hullShells: ShellCasing[] = [];
  private brassCursor = 0;
  private hullCursor = 0;
  private particles: ParticlePuff[] = [];
  private particleCursor = 0;
  private bloodGibs: BloodGib[] = [];
  private bloodGibCursor = 0;
  private boneGibs: BloodGib[] = [];
  private boneGibCursor = 0;
  private expandingPools: ExpandingPool[] = [];
  private grenades: GrenadeObj[] = [];
  private lightPool: PooledLight[] = [];

  // Shared geometries (allocated ONCE)
  private decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  private bloodDecalGeo = new THREE.PlaneGeometry(0.68, 0.68);
  private bloodWallDecalGeo = new THREE.PlaneGeometry(0.76, 1.05);
  private tracerGeo = new THREE.CylinderGeometry(0.0028, 0.0018, 1, 5, 1, true);
  private brassGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6);
  private hullGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.036, 8);
  private grenadeGeo = new THREE.SphereGeometry(0.055, 8, 8);
  private gibGeo = new THREE.DodecahedronGeometry(0.032, 0);
  private boneGibGeo = new THREE.TetrahedronGeometry(0.028, 0);

  // Shared materials (allocated ONCE — zero shader clones during combat!)
  private brassMat = new THREE.MeshStandardMaterial({ color: 0xd4aa45, metalness: 0.92, roughness: 0.25 });
  private hullMat = new THREE.MeshStandardMaterial({ color: 0xb02820, metalness: 0.2, roughness: 0.55 });
  private fragMat = new THREE.MeshStandardMaterial({ color: 0x3b4a34, metalness: 0.45, roughness: 0.55 });
  private flashMat = new THREE.MeshStandardMaterial({ color: 0x4b5159, metalness: 0.45, roughness: 0.55 });
  private gibMat = new THREE.MeshStandardMaterial({ color: 0x470406, roughness: 0.12, metalness: 0.06, envMapIntensity: 1.2 });
  private boneGibMat = new THREE.MeshStandardMaterial({ color: 0xb8a38c, roughness: 0.62, metalness: 0.04, envMapIntensity: 0.55 });
  private tracerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb85c).multiplyScalar(2.4),
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  private bulletHoleMat: THREE.MeshBasicMaterial;
  private bloodDecalMat: THREE.MeshStandardMaterial;
  private bloodWallDecalMat: THREE.MeshStandardMaterial;
  private sparkMat: THREE.SpriteMaterial;
  private dustSmokeMat: THREE.SpriteMaterial;
  private bloodMistMat: THREE.SpriteMaterial;
  private darkBloodMistMat: THREE.SpriteMaterial;
  private fireMat: THREE.SpriteMaterial;
  private blackSmokeMat: THREE.SpriteMaterial;

  constructor(scene: THREE.Scene, textures: TextureLibrary, sound: SoundBank) {
    this.scene = scene;
    this.textures = textures;
    this.sound = sound;
    this.tracerGeo.rotateX(Math.PI / 2);

    this.bulletHoleMat = new THREE.MeshBasicMaterial({
      map: textures.bulletHoleDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    // Photoreal wet glossy PBR arterial blood decals (specular sheen catches flashlight & ceiling lamps!)
    this.bloodDecalMat = new THREE.MeshStandardMaterial({
      map: textures.bloodDecal,
      normalMap: textures.bloodPoolNormal,
      normalScale: new THREE.Vector2(0.95, 0.95),
      roughness: 0.12,
      metalness: 0.06,
      envMapIntensity: 1.35,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.bloodWallDecalMat = new THREE.MeshStandardMaterial({
      map: textures.bloodWallDripDecal,
      normalMap: textures.bloodPoolNormal,
      normalScale: new THREE.Vector2(0.90, 0.90),
      roughness: 0.14,
      metalness: 0.06,
      envMapIntensity: 1.25,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.sparkMat = new THREE.SpriteMaterial({
      map: textures.sparkSprite,
      color: new THREE.Color(0xffc966).multiplyScalar(2.8),
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dustSmokeMat = new THREE.SpriteMaterial({
      map: textures.smokeSprite,
      color: 0xb2b0aa,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.bloodMistMat = new THREE.SpriteMaterial({
      map: textures.bloodSpraySprite,
      color: 0xe8242a,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    this.darkBloodMistMat = new THREE.SpriteMaterial({
      map: textures.bloodSpraySprite,
      color: 0x9c1218,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.fireMat = new THREE.SpriteMaterial({
      map: textures.smokeSprite,
      color: new THREE.Color(0xff7e24).multiplyScalar(3.0),
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.blackSmokeMat = new THREE.SpriteMaterial({
      map: textures.smokeSprite,
      color: 0x22201f,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
  }

  /**
   * Re-initializes all fixed pools permanently inside the new match scene BEFORE
   * `renderer.compile()`, guaranteeing ZERO shader recompiles when firing or exploding.
   */
  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.decals = [];
    this.decalCursor = 0;
    this.tracers = [];
    this.tracerCursor = 0;
    this.brassShells = [];
    this.hullShells = [];
    this.brassCursor = 0;
    this.hullCursor = 0;
    this.particles = [];
    this.particleCursor = 0;
    this.bloodGibs = [];
    this.bloodGibCursor = 0;
    this.boneGibs = [];
    this.boneGibCursor = 0;
    this.expandingPools = [];
    this.grenades = [];
    this.lightPool = [];

    // 1. Fixed pool of 4 persistent PointLights (NUM_POINT_LIGHTS is immutable!)
    for (let i = 0; i < FLASH_LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffb858, 0, 14, 1.8);
      light.position.set(0, -100, 0);
      scene.add(light);
      this.lightPool.push({ light, life: 0, maxLife: 0.05, baseIntensity: 0 });
    }

    // 2. Fixed pool of tracers
    for (let i = 0; i < TRACER_POOL_SIZE; i++) {
      const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      scene.add(mesh);
      this.tracers.push({ line: mesh, active: false, age: 0, maxAge: 0.05 });
    }

    // 3. Fixed pools of brass casings & shotgun hulls
    for (let i = 0; i < SHELL_POOL_PER_TYPE; i++) {
      const bm = new THREE.Mesh(this.brassGeo, this.brassMat);
      bm.visible = false;
      bm.frustumCulled = false;
      scene.add(bm);
      this.brassShells.push({
        mesh: bm,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        bounced: false,
        active: false,
        isShotgun: false,
      });

      const hm = new THREE.Mesh(this.hullGeo, this.hullMat);
      hm.visible = false;
      hm.frustumCulled = false;
      scene.add(hm);
      this.hullShells.push({
        mesh: hm,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        bounced: false,
        active: false,
        isShotgun: true,
      });
    }

    // 4. Fixed pool of particle sprites
    for (let i = 0; i < PARTICLE_POOL_SIZE; i++) {
      const sp = new THREE.Sprite(this.dustSmokeMat);
      sp.visible = false;
      sp.frustumCulled = false;
      scene.add(sp);
      this.particles.push({
        sprite: sp,
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.4,
        grow: 0,
        gravity: 0,
        baseOpacity: 0.6,
        active: false,
      });
    }

    // 5. Fixed pools of glossy arterial gore chunks & bone shards (zero runtime shader compiles!)
    for (let i = 0; i < BLOOD_GIB_POOL_SIZE; i++) {
      const gm = new THREE.Mesh(this.gibGeo, this.gibMat);
      gm.visible = false;
      gm.frustumCulled = false;
      scene.add(gm);
      this.bloodGibs.push({
        mesh: gm,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 4.5,
        bounced: false,
        active: false,
        isBone: false,
      });
    }
    for (let i = 0; i < BONE_GIB_POOL_SIZE; i++) {
      const bm = new THREE.Mesh(this.boneGibGeo, this.boneGibMat);
      bm.visible = false;
      bm.frustumCulled = false;
      scene.add(bm);
      this.boneGibs.push({
        mesh: bm,
        vel: new THREE.Vector3(),
        angVel: new THREE.Vector3(),
        age: 0,
        maxAge: 5.5,
        bounced: false,
        active: false,
        isBone: true,
      });
    }
  }

  /**
   * Ensures every shared material shader variant is compiled up front during loading screen.
   */
  prewarm(): void {
    const tmpGeo = this.decalGeo;
    const warmMats = [
      this.bulletHoleMat,
      this.bloodDecalMat,
      this.bloodWallDecalMat,
      this.tracerMat,
      this.brassMat,
      this.hullMat,
      this.fragMat,
      this.flashMat,
      this.gibMat,
      this.boneGibMat,
    ];
    for (let i = 0; i < warmMats.length; i++) {
      const m = new THREE.Mesh(tmpGeo, warmMats[i]);
      m.position.set(0, -500, 0);
      m.frustumCulled = false;
      this.scene.add(m);
    }
  }

  setDecalLimit(limit: number): void {
    this.decalLimit = Math.max(20, limit);
    while (this.decals.length > this.decalLimit) {
      const old = this.decals.pop()!;
      this.scene.remove(old);
    }
    if (this.decalCursor >= this.decalLimit) this.decalCursor = 0;
  }

  setGoreLevel(level: GoreLevel): void {
    this.goreLevel = level;
  }

  spawnFlashLight(pos: THREE.Vector3, color = 0xffb858, intensity = 16, distance = 14, duration = 0.05): void {
    if (this.lightPool.length === 0) return;
    // Reuse idle slot or slot with lowest remaining life (ZERO scene.add/remove!)
    let best = this.lightPool[0];
    for (let i = 1; i < this.lightPool.length; i++) {
      const cand = this.lightPool[i];
      if (cand.life <= 0) {
        best = cand;
        break;
      }
      if (cand.life < best.life) best = cand;
    }
    best.light.position.copy(pos);
    best.light.color.setHex(color);
    best.light.intensity = intensity;
    best.light.distance = distance;
    best.baseIntensity = intensity;
    best.life = duration;
    best.maxLife = Math.max(0.01, duration);
  }

  private tmpDir = new THREE.Vector3();
  private tmpMid = new THREE.Vector3();

  spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    if (this.tracers.length === 0) return;
    this.tmpDir.subVectors(end, start);
    const totalLen = this.tmpDir.length();
    if (totalLen < 0.8) return;

    const slot = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;

    const len = Math.min(totalLen * 0.4, 2.2);
    this.tmpDir.multiplyScalar(1 / totalLen);
    this.tmpMid.copy(start).addScaledVector(this.tmpDir, Math.min(totalLen * 0.45, len * 0.5 + 1.2));

    slot.line.position.copy(this.tmpMid);
    slot.line.lookAt(end);
    slot.line.scale.set(1, 1, Math.max(0.35, len));
    slot.line.visible = true;
    slot.active = true;
    slot.age = 0;
    slot.maxAge = 0.048;
  }

  spawnShell(origin: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, isShotgun: boolean): void {
    const pool = isShotgun ? this.hullShells : this.brassShells;
    if (pool.length === 0) return;
    const slot = isShotgun
      ? pool[this.hullCursor++ % pool.length]
      : pool[this.brassCursor++ % pool.length];

    slot.mesh.position.copy(origin);
    slot.mesh.rotation.set(0, 0, 0);
    slot.mesh.visible = true;
    slot.vel
      .copy(right)
      .multiplyScalar(1.8 + Math.random() * 1.1)
      .addScaledVector(up, 1.1 + Math.random() * 0.65);
    slot.angVel.set(Math.random() * 24, Math.random() * 24, Math.random() * 24);
    slot.age = 0;
    slot.bounced = false;
    slot.active = true;
  }

  private getOrCreateDecal(kind: 'bullet' | 'blood' | 'bloodWall'): THREE.Mesh {
    const geo =
      kind === 'bloodWall' ? this.bloodWallDecalGeo :
      kind === 'blood' ? this.bloodDecalGeo : this.decalGeo;
    const mat =
      kind === 'bloodWall' ? this.bloodWallDecalMat :
      kind === 'blood' ? this.bloodDecalMat : this.bulletHoleMat;
    if (this.decals.length < this.decalLimit) {
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = kind !== 'bullet';
      this.scene.add(m);
      this.decals.push(m);
      this.decalCursor = this.decals.length % this.decalLimit;
      return m;
    }
    const recycled = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decals.length;
    recycled.geometry = geo;
    recycled.material = mat;
    recycled.receiveShadow = kind !== 'bullet';
    recycled.scale.set(1, 1, 1);
    recycled.up.set(0, 1, 0);
    recycled.visible = true;
    return recycled;
  }

  private spawnPooledParticle(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    mat: THREE.SpriteMaterial,
    scale: number,
    maxAge: number,
    grow: number,
    gravity = 0
  ): void {
    if (this.particles.length === 0) return;
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.sprite.material = mat;
    p.sprite.position.copy(pos);
    p.sprite.scale.set(scale, scale, 1);
    p.sprite.visible = true;
    p.vel.copy(vel);
    p.age = 0;
    p.maxAge = maxAge;
    p.grow = grow;
    p.gravity = gravity;
    p.baseOpacity = mat.opacity;
    p.active = true;
  }

  private tmpPos = new THREE.Vector3();
  private tmpVel = new THREE.Vector3();

  spawnImpactFX(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    material: SurfaceMaterial,
    isPlayerShot = true,
    allowDecal = true
  ): void {
    if (material === 'flesh') {
      this.spawnBloodMist(point, normal, 6);
      if (isPlayerShot) {
        this.sound.playImpact('flesh', point);
      }
      return;
    }

    // NEVER spawn static world bullet-hole decals on moving entities (prevents floating decals in mid-air!)
    if (allowDecal) {
      const d = this.getOrCreateDecal('bullet');
      d.position.copy(point).addScaledVector(normal, 0.012);
      d.lookAt(this.tmpPos.copy(point).add(normal));
      d.rotation.z = Math.random() * Math.PI * 2;
      d.scale.set(1, 1, 1);
    }

    const isSpark = material === 'metal';
    const count = isSpark ? 4 : 3;
    const mat = isSpark ? this.sparkMat : this.dustSmokeMat;
    for (let i = 0; i < count; i++) {
      this.tmpPos.copy(point).addScaledVector(normal, 0.04);
      this.tmpVel
        .copy(normal)
        .multiplyScalar(isSpark ? 3.5 + Math.random() * 3 : 0.9 + Math.random() * 1.4);
      this.tmpVel.x += (Math.random() - 0.5) * 2.2;
      this.tmpVel.y += Math.random() * 1.5;
      this.tmpVel.z += (Math.random() - 0.5) * 2.2;
      this.spawnPooledParticle(
        this.tmpPos,
        this.tmpVel,
        mat,
        isSpark ? 0.12 : 0.22,
        isSpark ? 0.18 : 0.42,
        isSpark ? -0.3 : 1.05
      );
    }

    if (isPlayerShot) {
      this.sound.playImpact(material, point);
    }
  }

  spawnBloodMist(point: THREE.Vector3, normal: THREE.Vector3, count = 6): void {
    if (this.goreLevel === 'off') return;
    const actualCount = this.goreLevel === 'low' ? Math.max(2, Math.floor(count * 0.45)) : count;
    for (let i = 0; i < actualCount; i++) {
      this.tmpVel.copy(normal).multiplyScalar(1.4 + Math.random() * 2.6);
      this.tmpVel.x += (Math.random() - 0.5) * 2.2;
      this.tmpVel.y += 0.35 + Math.random() * 1.4;
      this.tmpVel.z += (Math.random() - 0.5) * 2.2;
      const mat = i % 2 === 0 ? this.bloodMistMat : this.darkBloodMistMat;
      this.spawnPooledParticle(point, this.tmpVel, mat, 0.22 + Math.random() * 0.16, 0.36 + Math.random() * 0.16, 0.72, 5.8);
    }
  }

  /**
   * Photorealistic arterial blood spray, ballistic wet tissue chunks, pale bone/skull fragments
   * on headshots/heavy hits, and gravity-aligned wet PBR wall-drip + floor splatter decals.
   */
  spawnBloodBurst(
    point: THREE.Vector3,
    shotDir: THREE.Vector3,
    headshot: boolean,
    lethal: boolean,
    physics?: PhysicsWorld,
    heavyImpact = false
  ): void {
    if (this.goreLevel === 'off') return;
    const scaleMult = this.goreLevel === 'low' ? 0.4 : 1.0;
    const boost = heavyImpact ? 1.45 : 1.0;

    // 1. Directional arterial micro-droplet spray plumes (arcing under gravity!)
    const exitMist = Math.max(2, Math.round((headshot ? 12 : lethal ? 10 : 5) * scaleMult * boost));
    for (let i = 0; i < exitMist; i++) {
      const forward = i < exitMist * 0.70 ? 1 : -0.55;
      this.tmpVel.copy(shotDir).multiplyScalar(forward * (2.1 + Math.random() * 3.8));
      this.tmpVel.x += (Math.random() - 0.5) * 2.4;
      this.tmpVel.y += 0.55 + Math.random() * 1.85;
      this.tmpVel.z += (Math.random() - 0.5) * 2.4;
      const mat = i % 3 === 0 ? this.darkBloodMistMat : this.bloodMistMat;
      this.spawnPooledParticle(
        point,
        this.tmpVel,
        mat,
        (headshot ? 0.34 : 0.24) + Math.random() * 0.18,
        0.38 + Math.random() * 0.22,
        0.85,
        6.2
      );
    }

    // 2. Wet crimson gore chunks & droplets with gravity, floor bounce, and secondary spatter
    if (this.bloodGibs.length > 0) {
      const gibCount = Math.max(2, Math.round((headshot ? 14 : lethal ? 11 : 4) * scaleMult * boost));
      for (let i = 0; i < gibCount; i++) {
        const g = this.bloodGibs[this.bloodGibCursor];
        this.bloodGibCursor = (this.bloodGibCursor + 1) % this.bloodGibs.length;
        g.mesh.position.copy(point);
        g.mesh.position.x += (Math.random() - 0.5) * 0.14;
        g.mesh.position.y += (Math.random() - 0.5) * 0.14;
        g.mesh.position.z += (Math.random() - 0.5) * 0.14;
        const chunkScale = (headshot || lethal || heavyImpact) && i < 5 ? 0.78 + Math.random() * 1.05 : 0.38 + Math.random() * 0.48;
        g.mesh.scale.set(chunkScale * (0.65 + Math.random() * 0.7), chunkScale * 0.75, chunkScale * (0.7 + Math.random() * 0.6));
        g.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        g.mesh.visible = true;

        const dirSign = i % 4 === 0 ? -0.55 : 1.0;
        g.vel
          .copy(shotDir)
          .multiplyScalar(dirSign * (2.8 + Math.random() * (headshot || heavyImpact ? 5.8 : 4.2)));
        g.vel.x += (Math.random() - 0.5) * 3.5;
        g.vel.y += 1.3 + Math.random() * (headshot ? 3.2 : 2.1);
        g.vel.z += (Math.random() - 0.5) * 3.5;
        g.angVel.set((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18);
        g.age = 0;
        g.maxAge = 4.6 + Math.random() * 2.2;
        g.bounced = false;
        g.active = true;
      }
    }

    // 3. Stained bone / skull fragments on headshots, shotgun blasts, heavy rounds & explosions!
    if ((headshot || heavyImpact) && this.boneGibs.length > 0) {
      const boneCount = Math.max(2, Math.round((headshot ? 7 : 4) * scaleMult));
      for (let i = 0; i < boneCount; i++) {
        const b = this.boneGibs[this.boneGibCursor];
        this.boneGibCursor = (this.boneGibCursor + 1) % this.boneGibs.length;
        b.mesh.position.copy(point);
        b.mesh.position.x += (Math.random() - 0.5) * 0.12;
        b.mesh.position.y += (Math.random() - 0.5) * 0.12;
        b.mesh.position.z += (Math.random() - 0.5) * 0.12;
        const sc = 0.55 + Math.random() * 0.85;
        b.mesh.scale.set(sc * 1.25, sc * 0.45, sc * 0.85);
        b.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
        b.mesh.visible = true;

        b.vel.copy(shotDir).multiplyScalar(3.0 + Math.random() * 4.8);
        b.vel.x += (Math.random() - 0.5) * 3.8;
        b.vel.y += 1.6 + Math.random() * 2.8;
        b.vel.z += (Math.random() - 0.5) * 3.8;
        b.angVel.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24, (Math.random() - 0.5) * 24);
        b.age = 0;
        b.maxAge = 5.4 + Math.random() * 2.4;
        b.bounced = false;
        b.active = true;
      }
    }

    // 4. Project wet PBR exit-wound blood splatter onto STATIC walls (gravity-dripping!) or floor behind victim
    if (physics) {
      const backHit = physics.raycastWorld(point, shotDir, headshot || heavyImpact ? 5.2 : 3.8);
      if (backHit) {
        const isWall = Math.abs(backHit.normal.y) < 0.45;
        const d = this.getOrCreateDecal(isWall ? 'bloodWall' : 'blood');
        d.position.copy(backHit.point).addScaledVector(backHit.normal, 0.016);
        if (isWall) {
          // Shift slightly down so impact spatter centers at hit height while drips stream downward!
          d.position.y -= 0.14;
          d.up.set(0, 1, 0);
          d.lookAt(this.tmpPos.copy(d.position).add(backHit.normal));
        } else {
          d.lookAt(this.tmpPos.copy(backHit.point).add(backHit.normal));
          d.rotation.z = Math.random() * Math.PI * 2;
        }
        const splatScale = (headshot ? 1.25 : lethal || heavyImpact ? 1.05 : 0.68) * (0.82 + Math.random() * 0.42);
        d.scale.set(splatScale, splatScale, 1);
      }
      // Floor splatter directly beneath lethal/headshot/heavy impacts
      if (headshot || lethal || heavyImpact) {
        const downHit = physics.raycastWorld(point, new THREE.Vector3(0, -1, 0), 3.2);
        if (downHit) {
          const d = this.getOrCreateDecal('blood');
          d.position.set(
            downHit.point.x + (Math.random() - 0.5) * 0.5,
            downHit.point.y + 0.018,
            downHit.point.z + (Math.random() - 0.5) * 0.5
          );
          d.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
          const s = (headshot ? 1.15 : 0.90) * (0.85 + Math.random() * 0.45);
          d.scale.set(s, s, 1);
        }
      }
    }
  }

  spawnBloodPool(pos: THREE.Vector3): void {
    if (this.goreLevel === 'off') return;
    const lobes = this.goreLevel === 'low' ? 1 : 2;
    for (let i = 0; i < lobes; i++) {
      const targetScale =
        this.goreLevel === 'low'
          ? 0.95
          : (i === 0 ? 1.75 : 1.18) + Math.random() * 0.45;
      const m = this.getOrCreateDecal('blood');
      m.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
      const offX = i === 0 ? 0 : (Math.random() - 0.5) * 0.44;
      const offZ = i === 0 ? 0 : (Math.random() - 0.5) * 0.44;
      m.position.set(pos.x + offX, pos.y + 0.020 + i * 0.002, pos.z + offZ);
      m.scale.set(0.26, 0.26, 1);
      this.expandingPools.push({ mesh: m, age: 0, maxAge: 2.15 + i * 0.55, targetScale });
    }
  }

  spawnExplosionFX(pos: THREE.Vector3, playerPos: THREE.Vector3): void {
    this.sound.playExplosion(pos, pos.distanceTo(playerPos));
    this.tmpPos.copy(pos);
    this.tmpPos.y += 0.8;
    this.spawnFlashLight(this.tmpPos, 0xff8c2c, 45, 28, 0.28);

    for (let i = 0; i < 16; i++) {
      const isFire = i < 8;
      this.tmpPos.set(
        pos.x + (Math.random() - 0.5) * 0.9,
        pos.y + Math.random() * 0.6,
        pos.z + (Math.random() - 0.5) * 0.9
      );
      this.tmpVel.set(
        (Math.random() - 0.5) * 5.2,
        2.2 + Math.random() * 4.2,
        (Math.random() - 0.5) * 5.2
      );
      this.spawnPooledParticle(
        this.tmpPos,
        this.tmpVel,
        isFire ? this.fireMat : this.blackSmokeMat,
        isFire ? 1.1 : 1.6,
        isFire ? 0.45 : 1.35,
        isFire ? 2.6 : 1.8
      );
    }
  }

  throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3, type: 'frag' | 'flash'): void {
    const wrapper = new THREE.Group();
    const glb = AssetManager.get().cloneProp(type === 'frag' ? 'frag_grenade' : 'flashbang');
    if (glb) {
      glb.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(glb);
      const sz = new THREE.Vector3();
      box.getSize(sz);
      const targetH = type === 'frag' ? 0.13 : 0.15;
      if (sz.y > 0.001) glb.scale.multiplyScalar(targetH / sz.y);
      glb.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(glb);
      const center = new THREE.Vector3();
      b2.getCenter(center);
      glb.position.sub(center);
      unifyObjectMaterials(glb, 'prop');
      wrapper.add(glb);
    } else {
      const fallback = new THREE.Mesh(this.grenadeGeo, type === 'frag' ? this.fragMat : this.flashMat);
      wrapper.add(fallback);
    }
    wrapper.position.copy(origin).addScaledVector(dir, 0.5);
    this.scene.add(wrapper);
    this.grenades.push({
      mesh: wrapper,
      vel: dir.clone().multiplyScalar(14.5).add(new THREE.Vector3(0, 3.6, 0)),
      angVel: new THREE.Vector3(8.5 + Math.random() * 5, (Math.random() - 0.5) * 6, 4.5 + Math.random() * 4),
      fuse: type === 'frag' ? 2.4 : 1.5,
      type,
      bounced: false,
    });
  }

  private updateShellPool(pool: ShellCasing[], dt: number): void {
    for (let i = 0; i < pool.length; i++) {
      const s = pool[i];
      if (!s.active) continue;
      s.age += dt;
      if (s.age > 5.0) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      s.vel.y -= 14.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.x += s.angVel.x * dt;
      s.mesh.rotation.y += s.angVel.y * dt;
      if (s.mesh.position.y < 0.03) {
        s.mesh.position.y = 0.03;
        s.vel.y *= -0.35;
        s.vel.x *= 0.55;
        s.vel.z *= 0.55;
        s.angVel.multiplyScalar(0.5);
        if (!s.bounced) {
          s.bounced = true;
          this.sound.playShellBounce(false);
        }
      }
    }
  }

  update(
    dt: number,
    physics: PhysicsWorld,
    barrels: ExplosiveBarrel[],
    steelTargets: SteelTarget[],
    onExplosion: (pos: THREE.Vector3, type: 'frag' | 'flash' | 'barrel') => void
  ): void {
    // Update pooled tracers
    for (let i = 0; i < this.tracers.length; i++) {
      const t = this.tracers[i];
      if (!t.active) continue;
      t.age += dt;
      if (t.age >= t.maxAge) {
        t.active = false;
        t.line.visible = false;
      }
    }

    // Update pooled shells
    this.updateShellPool(this.brassShells, dt);
    this.updateShellPool(this.hullShells, dt);

    // Update pooled glossy blood droplets, tissue chunks & bone fragments
    const stepGibPool = (pool: BloodGib[]) => {
      for (let i = 0; i < pool.length; i++) {
        const g = pool[i];
        if (!g.active) continue;
        g.age += dt;
        if (g.age >= g.maxAge) {
          g.active = false;
          g.mesh.visible = false;
          continue;
        }
        g.vel.y -= 15.0 * dt;
        g.mesh.position.addScaledVector(g.vel, dt);
        g.mesh.rotation.x += g.angVel.x * dt;
        g.mesh.rotation.y += g.angVel.y * dt;
        const floorY = physics.getSupportHeight(g.mesh.position.x, g.mesh.position.y + 0.25, g.mesh.position.z) ?? 0;
        if (g.mesh.position.y <= floorY + 0.022) {
          g.mesh.position.y = floorY + 0.022;
          if (!g.bounced) {
            g.bounced = true;
            // Leave secondary wet floor arterial spatter drop when heavy tissue hits ground!
            if (!g.isBone && this.goreLevel === 'high' && Math.random() < 0.35) {
              const drop = this.getOrCreateDecal('blood');
              drop.position.set(g.mesh.position.x, floorY + 0.017, g.mesh.position.z);
              drop.rotation.set(-Math.PI / 2, 0, Math.random() * Math.PI * 2);
              const ds = 0.26 + Math.random() * 0.24;
              drop.scale.set(ds, ds, 1);
            }
            g.vel.y = Math.abs(g.vel.y) * (g.isBone ? 0.34 : 0.20);
            g.vel.x *= 0.35;
            g.vel.z *= 0.35;
            g.angVel.multiplyScalar(0.28);
          } else {
            g.vel.set(0, 0, 0);
            g.angVel.set(0, 0, 0);
            if (!g.isBone) g.mesh.scale.y = Math.max(0.18, g.mesh.scale.y * 0.85);
          }
        }
      }
    };
    stepGibPool(this.bloodGibs);
    stepGibPool(this.boneGibs);

    // Smoothly expand wet crimson death blood pools on the floor
    for (let i = this.expandingPools.length - 1; i >= 0; i--) {
      const ep = this.expandingPools[i];
      ep.age += dt;
      const t = Math.min(1, ep.age / ep.maxAge);
      const ease = 1 - (1 - t) * (1 - t);
      const s = 0.26 + (ep.targetScale - 0.26) * ease;
      ep.mesh.scale.set(s, s, 1);
      if (t >= 1) this.expandingPools.splice(i, 1);
    }

    // Update pooled particles
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.maxAge) {
        p.active = false;
        p.sprite.visible = false;
      } else {
        if (p.gravity !== 0) p.vel.y -= p.gravity * dt;
        p.sprite.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.95);
        const s = Math.max(0.02, p.sprite.scale.x + p.grow * dt);
        p.sprite.scale.set(s, s, 1);
      }
    }

    // Update persistent pooled flash lights (NEVER removes from scene!)
    for (let i = 0; i < this.lightPool.length; i++) {
      const tl = this.lightPool[i];
      if (tl.life <= 0) continue;
      tl.life -= dt;
      if (tl.life <= 0) {
        tl.life = 0;
        tl.light.intensity = 0;
      } else {
        tl.light.intensity = tl.baseIntensity * (tl.life / tl.maxLife);
      }
    }

    // Update ignited explosive barrels
    for (const b of barrels) {
      if (b.exploded) continue;
      if (b.ignitedTimer > 0) {
        b.ignitedTimer -= dt;
        if (b.ignitedTimer <= 0) {
          b.exploded = true;
          b.mesh.visible = false;
          onExplosion(b.pos.clone(), 'barrel');
        }
      }
    }

    // Update steel targets (Firing Range)
    for (const st of steelTargets) {
      if (st.moveAmp && st.moveSpeed && st.movingBaseX !== undefined) {
        st.movePhase = (st.movePhase ?? 0) + dt * st.moveSpeed;
        st.pivot.position.x = st.movingBaseX + Math.sin(st.movePhase) * st.moveAmp;
      }
      if (st.hitTimer > 0) {
        st.hitTimer = Math.max(0, st.hitTimer - dt);
        const targetAngle = st.hitTimer > 0.35 ? -Math.PI * 0.46 : 0;
        st.pivot.rotation.x += (targetAngle - st.pivot.rotation.x) * Math.min(1, dt * 16);
      } else {
        st.pivot.rotation.x += (0 - st.pivot.rotation.x) * Math.min(1, dt * 10);
      }
    }

    // Update thrown grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vel.y -= 18 * dt;
      g.mesh.rotation.x += g.angVel.x * dt;
      g.mesh.rotation.y += g.angVel.y * dt;
      g.mesh.rotation.z += g.angVel.z * dt;
      const step = g.vel.clone().multiplyScalar(dt);
      const dist = step.length();
      if (dist > 0.001) {
        const hit = physics.raycastWorld(g.mesh.position, step.clone().normalize(), dist + 0.08);
        if (hit) {
          g.vel.reflect(hit.normal).multiplyScalar(0.45);
          g.angVel.multiplyScalar(0.55);
          g.mesh.position.copy(hit.point).addScaledVector(hit.normal, 0.07);
          if (!g.bounced) {
            g.bounced = true;
            this.sound.playImpact('metal', hit.point);
          }
        } else {
          g.mesh.position.add(step);
        }
      }
      if (g.fuse <= 0) {
        const pos = g.mesh.position.clone();
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
        onExplosion(pos, g.type);
      }
    }
  }
}

export type DamageHitCallback = (
  entityId: string,
  hitZone: HitZone,
  distance: number,
  point: THREE.Vector3,
  normal: THREE.Vector3
) => boolean;
