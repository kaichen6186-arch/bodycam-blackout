import * as THREE from 'three';
import { DifficultyId, HitZone, SquadOrder, TeamId } from '../types/game';
import { TextureLibrary } from '../graphics/ProceduralTextures';
import { ArticulatedCharacter, animateCharacter, buildOperatorModel } from './CharacterModelBuilder';
import { PhysicsWorld } from '../world/PhysicsWorld';
import { NavGraph } from '../world/NavGraph';
import { SoundBank } from '../audio/SoundBank';
import { BallisticsSystem } from '../weapons/BallisticsSystem';
import { clamp, damp } from '../core/MathUtils';
import { bus } from '../core/EventBus';

export interface BotEntity {
  id: string;
  name: string;
  team: TeamId;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  yaw: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  deathTime: number;
  model: ArticulatedCharacter;
  ammo: number;
  maxAmmo: number;
  reloadTimer: number;
  fireCooldown: number;
  burstLeft: number;
  state: 'patrol' | 'combat' | 'cover' | 'investigate';
  targetId: string | null;
  lastKnownTargetPos: THREE.Vector3 | null;
  path: THREE.Vector3[];
  pathTimer: number;
  strafeDir: number;
  strafeTimer: number;
  blindTimer: number;
  calloutCooldown: number;
  reactionTimer: number;
  // Animation, throttled LOS & stuck-recovery state
  shootAnimTimer: number;
  hitAnimTimer: number;
  isCrouching: boolean;
  losTimer: number;
  cachedTarget: TargetableEntity | null;
  lastProgressPos: THREE.Vector3;
  stuckTimer: number;
  unstickTimer: number;
  unstickDir: THREE.Vector3;
  // Scoreboard stats
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  score: number;
}

const DIFFICULTY_TUNING: Record<DifficultyId, { reaction: number; spread: number; hp: number; dmg: number }> = {
  recruit:   { reaction: 0.65, spread: 0.13,  hp: 85,  dmg: 9 },
  veteran:   { reaction: 0.42, spread: 0.085, hp: 100, dmg: 13 },
  tactical:  { reaction: 0.28, spread: 0.058, hp: 110, dmg: 17 },
  nightmare: { reaction: 0.18, spread: 0.036, hp: 125, dmg: 22 },
};

export interface TargetableEntity {
  id: string;
  name: string;
  team: TeamId;
  pos: THREE.Vector3;
  eyePos: THREE.Vector3;
  alive: boolean;
  isPlayer?: boolean;
}

let lastGlobalRadioMs = 0;

export class BotAIController {
  public bots: BotEntity[] = [];
  private scene: THREE.Scene;
  private textures: TextureLibrary;
  private squadOrder: SquadOrder = 'follow';
  private difficulty: DifficultyId = 'veteran';

  constructor(scene: THREE.Scene, textures: TextureLibrary) {
    this.scene = scene;
    this.textures = textures;
  }

  setScene(scene: THREE.Scene): void {
    this.scene = scene;
    this.bots = [];
  }

  setDifficulty(diff: DifficultyId): void {
    this.difficulty = diff;
  }

  setSquadOrder(order: SquadOrder): void {
    this.squadOrder = order;
    const ally = this.bots.find((b) => b.team === 'alpha' && b.alive);
    if (ally) {
      const text =
        order === 'follow' ? 'Copy, falling in on your six.' :
        order === 'hold' ? 'Copy, holding sector perimeter.' :
        order === 'push' ? 'Moving! Pushing contact!' :
        'Regrouping on lead position!';
      bus.emit('radio', { sender: ally.name, text, team: 'alpha', priority: 'info', timestamp: Date.now() });
    }
  }

