import * as THREE from 'three';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { SoundBank } from '../audio/SoundBank';
import { GoreLevel } from '../types/settings';
import { ExplosiveBarrel, SteelTarget } from '../world/MapBuilder';

interface Tracer {
  line: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface ShellCasing {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  age: number;
  bounced: boolean;
  isShotgun: boolean;
}

interface ParticlePuff {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  grow: number;
}

interface GrenadeObj {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  fuse: number;
  type: 'frag' | 'flash';
  bounced: boolean;
}

import { HitZone, SurfaceMaterial } from '../types/game';

export class BallisticsSystem {
  private scene: THREE.Scene;
  private textures: TextureLibrary;
  private sound: SoundBank;
  private decalLimit = 120;
  private goreLevel: GoreLevel = 'high';

  private decals: THREE.Mesh[] = [];
  private tracers: Tracer[] = [];
  private shells: ShellCasing[] = [];
  private particles: ParticlePuff[] = [];
  private grenades: GrenadeObj[] = [];
  private transientLights: Array<{ light: THREE.PointLight; life: number }> = [];

  private decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  private bloodDecalGeo = new THREE.PlaneGeometry(0.45, 0.45);
  private tracerGeo = new THREE.CylinderGeometry(0.0028, 0.0018, 1, 5, 1, true);
  private brassGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6);
  private hullGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.036, 8);
  private brassMat = new THREE.MeshStandardMaterial({ color: 0xd4aa45, metalness: 0.92, roughness: 0.25 });
  private hullMat = new THREE.MeshStandardMaterial({ color: 0xb02820, metalness: 0.2, roughness: 0.55 });
  private tracerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb85c).multiplyScalar(2.4),
    transparent: true,
    opacity: 0.52,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  constructor(scene: THREE.Scene, textures: TextureLibrary, sound: SoundBank) {
    this.scene = scene;
    this.textures = textures;
    this.sound = sound;
    this.tracerGeo.rotateX(Math.PI / 2);
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.decals = [];
    this.tracers = [];
    this.shells = [];
    this.particles = [];
    this.grenades = [];
    this.transientLights = [];
  }

  setDecalLimit(limit: number): void {
    this.decalLimit = Math.max(20, limit);
    while (this.decals.length > this.decalLimit) {
      const old = this.decals.shift()!;
      this.scene.remove(old);
    }
  }

  setGoreLevel(level: GoreLevel): void {
    this.goreLevel = level;
  }

  spawnFlashLight(pos: THREE.Vector3, color = 0xffb858, intensity = 16, distance = 14, duration = 0.05): void {
    const light = new THREE.PointLight(color, intensity, distance, 1.8);
    light.position.copy(pos);
    this.scene.add(light);
    this.transientLights.push({ light, life: duration });
  }

  spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const dir = new THREE.Vector3().subVectors(end, start);
    const totalLen = dir.length();
    if (totalLen < 0.8) return;
    const mesh = new THREE.Mesh(this.tracerGeo, this.tracerMat.clone());
    const len = Math.min(totalLen * 0.4, 2.2);
    dir.normalize();
    const mid = start.clone().addScaledVector(dir, Math.min(totalLen * 0.45, len * 0.5 + 1.2));
    mesh.position.copy(mid);
    mesh.lookAt(end);
    mesh.scale.set(1, 1, Math.max(0.35, len));
    this.scene.add(mesh);
    this.tracers.push({ line: mesh, start: start.clone(), end: end.clone(), age: 0, maxAge: 0.045 });
  }

  spawnShell(origin: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, isShotgun: boolean): void {
    const mesh = new THREE.Mesh(isShotgun ? this.hullGeo : this.brassGeo, isShotgun ? this.hullMat : this.brassMat);
    mesh.position.copy(origin);
    const vel = right
      .clone()
      .multiplyScalar(1.8 + Math.random() * 1.1)
      .addScaledVector(up, 1.1 + Math.random() * 0.65);
    this.scene.add(mesh);
    this.shells.push({
      mesh,
      vel,
      angVel: new THREE.Vector3(Math.random() * 24, Math.random() * 24, Math.random() * 24),
      age: 0,
      bounced: false,
      isShotgun,
    });
    if (this.shells.length > 48) {
      const old = this.shells.shift()!;
      this.scene.remove(old.mesh);
    }
  }

  spawnImpactFX(point: THREE.Vector3, normal: THREE.Vector3, material: SurfaceMaterial, isPlayerShot = true): void {
    if (material === 'flesh') {
      this.spawnBloodMist(point, normal, 5);
      return;
    }

    // Bullet hole decal on walls/floors/crates
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.bulletHoleDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const d = new THREE.Mesh(this.decalGeo, mat);
    d.position.copy(point).addScaledVector(normal, 0.012);
    d.lookAt(point.clone().add(normal));
    d.rotation.z = Math.random() * Math.PI * 2;
    this.scene.add(d);
    this.decals.push(d);
    if (this.decals.length > this.decalLimit) {
      const old = this.decals.shift()!;
      this.scene.remove(old);
    }

    // Dust / Spark puffs
    const count = material === 'metal' ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const isSpark = material === 'metal';
      const sm = new THREE.SpriteMaterial({
        map: isSpark ? this.textures.sparkSprite : this.textures.smokeSprite,
        color: isSpark ? new THREE.Color(0xffc966).multiplyScalar(2.8) : 0xb2b0aa,
        transparent: true,
        opacity: isSpark ? 0.95 : 0.55,
        depthWrite: false,
        blending: isSpark ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const sp = new THREE.Sprite(sm);
      sp.position.copy(point).addScaledVector(normal, 0.04);
      const s = isSpark ? 0.12 : 0.22;
      sp.scale.set(s, s, 1);
      const vel = normal
        .clone()
        .multiplyScalar(isSpark ? 3.5 + Math.random() * 3 : 0.9 + Math.random() * 1.4)
        .add(new THREE.Vector3((Math.random() - 0.5) * 2.2, Math.random() * 1.5, (Math.random() - 0.5) * 2.2));
      this.scene.add(sp);
      this.particles.push({ sprite: sp, vel, age: 0, maxAge: isSpark ? 0.18 : 0.45, grow: isSpark ? -0.3 : 1.1 });
    }

    if (isPlayerShot) {
      this.sound.playImpact(material, point);
    }
  }

  spawnBloodMist(point: THREE.Vector3, normal: THREE.Vector3, count = 6): void {
    if (this.goreLevel === 'off') return;
    const actualCount = this.goreLevel === 'low' ? Math.max(2, Math.floor(count * 0.5)) : count;
    for (let i = 0; i < actualCount; i++) {
      const sm = new THREE.SpriteMaterial({
        map: this.textures.smokeSprite,
        color: i % 2 === 0 ? 0x6b0b0d : 0x3b0406,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(sm);
      sp.position.copy(point);
      sp.scale.set(0.28, 0.28, 1);
      const vel = normal
        .clone()
        .multiplyScalar(1.2 + Math.random() * 2.0)
        .add(new THREE.Vector3((Math.random() - 0.5) * 1.8, Math.random() * 1.1, (Math.random() - 0.5) * 1.8));
      this.scene.add(sp);
      this.particles.push({ sprite: sp, vel, age: 0, maxAge: 0.36, grow: 0.95 });
    }
  }

  spawnBloodPool(pos: THREE.Vector3): void {
    if (this.goreLevel === 'off') return;
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.bloodDecal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const m = new THREE.Mesh(this.bloodDecalGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.rotation.z = Math.random() * Math.PI * 2;
    m.position.set(pos.x, pos.y + 0.025, pos.z);
    this.scene.add(m);
    this.decals.push(m);
    if (this.decals.length > this.decalLimit) {
      const old = this.decals.shift()!;
      this.scene.remove(old);
    }
  }

  spawnExplosionFX(pos: THREE.Vector3, playerPos: THREE.Vector3): void {
    this.sound.playExplosion(pos, pos.distanceTo(playerPos));
    this.spawnFlashLight(pos.clone().add(new THREE.Vector3(0, 0.8, 0)), 0xff8c2c, 45, 28, 0.28);

    // Fireball + thick black smoke plumes
    for (let i = 0; i < 18; i++) {
      const isFire = i < 9;
      const sm = new THREE.SpriteMaterial({
        map: this.textures.smokeSprite,
        color: isFire ? new THREE.Color(0xff7e24).multiplyScalar(3.0) : 0x22201f,
        transparent: true,
        opacity: isFire ? 0.92 : 0.78,
        depthWrite: false,
        blending: isFire ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      const sp = new THREE.Sprite(sm);
      sp.position.copy(pos).add(new THREE.Vector3((Math.random() - 0.5) * 0.9, Math.random() * 0.6, (Math.random() - 0.5) * 0.9));
      const s = isFire ? 1.1 : 1.6;
      sp.scale.set(s, s, 1);
      const vel = new THREE.Vector3((Math.random() - 0.5) * 5.2, 2.2 + Math.random() * 4.2, (Math.random() - 0.5) * 5.2);
      this.scene.add(sp);
      this.particles.push({ sprite: sp, vel, age: 0, maxAge: isFire ? 0.45 : 1.35, grow: isFire ? 2.6 : 1.8 });
    }
  }

  throwGrenade(origin: THREE.Vector3, dir: THREE.Vector3, type: 'frag' | 'flash'): void {
    const geo = new THREE.SphereGeometry(0.055, 8, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: type === 'frag' ? 0x3b4a34 : 0x4b5159,
      metalness: 0.45,
      roughness: 0.55,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin).addScaledVector(dir, 0.5);
    this.scene.add(mesh);
    this.grenades.push({
      mesh,
      vel: dir.clone().multiplyScalar(14.5).add(new THREE.Vector3(0, 3.6, 0)),
      fuse: type === 'frag' ? 2.4 : 1.5,
      type,
      bounced: false,
    });
  }

  update(
    dt: number,
    physics: PhysicsWorld,
    barrels: ExplosiveBarrel[],
    steelTargets: SteelTarget[],
    onExplosion: (pos: THREE.Vector3, type: 'frag' | 'flash' | 'barrel') => void
  ): void {
    // Update tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.age += dt;
      if (t.age >= t.maxAge) {
        this.scene.remove(t.line);
        this.tracers.splice(i, 1);
      } else {
        (t.line.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t.age / t.maxAge);
      }
    }

    // Update brass shells
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.age += dt;
      if (s.age > 5.0) {
        this.scene.remove(s.mesh);
        this.shells.splice(i, 1);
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

    // Update particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.maxAge) {
        this.scene.remove(p.sprite);
        this.particles.splice(i, 1);
      } else {
        const life = p.age / p.maxAge;
        p.sprite.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(0.95);
        const s = p.sprite.scale.x + p.grow * dt;
        p.sprite.scale.set(Math.max(0.02, s), Math.max(0.02, s), 1);
        (p.sprite.material as THREE.SpriteMaterial).opacity *= 1 - life * 0.12;
      }
    }

    // Update transient flash lights
    for (let i = this.transientLights.length - 1; i >= 0; i--) {
      const tl = this.transientLights[i];
      tl.life -= dt;
      if (tl.life <= 0) {
        this.scene.remove(tl.light);
        this.transientLights.splice(i, 1);
      } else {
        tl.light.intensity *= 0.78;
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
      const step = g.vel.clone().multiplyScalar(dt);
      const dist = step.length();
      if (dist > 0.001) {
        const hit = physics.raycastWorld(g.mesh.position, step.clone().normalize(), dist + 0.08);
        if (hit) {
          g.vel.reflect(hit.normal).multiplyScalar(0.45);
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
