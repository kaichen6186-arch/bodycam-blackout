import * as THREE from 'three';
import { HitZone, ZombieArchetype } from '../types/game';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { ArticulatedCharacter, animateCharacter, buildZombieModel } from './CharacterModelBuilder';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { NavGraph } from '../world/NavGraph';
import { SoundBank } from '../audio/SoundBank';
import { BallisticsSystem } from '../weapons/BallisticsSystem';
import { damp } from '../core/MathUtils';

export interface ZombieEntity {
  id: string;
  archetype: ZombieArchetype;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  alive: boolean;
  deathTime: number;
  model: ArticulatedCharacter;
  attackCooldown: number;
  attackAnimTimer: number;
  spottedAnimTimer: number;
  hasSpotted: boolean;
  hitAnimTimer: number;
  groanTimer: number;
  path: THREE.Vector3[];
  pathTimer: number;
  blindTimer: number;
  pointsValue: number;
}

const ARCHETYPE_STATS: Record<
  ZombieArchetype,
  { hp: number; speed: number; damage: number; points: number }
> = {
  walker:   { hp: 85,   speed: 2.35, damage: 14, points: 100 },
  sprinter: { hp: 58,   speed: 5.15, damage: 12, points: 125 },
  brute:    { hp: 290,  speed: 2.05, damage: 28, points: 250 },
  spitter:  { hp: 115,  speed: 2.8,  damage: 18, points: 175 },
  boss:     { hp: 1250, speed: 2.45, damage: 42, points: 1000 },
};

export class ZombieAIController {
  public zombies: ZombieEntity[] = [];
  private scene: THREE.Scene;
  private textures: TextureLibrary;
  private idCounter = 0;

  constructor(scene: THREE.Scene, textures: TextureLibrary) {
    this.scene = scene;
    this.textures = textures;
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.zombies = [];
  }

  clearAll(): void {
    for (const z of this.zombies) {
      this.scene.remove(z.model.root);
    }
    this.zombies = [];
  }

  spawnZombie(archetype: ZombieArchetype, pos: THREE.Vector3, waveScale = 1.0): ZombieEntity {
    const id = `zombie_${this.idCounter++}`;
    const base = ARCHETYPE_STATS[archetype];
    const model = buildZombieModel(id, archetype, this.textures);
    model.root.position.copy(pos);
    this.scene.add(model.root);

    const z: ZombieEntity = {
      id,
      archetype,
      pos: pos.clone(),
      vel: new THREE.Vector3(),
      yaw: 0,
      hp: Math.round(base.hp * waveScale),
      maxHp: Math.round(base.hp * waveScale),
      speed: base.speed * (1 + Math.min(0.32, (waveScale - 1) * 0.14)),
      damage: Math.round(base.damage * (1 + (waveScale - 1) * 0.18)),
      alive: true,
      deathTime: 0,
      model,
      attackCooldown: 0,
      attackAnimTimer: 0,
      spottedAnimTimer: 0,
      hasSpotted: false,
      hitAnimTimer: 0,
      groanTimer: 2 + Math.random() * 5,
      path: [],
      pathTimer: 0,
      blindTimer: 0,
      pointsValue: base.points,
    };
    this.zombies.push(z);
    return z;
  }