  spawnBot(id: string, name: string, team: TeamId, spawnPos: THREE.Vector3): BotEntity {
    const model = buildOperatorModel(id, team, this.textures);
    model.root.position.copy(spawnPos);
    this.scene.add(model.root);
    const tune = DIFFICULTY_TUNING[this.difficulty];
    const bot: BotEntity = {
      id,
      name,
      team,
      pos: spawnPos.clone(),
      vel: new THREE.Vector3(),
      yaw: Math.random() * Math.PI * 2,
      hp: tune.hp,
      maxHp: tune.hp,
      alive: true,
      respawnTimer: 0,
      deathTime: 0,
      model,
      ammo: 30,
      maxAmmo: 30,
      reloadTimer: 0,
      fireCooldown: 0.4 + Math.random() * 0.4,
      burstLeft: 0,
      state: 'patrol',
      targetId: null,
      lastKnownTargetPos: null,
      path: [],
      pathTimer: 0,
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 1.5,
      blindTimer: 0,
      calloutCooldown: 3 + Math.random() * 4,
      reactionTimer: tune.reaction,
      shootAnimTimer: 0,
      hitAnimTimer: 0,
      isCrouching: false,
      losTimer: Math.random() * 0.14,
      cachedTarget: null,
      lastProgressPos: spawnPos.clone(),
      stuckTimer: 0,
      unstickTimer: 0,
      unstickDir: new THREE.Vector3(),
      kills: 0,
      deaths: 0,
      assists: 0,
      headshots: 0,
      score: 0,
    };
    this.bots.push(bot);
    return bot;
  }

  getHitMeshes(): THREE.Object3D[] {
    const out: THREE.Object3D[] = [];
    for (const b of this.bots) {
      if (b.alive) out.push(...b.model.hitMeshes);
    }
    return out;
  }

  alertSound(x: number, y: number, z: number, team: TeamId, radius: number): void {
    const src = new THREE.Vector3(x, y, z);
    for (const b of this.bots) {
      if (!b.alive || b.team === team) continue;
      if (b.pos.distanceTo(src) <= radius && b.state === 'patrol') {
        b.state = 'investigate';
        b.lastKnownTargetPos = src.clone();
        b.pathTimer = 0;
      }
    }
  }

  damageBot(bot: BotEntity, amount: number, _zone: HitZone, hitDir?: THREE.Vector3, headshot = false, ballistics?: BallisticsSystem): boolean {
    if (!bot.alive) return false;
    bot.hp -= amount;
    bot.hitAnimTimer = 0.26;
    if (bot.hp <= 0) {
      bot.hp = 0;
      bot.alive = false;
      bot.deaths++;
      bot.deathTime = 0;
      bot.respawnTimer = 4.5;
      bot.model.deathVariant = Math.random() > 0.5 ? 1 : 0;
      bot.model.deathPlayed = false;
      if (hitDir) {
        bot.vel.set(hitDir.x, 0, hitDir.z).normalize().multiplyScalar(headshot ? 3.8 : 2.4);
      } else {
        bot.vel.set(0, 0, 0);
      }
      if (ballistics) ballistics.spawnBloodPool(bot.pos);
      return true;
    }
    return false;
  }

  respawnBot(bot: BotEntity, spawnPos: THREE.Vector3): void {
    bot.pos.copy(spawnPos);
    bot.vel.set(0, 0, 0);
    bot.hp = bot.maxHp;
    bot.alive = true;
    bot.deathTime = 0;
    bot.ammo = bot.maxAmmo;
    bot.reloadTimer = 0;
    bot.path = [];
    bot.state = 'patrol';
    bot.blindTimer = 0;
    bot.lastProgressPos.copy(spawnPos);
    bot.stuckTimer = 0;
    bot.unstickTimer = 0;
    bot.unstickDir.set(0, 0, 0);
    bot.model.deathPlayed = false;
    bot.model.root.position.copy(spawnPos);
    bot.model.bodyPivot.rotation.set(0, 0, 0);
    bot.model.bodyPivot.position.y = 0;
    if (bot.model.rifleMount && bot.model.baseRiflePos) {
      bot.model.rifleMount.visible = true;
      bot.model.rifleMount.position.copy(bot.model.baseRiflePos);
      bot.model.rifleMount.rotation.set(0, 0, 0);
    }
  }

