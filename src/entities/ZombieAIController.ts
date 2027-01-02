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
  hitSoundCooldown: number;
  stepTimer: number;
  groanTimer: number;
  path: THREE.Vector3[];
  pathTimer: number;
  blindTimer: number;
  pointsValue: number;
  lastProgressPos: THREE.Vector3;
  stuckTimer: number;
  unstickTimer: number;
  unstickDir: THREE.Vector3;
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
  private bossLight: THREE.PointLight | null = null;

  constructor(scene: THREE.Scene, textures: TextureLibrary) {
    this.scene = scene;
    this.textures = textures;
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.zombies = [];
    // Pre-allocate ONE persistent subtle tactical strobe/flare PointLight for Boss presence
    // BEFORE renderer.compile() so Wave 5 Boss spawn NEVER triggers shader recompile freeze!
    this.bossLight = new THREE.PointLight(0x9e2418, 0, 6.0, 2.0);
    this.bossLight.position.set(0, -100, 0);
    scene.add(this.bossLight);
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
      hitSoundCooldown: 0,
      stepTimer: 0.25 + Math.random() * 0.4,
      groanTimer: 2 + Math.random() * 5,
      path: [],
      pathTimer: 0,
      blindTimer: 0,
      pointsValue: base.points,
      lastProgressPos: pos.clone(),
      stuckTimer: 0,
      unstickTimer: 0,
      unstickDir: new THREE.Vector3(),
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
    if (z.hitSoundCooldown <= 0) {
      z.hitSoundCooldown = 0.32;
      sound.playZombieSound('hit', z.pos);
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
    // Update persistent pooled Boss subtle tactical rim light without ever adding/removing scene lights
    if (this.bossLight) {
      const activeBoss = this.getActiveBoss();
      if (activeBoss) {
        this.bossLight.position.set(activeBoss.pos.x, activeBoss.pos.y + 1.85, activeBoss.pos.z);
        this.bossLight.intensity = 1.15 + Math.sin(time * 5.0) * 0.25;
      } else if (this.bossLight.intensity !== 0) {
        this.bossLight.intensity = 0;
        this.bossLight.position.set(0, -100, 0);
      }
    }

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
      z.hitSoundCooldown = Math.max(0, z.hitSoundCooldown - dt);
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

      const zRadius = z.archetype === 'boss' ? 0.54 : 0.38;
      const directClear =
        bestDist < 14 &&
        Math.abs(z.pos.y - targetPos.y) < 0.75 &&
        physics.isSegmentWalkable(z.pos, targetPos, zRadius);

      z.pathTimer -= dt;
      if (z.pathTimer <= 0 || z.path.length === 0) {
        z.pathTimer = directClear ? 0.45 : 1.15;
        z.path = directClear ? [targetPos.clone()] : nav.findPath(z.pos, targetPos, physics);
      }

      while (z.path.length > 1) {
        const wp = z.path[0];
        if (Math.hypot(z.pos.x - wp.x, z.pos.z - wp.z) < 1.1 && Math.abs(z.pos.y - wp.y) < 1.2) {
          z.path.shift();
        } else {
          break;
        }
      }
      const goal = z.path[0] ?? targetPos;

      // Separation force so hordes fan out organically without jamming doorways
      let sepX = 0, sepZ = 0;
      for (const other of this.zombies) {
        if (other === z || !other.alive) continue;
        if (Math.abs(other.pos.y - z.pos.y) > 1.2) continue;
        const dx = z.pos.x - other.pos.x;
        const dz = z.pos.z - other.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.001 && d2 < 1.5) {
          const inv = 1 / Math.sqrt(d2);
          sepX += dx * inv * 1.3;
          sepZ += dz * inv * 1.3;
        }
      }

      // Active stuck detection & obstacle escape so zombies never grind into walls or barriers!
      z.unstickTimer = Math.max(0, z.unstickTimer - dt);
      if (bestDist > 1.9 && z.unstickTimer <= 0) {
        z.stuckTimer += dt;
        if (z.stuckTimer >= 0.48) {
          const moved = Math.hypot(z.pos.x - z.lastProgressPos.x, z.pos.z - z.lastProgressPos.z);
          z.lastProgressPos.copy(z.pos);
          z.stuckTimer = 0;
          if (moved < 0.25) {
            const rawTo = new THREE.Vector3(goal.x - z.pos.x, 0, goal.z - z.pos.z);
            const perpSign = Math.random() > 0.5 ? 1 : -1;
            const perp = new THREE.Vector3(-rawTo.z * perpSign, 0, rawTo.x * perpSign).normalize();
            z.unstickDir.copy(physics.computeAvoidanceSteer(z.pos, perp, zRadius, 1.05));
            z.unstickTimer = 0.52;
            z.path = nav.findPath(z.pos, targetPos, physics);
            z.pathTimer = 1.1;
          }
        }
      } else if (bestDist <= 1.9) {
        z.stuckTimer = 0;
        z.lastProgressPos.copy(z.pos);
      }

      const moveScale = z.blindTimer > 0 ? 0.25 : 1.0;
      const to = new THREE.Vector3(goal.x - z.pos.x, 0, goal.z - z.pos.z);
      if (to.length() > 0.3) to.normalize();
      const steered = z.unstickTimer > 0
        ? z.unstickDir
        : physics.computeAvoidanceSteer(z.pos, to, zRadius, 1.15);

      const desiredX = (steered.x * z.speed + sepX) * moveScale;
      const desiredZ = (steered.z * z.speed + sepZ) * moveScale;
      z.vel.x = damp(z.vel.x, desiredX, 9, dt);
      z.vel.z = damp(z.vel.z, desiredZ, 9, dt);

      // Face waypoint when routing around walls; face target when directly closing/attacking
      const lookTarget = directClear || bestDist < 3.2 ? targetPos : goal;
      const moveYaw = Math.atan2(lookTarget.x - z.pos.x, lookTarget.z - z.pos.z);
      let dYaw = moveYaw - z.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      z.yaw += dYaw * Math.min(1, dt * 8);

      physics.moveCapsule(z.pos, z.vel, z.archetype === 'boss' ? 0.55 : 0.34, 1.72, dt);

      // Keep zombie mesh cleanly outside camera near-plane (walkable-guarded so never shoved into walls!)
      const minCamDist = z.archetype === 'boss' ? 1.55 : 1.15;
      const dxP = z.pos.x - playerPos.x;
      const dzP = z.pos.z - playerPos.z;
      const dP = Math.hypot(dxP, dzP);
      if (dP < minCamDist && dP > 0.001) {
        const push = minCamDist - dP;
        const nx = z.pos.x + (dxP / dP) * push;
        const nz = z.pos.z + (dzP / dP) * push;
        if (physics.isPointWalkable(nx, z.pos.y, nz, 0.34)) {
          z.pos.x = nx;
          z.pos.z = nz;
        }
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
      const moveSpeed = Math.hypot(z.vel.x, z.vel.z);
      if (moveSpeed > 0.6 && z.pos.distanceTo(playerPos) < 22) {
        z.stepTimer -= dt * Math.max(0.7, moveSpeed / 2.2);
        if (z.stepTimer <= 0) {
          z.stepTimer = z.archetype === 'sprinter' ? 0.32 : 0.56;
          sound.playZombieFootstep(z.pos, z.archetype === 'brute' || z.archetype === 'boss');
        }
      }
      animateCharacter(z.model, time, moveSpeed, true, 0, true, {
        attacking: z.attackAnimTimer > 0,
        spotted: z.spottedAnimTimer > 0,
        hit: z.hitAnimTimer > 0,
      });
    }
  }
}