  getHitMeshes(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const z of this.zombies) {
      if (z.alive) out.push(...z.model.hitMeshes);
    }
    return out;
  }

  getActiveBoss(): ZombieEntity | null {
    return this.zombies.find((z) => z.alive && z.archetype === 'boss') ?? null;
  }

  damageZombie(
    z: ZombieEntity,
    amount: number,
    zone: HitZone,
    ballistics: BallisticsSystem,
    sound: SoundBank,
    hitDir?: THREE.Vector3,
    headshot = false
  ): { killed: boolean; actualDmg: number } {
    if (!z.alive) return { killed: false, actualDmg: 0 };
    const armorMult = zone === 'armor' ? 0.28 : 1.0;
    const actualDmg = amount * armorMult;
    z.hp -= actualDmg;
    z.hitAnimTimer = 0.25;
    if (z.hp <= 0) {
      z.hp = 0;
      z.alive = false;
      z.deathTime = 0;
      z.model.deathVariant = Math.random() > 0.5 ? 1 : 0;
      z.model.deathPlayed = false;
      if (hitDir) {
        z.vel.set(hitDir.x, 0, hitDir.z).normalize().multiplyScalar(headshot ? 3.8 : 2.2);
      } else {
        z.vel.set(0, 0, 0);
      }
      ballistics.spawnBloodPool(z.pos);
      sound.playZombieSound(z.archetype === 'boss' ? 'boss' : 'death', z.pos);
      return { killed: true, actualDmg };
    }
    return { killed: false, actualDmg };
  }

  update(
    dt: number,
    time: number,
    physics: PhysicsWorld,
    nav: NavGraph,
    sound: SoundBank,
    playerPos: THREE.Vector3,
    playerAlive: boolean,
    allies: Array<{ id: string; pos: THREE.Vector3; alive: boolean }>,
    onAttackTarget: (targetId: string, isPlayer: boolean, damage: number, fromPos: THREE.Vector3) => void
  ): void {
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const z = this.zombies[i];
      if (!z.alive) {
        z.deathTime += dt;
        if (z.deathTime < 0.55) {
          const drag = Math.exp(-6.5 * dt);
          z.vel.x *= drag;
          z.vel.z *= drag;
          physics.moveCapsule(z.pos, z.vel, 0.34, 0.8, dt);
          z.model.root.position.copy(z.pos);
        }
        animateCharacter(z.model, time, 0, false, z.deathTime, true);
        if (z.deathTime > 6.5) {
          this.scene.remove(z.model.root);
          this.zombies.splice(i, 1);
        }
        continue;
      }

      z.attackCooldown = Math.max(0, z.attackCooldown - dt);
      z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);
      z.spottedAnimTimer = Math.max(0, z.spottedAnimTimer - dt);
      z.hitAnimTimer = Math.max(0, z.hitAnimTimer - dt);
      z.blindTimer = Math.max(0, z.blindTimer - dt);
      z.groanTimer -= dt;
      if (z.groanTimer <= 0) {
        z.groanTimer = 4 + Math.random() * 7;
        if (z.pos.distanceTo(playerPos) < 26) {
          sound.playZombieSound(z.archetype === 'boss' ? 'boss' : 'groan', z.pos);
        }
      }

      // Select nearest living human target
      let targetId = 'player';
      let targetPos = playerPos;
      let isPlayer = true;
      let bestDist = playerAlive ? z.pos.distanceTo(playerPos) : Infinity;

      for (const a of allies) {
        if (!a.alive) continue;
        const d = z.pos.distanceTo(a.pos);
        if (d < bestDist) {
          bestDist = d;
          targetPos = a.pos;
          targetId = a.id;
          isPlayer = false;
        }
      }

      if (!Number.isFinite(bestDist)) continue;
      if (!z.hasSpotted && bestDist < 18) {
        z.hasSpotted = true;
        z.spottedAnimTimer = 1.05;
      }

      z.pathTimer -= dt;
      if (z.pathTimer <= 0 || z.path.length === 0) {
        z.pathTimer = bestDist < 10 ? 0.55 : 1.45;
        z.path = bestDist < 12 ? [targetPos.clone()] : nav.findPath(z.pos, targetPos);
      }

      let goal = z.path[0] ?? targetPos;
      if (z.pos.distanceTo(goal) < 1.2 && z.path.length > 1) {
        z.path.shift();
        goal = z.path[0];
      }

      // Separation force so hordes fan out organically
      let sepX = 0, sepZ = 0;
      for (const other of this.zombies) {
        if (other === z || !other.alive) continue;
        const dx = z.pos.x - other.pos.x;
        const dz = z.pos.z - other.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.001 && d2 < 1.6) {
          const inv = 1 / Math.sqrt(d2);
          sepX += dx * inv * 1.4;
          sepZ += dz * inv * 1.4;
        }
      }

      const moveScale = z.blindTimer > 0 ? 0.25 : 1.0;
      const to = new THREE.Vector3(goal.x - z.pos.x, 0, goal.z - z.pos.z);
      if (to.length() > 0.3) to.normalize();

      const desiredX = (to.x * z.speed + sepX) * moveScale;
      const desiredZ = (to.z * z.speed + sepZ) * moveScale;
      z.vel.x = damp(z.vel.x, desiredX, 9, dt);
      z.vel.z = damp(z.vel.z, desiredZ, 9, dt);

      const moveYaw = Math.atan2(targetPos.x - z.pos.x, targetPos.z - z.pos.z);
      let dYaw = moveYaw - z.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      z.yaw += dYaw * Math.min(1, dt * 8);

      physics.moveCapsule(z.pos, z.vel, z.archetype === 'boss' ? 0.55 : 0.34, 1.72, dt);

      // Keep zombie mesh cleanly outside camera near-plane so hazmat hoods never swallow the lens!
      const minCamDist = z.archetype === 'boss' ? 1.55 : 1.15;
      const dxP = z.pos.x - playerPos.x;
      const dzP = z.pos.z - playerPos.z;
      const dP = Math.hypot(dxP, dzP);
      if (dP < minCamDist && dP > 0.001) {
        const push = minCamDist - dP;
        z.pos.x += (dxP / dP) * push;
        z.pos.z += (dzP / dP) * push;
      }

      // Melee / Spit attack
      const reach = z.archetype === 'boss' ? 2.45 : z.archetype === 'spitter' ? 7.5 : 1.65;
      if (bestDist <= reach && z.attackCooldown <= 0 && z.blindTimer <= 0) {
        z.attackCooldown = z.archetype === 'sprinter' ? 0.85 : z.archetype === 'boss' ? 1.45 : 1.15;
        z.attackAnimTimer = 0.75;
        sound.playZombieSound('attack', z.pos);
        onAttackTarget(targetId, isPlayer, z.damage, z.pos);
      }

      z.model.root.position.copy(z.pos);
      z.model.root.rotation.y = z.yaw;
      animateCharacter(z.model, time, Math.hypot(z.vel.x, z.vel.z), true, 0, true, {
        attacking: z.attackAnimTimer > 0,
        spotted: z.spottedAnimTimer > 0,
        hit: z.hitAnimTimer > 0,
      });
    }
  }
}