  update(
    dt: number,
    time: number,
    physics: PhysicsWorld,
    nav: NavGraph,
    sound: SoundBank,
    ballistics: BallisticsSystem,
    targets: TargetableEntity[],
    playerPos: THREE.Vector3,
    isFfa: boolean,
    callbacks: {
      onBotHitTarget: (attacker: BotEntity, target: TargetableEntity, damage: number, fromPos: THREE.Vector3) => void;
      onRespawnRequested: (bot: BotEntity) => void;
    }
  ): void {
    const tune = DIFFICULTY_TUNING[this.difficulty];

    for (const b of this.bots) {
      if (!b.alive) {
        b.deathTime += dt;
        if (b.deathTime < 0.55) {
          const drag = Math.exp(-6.5 * dt);
          b.vel.x *= drag;
          b.vel.z *= drag;
          physics.moveCapsule(b.pos, b.vel, 0.34, 0.8, dt);
          b.model.root.position.copy(b.pos);
        }
        animateCharacter(b.model, time, 0, false, b.deathTime);
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          callbacks.onRespawnRequested(b);
        }
        continue;
      }

      b.calloutCooldown = Math.max(0, b.calloutCooldown - dt);
      b.blindTimer = Math.max(0, b.blindTimer - dt);
      b.fireCooldown = Math.max(0, b.fireCooldown - dt);
      b.shootAnimTimer = Math.max(0, b.shootAnimTimer - dt);
      b.hitAnimTimer = Math.max(0, b.hitAnimTimer - dt);
      b.losTimer -= dt;
      b.pathTimer -= dt;

      if (b.reloadTimer > 0) {
        b.reloadTimer -= dt;
        if (b.reloadTimer <= 0) b.ammo = b.maxAmmo;
      }

      const eyePos = new THREE.Vector3(b.pos.x, b.pos.y + 1.52, b.pos.z);

      // Staggered LOS refresh (~8-10 Hz per bot) eliminates frame-spike raycast bursts!
      if (b.losTimer <= 0 || (b.cachedTarget && !b.cachedTarget.alive)) {
        b.losTimer = 0.11 + Math.random() * 0.05;
        let found: TargetableEntity | null = null;
        let foundDist = 48;
        if (b.blindTimer <= 0) {
          for (const t of targets) {
            if (!t.alive || t.id === b.id) continue;
            if (!isFfa && t.team === b.team) continue;
            const d = eyePos.distanceTo(t.eyePos);
            if (d < foundDist && physics.hasLineOfSight(eyePos, t.eyePos)) {
              foundDist = d;
              found = t;
            }
          }
        }
        b.cachedTarget = found;
      }
      const bestTarget = b.blindTimer <= 0 && b.cachedTarget?.alive ? b.cachedTarget : null;
      const bestDist = bestTarget ? eyePos.distanceTo(bestTarget.eyePos) : 48;

      let moveGoal: THREE.Vector3 | null = null;
      let moveSpeed = 3.6;

      if (b.blindTimer > 0) {
        // Stagger blindly from flashbang!
        moveSpeed = 1.2;
      } else if (bestTarget) {
        b.state = 'combat';
        b.targetId = bestTarget.id;
        b.lastKnownTargetPos = bestTarget.pos.clone();

        // Friendly callout on contact (globally throttled so squad never spams 3 identical lines!)
        if (b.team === 'alpha' && b.calloutCooldown <= 0 && !bestTarget.isPlayer && Date.now() - lastGlobalRadioMs > 5500) {
          lastGlobalRadioMs = Date.now();
          b.calloutCooldown = 9 + Math.random() * 6;
          bus.emit('radio', {
            sender: b.name,
            text: bestTarget.team === 'zombie' ? 'Infected closing! Engaging!' : 'Contact! Tangos spotted!',
            team: 'alpha',
            priority: 'alert',
            timestamp: Date.now(),
          });
        }

        // Smooth face target
        const desiredYaw = Math.atan2(bestTarget.pos.x - b.pos.x, bestTarget.pos.z - b.pos.z);
        let diff = desiredYaw - b.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        b.yaw += diff * Math.min(1, dt * 8.5);

        // Wall-aware combat strafing (never grinds sideways into walls, trees, or crates!)
        b.strafeTimer -= dt;
        if (b.strafeTimer <= 0) {
          b.strafeTimer = 1.1 + Math.random() * 1.4;
          b.strafeDir = -b.strafeDir;
        }
        const right = new THREE.Vector3(Math.cos(b.yaw), 0, -Math.sin(b.yaw));
        const candA = b.pos.clone().addScaledVector(right, b.strafeDir * 2.4);
        const candB = b.pos.clone().addScaledVector(right, -b.strafeDir * 2.4);
        if (bestDist < 8 && bestTarget.team === 'zombie') {
          // Wall-aware backpedal from zombies!
          const away = new THREE.Vector3(b.pos.x - bestTarget.pos.x, 0, b.pos.z - bestTarget.pos.z).normalize();
          const backCand = b.pos.clone().addScaledVector(away, 3.2);
          if (physics.isSegmentWalkable(b.pos, backCand, 0.42)) {
            moveGoal = backCand;
          } else if (physics.isSegmentWalkable(b.pos, candA, 0.42)) {
            moveGoal = candA;
          } else if (physics.isSegmentWalkable(b.pos, candB, 0.42)) {
            b.strafeDir = -b.strafeDir;
            moveGoal = candB;
          }
        } else if (bestDist > 22) {
          const advance = b.pos.clone().lerp(bestTarget.pos, 0.35);
          if (physics.isSegmentWalkable(b.pos, advance, 0.42)) {
            moveGoal = advance;
          } else {
            if (b.pathTimer <= 0 || b.path.length === 0) {
              b.pathTimer = 1.2;
              b.path = nav.findPath(b.pos, bestTarget.pos, physics);
            }
            if (b.path.length > 0) moveGoal = b.path[0];
          }
        } else {
          if (physics.isSegmentWalkable(b.pos, candA, 0.42)) {
            moveGoal = candA;
          } else if (physics.isSegmentWalkable(b.pos, candB, 0.42)) {
            b.strafeDir = -b.strafeDir;
            moveGoal = candB;
          } else {
            moveGoal = null; // hold cover instead of grinding into wall
          }
        }

        // Fire burst if aligned & loaded
        b.reactionTimer = Math.max(0, b.reactionTimer - dt);
        if (Math.abs(diff) < 0.32 && b.reactionTimer <= 0 && b.reloadTimer <= 0 && b.fireCooldown <= 0) {
          if (b.ammo <= 0) {
            b.reloadTimer = 2.1;
            if (b.team === 'alpha' && b.calloutCooldown <= 0) {
              b.calloutCooldown = 8;
              bus.emit('radio', { sender: b.name, text: 'Reloading! Cover me!', team: 'alpha', priority: 'info', timestamp: Date.now() });
            }
          } else {
            b.ammo--;
            b.fireCooldown = 0.14 + Math.random() * 0.16;
            b.shootAnimTimer = 0.18;
            const mz = new THREE.Vector3();
            b.model.muzzlePoint.getWorldPosition(mz);
            const aimDir = new THREE.Vector3().subVectors(bestTarget.eyePos, mz).normalize();
            const spread = tune.spread * (bestDist > 24 ? 1.25 : 0.9);
            aimDir.x += (Math.random() - 0.5) * spread;
            aimDir.y += (Math.random() - 0.5) * spread;
            aimDir.z += (Math.random() - 0.5) * spread;
            aimDir.normalize();

            ballistics.spawnFlashLight(mz, 0xffc066, 12, 10, 0.04);
            sound.playGunshot('556', false, mz, false, 0.72);
            bus.emit('gunshotWorld', { x: mz.x, y: mz.y, z: mz.z, team: b.team, suppressed: false, radius: 28 });

            const hitWorld = physics.raycastWorld(mz, aimDir, bestDist + 2);
            const endPt = hitWorld ? hitWorld.point : mz.clone().addScaledVector(aimDir, bestDist);
            ballistics.spawnTracer(mz, endPt);

            // Check hit accuracy cone against target
            const toTarget = new THREE.Vector3().subVectors(bestTarget.eyePos, mz).normalize();
            const dot = aimDir.dot(toTarget);
            const hitThreshold = Math.cos(clamp(0.45 / Math.max(3, bestDist), 0.02, 0.16));
            if (dot >= hitThreshold && (!hitWorld || hitWorld.distance > bestDist - 0.8)) {
              callbacks.onBotHitTarget(b, bestTarget, tune.dmg, mz);
            } else if (hitWorld) {
              ballistics.spawnImpactFX(hitWorld.point, hitWorld.normal, hitWorld.material, false);
            }
          }
        }
      } else {
        b.reactionTimer = tune.reaction;
        if (b.pathTimer <= 0 || b.path.length === 0) {
          b.pathTimer = 2.4 + Math.random() * 1.4;
          if (b.team === 'alpha' && this.squadOrder === 'hold') {
            b.path = [];
          } else if (b.team === 'alpha' && (this.squadOrder === 'follow' || this.squadOrder === 'regroup')) {
            const offset = new THREE.Vector3((Math.random() - 0.5) * 5, 0, (Math.random() - 0.5) * 5);
            b.path = nav.findPath(b.pos, playerPos.clone().add(offset), physics);
          } else if (b.state === 'investigate' && b.lastKnownTargetPos) {
            b.path = nav.findPath(b.pos, b.lastKnownTargetPos, physics);
            b.state = 'patrol';
          } else {
            const dest = nav.getRandomCoverNode(b.pos, 6, 30);
            b.path = nav.findPath(b.pos, dest, physics);
          }
        }
        while (b.path.length > 0) {
          const wp = b.path[0];
          const dXZ = Math.hypot(b.pos.x - wp.x, b.pos.z - wp.z);
          if (dXZ < 1.15 && Math.abs(b.pos.y - wp.y) < 1.2) {
            b.path.shift();
          } else {
            break;
          }
        }
        if (b.path.length > 0) {
          moveGoal = b.path[0];
        }
      }

      // Soft bot-to-bot separation so teammates/enemies never jam each other inside doorways!
      let sepX = 0, sepZ = 0;
      for (const other of this.bots) {
        if (other === b || !other.alive) continue;
        if (Math.abs(other.pos.y - b.pos.y) > 1.2) continue;
        const dx = b.pos.x - other.pos.x;
        const dz = b.pos.z - other.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.001 && d2 < 1.15) {
          const inv = 1 / Math.sqrt(d2);
          sepX += dx * inv * 1.15;
          sepZ += dz * inv * 1.15;
        }
      }

      // Active stuck detection & escape recovery
      b.unstickTimer = Math.max(0, b.unstickTimer - dt);
      if (moveGoal && b.unstickTimer <= 0 && !b.isCrouching) {
        b.stuckTimer += dt;
        if (b.stuckTimer >= 0.48) {
          const moved = Math.hypot(b.pos.x - b.lastProgressPos.x, b.pos.z - b.lastProgressPos.z);
          b.lastProgressPos.copy(b.pos);
          b.stuckTimer = 0;
          if (moved < 0.28) {
            const rawTo = new THREE.Vector3(moveGoal.x - b.pos.x, 0, moveGoal.z - b.pos.z);
            const perpSign = Math.random() > 0.5 ? 1 : -1;
            const perp = new THREE.Vector3(-rawTo.z * perpSign, 0, rawTo.x * perpSign).normalize();
            b.unstickDir.copy(physics.computeAvoidanceSteer(b.pos, perp, 0.36, 1.05));
            b.unstickTimer = 0.52;
            b.strafeDir = -b.strafeDir;
            // Repath cleanly around whatever corner/prop snagged us
            if (!bestTarget) {
              const dest = b.path.length > 1 ? b.path[b.path.length - 1] : nav.getRandomCoverNode(b.pos, 6, 26);
              b.path = nav.findPath(b.pos, dest, physics);
              b.pathTimer = 1.6;
            }
          }
        }
      } else if (!moveGoal) {
        b.stuckTimer = 0;
        b.lastProgressPos.copy(b.pos);
      }

      // Move toward goal using local multi-feeler obstacle avoidance + wall collision
      if (b.unstickTimer > 0) {
        b.vel.x = damp(b.vel.x, b.unstickDir.x * moveSpeed * 0.9, 9, dt);
        b.vel.z = damp(b.vel.z, b.unstickDir.z * moveSpeed * 0.9, 9, dt);
      } else if (moveGoal) {
        const to = new THREE.Vector3(moveGoal.x - b.pos.x, 0, moveGoal.z - b.pos.z);
        if (to.length() > 0.35) {
          to.normalize();
          const steered = physics.computeAvoidanceSteer(b.pos, to, 0.38, 1.15);
          b.vel.x = damp(b.vel.x, steered.x * moveSpeed + sepX, 8, dt);
          b.vel.z = damp(b.vel.z, steered.z * moveSpeed + sepZ, 8, dt);
          if (!bestTarget) {
            const moveYaw = Math.atan2(steered.x, steered.z);
            let d = moveYaw - b.yaw;
            while (d > Math.PI) d -= Math.PI * 2;
            while (d < -Math.PI) d += Math.PI * 2;
            b.yaw += d * Math.min(1, dt * 6.5);
          }
        } else {
          b.vel.x = damp(b.vel.x, sepX * 0.5, 10, dt);
          b.vel.z = damp(b.vel.z, sepZ * 0.5, 10, dt);
        }
      } else {
        b.vel.x = damp(b.vel.x, sepX * 0.4, 10, dt);
        b.vel.z = damp(b.vel.z, sepZ * 0.4, 10, dt);
      }

      physics.moveCapsule(b.pos, b.vel, 0.34, 1.72, dt);

      // Hard player-bot separation guarded by walkability so bots are never pushed into walls!
      const dxP = b.pos.x - playerPos.x;
      const dzP = b.pos.z - playerPos.z;
      const dP = Math.hypot(dxP, dzP);
      if (dP < 1.35 && dP > 0.001) {
        const push = 1.35 - dP;
        const nx = b.pos.x + (dxP / dP) * push;
        const nz = b.pos.z + (dzP / dP) * push;
        if (physics.isPointWalkable(nx, b.pos.y, nz, 0.34)) {
          b.pos.x = nx;
          b.pos.z = nz;
        }
      }

      b.model.root.position.copy(b.pos);
      b.model.root.rotation.y = b.yaw;
      const spd = Math.hypot(b.vel.x, b.vel.z);
      b.isCrouching = Boolean((bestTarget && bestDist > 12 && spd < 0.85) || (b.team === 'alpha' && this.squadOrder === 'hold' && spd < 0.5));
      animateCharacter(b.model, time, spd, true, 0, false, {
        crouching: b.isCrouching,
        shooting: b.shootAnimTimer > 0,
        reloading: b.reloadTimer > 0,
        hit: b.hitAnimTimer > 0,
      });
    }
  }
}
