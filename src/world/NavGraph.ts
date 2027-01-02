import * as THREE from 'three';
import type { PhysicsWorld } from './PhysicsWorld';

export interface NavNode {
  id: number;
  pos: THREE.Vector3;
  neighbors: number[];
  isCover?: boolean;
  zone?: string;
  penalty?: number;
}

export interface PhysicsNavOptions {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  step?: number;
  levels?: number[];
  clearanceRadius?: number;
  coverHints?: Array<[number, number, number, boolean]>;
}

export class NavGraph {
  public nodes: NavNode[] = [];
  private nextId = 0;

  clear(): void {
    this.nodes = [];
    this.nextId = 0;
  }

  addNode(x: number, y: number, z: number, isCover = false, zone = 'main', penalty = 0): number {
    const id = this.nextId++;
    this.nodes.push({
      id,
      pos: new THREE.Vector3(x, y, z),
      neighbors: [],
      isCover,
      zone,
      penalty,
    });
    return id;
  }

  connect(a: number, b: number): void {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    if (!na || !nb || a === b) return;
    if (!na.neighbors.includes(b)) na.neighbors.push(b);
    if (!nb.neighbors.includes(a)) nb.neighbors.push(a);
  }

  autoConnect(maxDist = 11.5, maxYDiff = 2.6, physics?: PhysicsWorld): void {
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const a = this.nodes[i].pos;
        const b = this.nodes[j].pos;
        if (Math.abs(a.y - b.y) <= maxYDiff && a.distanceTo(b) <= maxDist) {
          if (!physics || physics.isSegmentWalkable(a, b, 0.42)) {
            this.connect(i, j);
          }
        }
      }
    }
  }

  /**
   * Builds a physics-verified multi-level walkable navmesh directly from PhysicsWorld colliders & ramps.
   * Guarantees ZERO edges pass through walls, shipping containers, cars, fences, crates, or trees!
   */
  buildFromPhysics(physics: PhysicsWorld, opts: PhysicsNavOptions): void {
    this.clear();
    const step = opts.step ?? 2.2;
    const radius = opts.clearanceRadius ?? 0.45;
    const levels = opts.levels ?? [0];

    const hasNearbyNode = (x: number, y: number, z: number, minDist: number): number => {
      const d2Lim = minDist * minDist;
      for (let i = 0; i < this.nodes.length; i++) {
        const p = this.nodes[i].pos;
        if (Math.abs(p.y - y) > 0.75) continue;
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz < d2Lim) return i;
      }
      return -1;
    };

    // 1. Add cover & doorway portal hints first (nudging slightly if sitting right on an obstacle edge)
    if (opts.coverHints) {
      const nudges: Array<[number, number]> = [
        [0, 0], [0.55, 0], [-0.55, 0], [0, 0.55], [0, -0.55],
        [0.55, 0.55], [-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55],
      ];
      for (const [hx, hy, hz, isCover] of opts.coverHints) {
        for (const [nx, nz] of nudges) {
          const cx = hx + nx;
          const cz = hz + nz;
          if (physics.isPointWalkable(cx, hy, cz, radius)) {
            const gy = physics.getSupportHeight(cx, hy, cz) ?? hy;
            const existing = hasNearbyNode(cx, gy, cz, 0.8);
            if (existing >= 0) {
              if (isCover) this.nodes[existing].isCover = true;
            } else {
              this.addNode(cx, gy, cz, isCover, 'portal', physics.getClearancePenalty(cx, gy, cz));
            }
            break;
          }
        }
      }
    }

    // 2. Add explicit ramp centerline nodes + entry/exit landing pads so bots navigate multi-floor ramps cleanly
    for (const r of physics.ramps) {
      const cx = (r.minX + r.maxX) * 0.5;
      const cz = (r.minZ + r.maxZ) * 0.5;
      const rampSamples = [-0.15, 0.05, 0.35, 0.65, 0.95, 1.15];
      let prevId = -1;
      for (const t of rampSamples) {
        const clampedT = Math.max(0, Math.min(1, t));
        const rx = r.axis === 'x' ? r.minX + (r.maxX - r.minX) * t : cx;
        const rz = r.axis === 'z' ? r.minZ + (r.maxZ - r.minZ) * t : cz;
        const ry = r.yStart + (r.yEnd - r.yStart) * clampedT;
        if (!physics.isPointWalkable(rx, ry, rz, 0.38)) continue;
        const gy = physics.getSupportHeight(rx, ry, rz) ?? ry;
        const id = this.addNode(rx, gy, rz, false, 'ramp', 0.2);
        if (prevId >= 0 && physics.isSegmentWalkable(this.nodes[prevId].pos, this.nodes[id].pos, 0.36)) {
          this.connect(prevId, id);
        }
        prevId = id;
      }
    }

    // 3. Generate dense walkable grid across each elevation level
    for (const lvlY of levels) {
      for (let x = opts.minX; x <= opts.maxX + 0.01; x += step) {
        for (let z = opts.minZ; z <= opts.maxZ + 0.01; z += step) {
          if (!physics.isPointWalkable(x, lvlY, z, radius)) continue;
          const gy = physics.getSupportHeight(x, lvlY, z);
          if (gy === null || Math.abs(gy - lvlY) > 0.75) continue;
          if (hasNearbyNode(x, gy, z, step * 0.55) >= 0) continue;
          this.addNode(x, gy, z, false, 'grid', physics.getClearancePenalty(x, gy, z));
        }
      }
    }

    // 4. Spatial-hashed O(N) wall-verified edge linking
    const maxEdgeDist = step * 1.68;
    const rampEdgeDist = Math.max(maxEdgeDist, 4.4);
    const cellSize = rampEdgeDist;
    const buckets = new Map<string, number[]>();
    const keyOf = (cx: number, cz: number) => `${cx},${cz}`;

    for (let i = 0; i < this.nodes.length; i++) {
      const p = this.nodes[i].pos;
      const k = keyOf(Math.floor(p.x / cellSize), Math.floor(p.z / cellSize));
      let list = buckets.get(k);
      if (!list) {
        list = [];
        buckets.set(k, list);
      }
      list.push(i);
    }

    for (let i = 0; i < this.nodes.length; i++) {
      const na = this.nodes[i];
      const cx = Math.floor(na.pos.x / cellSize);
      const cz = Math.floor(na.pos.z / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const list = buckets.get(keyOf(cx + ox, cz + oz));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const j = list[k];
            if (j <= i) continue;
            const nb = this.nodes[j];
            const isSpecial = na.zone !== 'grid' || nb.zone !== 'grid';
            const lim = isSpecial ? rampEdgeDist : maxEdgeDist;
            const d = na.pos.distanceTo(nb.pos);
            if (d > lim) continue;
            const maxDy = isSpecial ? 1.85 : 0.75;
            if (Math.abs(na.pos.y - nb.pos.y) > maxDy) continue;
            if (physics.isSegmentWalkable(na.pos, nb.pos, 0.42)) {
              this.connect(i, j);
            }
          }
        }
      }
    }
  }

  nearestNode(pos: THREE.Vector3, physics?: PhysicsWorld): NavNode | null {
    if (this.nodes.length === 0) return null;

    if (!physics) {
      let best: NavNode | null = null;
      let bestD = Infinity;
      for (const n of this.nodes) {
        const d = n.pos.distanceToSquared(pos) + Math.abs(n.pos.y - pos.y) * 25;
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
      return best;
    }

    // Rank candidates on the same floor first and pick the closest directly-walkable node
    const ranked: Array<{ node: NavNode; score: number }> = [];
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (n.neighbors.length === 0) continue;
      const dy = Math.abs(n.pos.y - pos.y);
      const dx = n.pos.x - pos.x;
      const dz = n.pos.z - pos.z;
      const score = dx * dx + dz * dz + (dy > 1.0 ? dy * dy * 40 : dy * dy * 4);
      ranked.push({ node: n, score });
    }
    if (ranked.length === 0) return this.nodes[0];
    ranked.sort((a, b) => a.score - b.score);

    const checkLimit = Math.min(10, ranked.length);
    for (let i = 0; i < checkLimit; i++) {
      const cand = ranked[i].node;
      if (Math.abs(cand.pos.y - pos.y) < 1.15 && physics.isSegmentWalkable(pos, cand.pos, 0.34)) {
        return cand;
      }
    }
    return ranked[0].node;
  }

  findPath(start: THREE.Vector3, goal: THREE.Vector3, physics?: PhysicsWorld): THREE.Vector3[] {
    // Fast direct-line path if completely clear of walls, containers, trees & floor drops!
    if (physics && Math.abs(start.y - goal.y) < 0.7 && physics.isSegmentWalkable(start, goal, 0.44)) {
      return [goal.clone()];
    }

    const sNode = this.nearestNode(start, physics);
    const gNode = this.nearestNode(goal, physics);
    if (!sNode || !gNode) return [goal.clone()];
    if (sNode.id === gNode.id) return [goal.clone()];

    const open = new Set<number>([sNode.id]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[sNode.id, 0]]);
    const fScore = new Map<number, number>([[sNode.id, sNode.pos.distanceTo(gNode.pos)]]);

    let closestNodeId = sNode.id;
    let closestHeur = sNode.pos.distanceTo(gNode.pos);
    let iterations = 0;
    const maxIterations = 900;

    while (open.size > 0 && iterations++ < maxIterations) {
      let current = -1;
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (current === -1) break;
      const curNode = this.nodes[current];
      const hCur = curNode.pos.distanceTo(gNode.pos);
      if (hCur < closestHeur) {
        closestHeur = hCur;
        closestNodeId = current;
      }

      if (current === gNode.id) {
        return this.reconstructAndSmooth(cameFrom, current, start, goal, physics, true);
      }
      open.delete(current);

      for (let i = 0; i < curNode.neighbors.length; i++) {
        const nId = curNode.neighbors[i];
        const nb = this.nodes[nId];
        const edgeCost = curNode.pos.distanceTo(nb.pos) + (nb.penalty ?? 0) * 0.45;
        const tentative = (gScore.get(current) ?? Infinity) + edgeCost;
        if (tentative < (gScore.get(nId) ?? Infinity)) {
          cameFrom.set(nId, current);
          gScore.set(nId, tentative);
          fScore.set(nId, tentative + nb.pos.distanceTo(gNode.pos));
          open.add(nId);
        }
      }
    }

    // If goal was unreachable (e.g. behind locked cover), route cleanly to closest reachable node
    if (closestNodeId !== sNode.id) {
      return this.reconstructAndSmooth(cameFrom, closestNodeId, start, this.nodes[closestNodeId].pos, physics, false);
    }
    return [goal.clone()];
  }

  private reconstructAndSmooth(
    cameFrom: Map<number, number>,
    endId: number,
    start: THREE.Vector3,
    goal: THREE.Vector3,
    physics: PhysicsWorld | undefined,
    appendGoal: boolean
  ): THREE.Vector3[] {
    const raw: THREE.Vector3[] = [];
    let cur: number | undefined = endId;
    while (cur !== undefined) {
      raw.push(this.nodes[cur].pos.clone());
      cur = cameFrom.get(cur);
    }
    raw.reverse();
    if (appendGoal) {
      const last = raw[raw.length - 1];
      if (!last || last.distanceToSquared(goal) > 0.25) {
        if (!physics || physics.isSegmentWalkable(last ?? start, goal, 0.36)) {
          raw.push(goal.clone());
        }
      }
    }
    if (!physics || raw.length <= 1) return raw;

    // String-pulling: skip unnecessary zig-zag grid waypoints while preserving ramp/elevation steps!
    const smoothed: THREE.Vector3[] = [];
    let anchor = start.clone();
    let idx = 0;

    // Drop initial node if we can already walk straight to raw[1]
    if (raw.length >= 2 && Math.abs(start.y - raw[1].y) < 0.65 && physics.isSegmentWalkable(start, raw[1], 0.45)) {
      idx = 1;
    }

    while (idx < raw.length) {
      let furthest = idx;
      const maxLook = Math.min(raw.length - 1, idx + 8);
      for (let j = maxLook; j > idx; j--) {
        // Don't string-pull across vertical ramp transitions
        if (Math.abs(anchor.y - raw[j].y) > 0.55) continue;
        if (physics.isSegmentWalkable(anchor, raw[j], 0.46)) {
          furthest = j;
          break;
        }
      }
      smoothed.push(raw[furthest]);
      anchor = raw[furthest];
      idx = furthest + 1;
    }

    return smoothed.length > 0 ? smoothed : [goal.clone()];
  }

  getRandomCoverNode(near: THREE.Vector3, minD = 5, maxD = 24): THREE.Vector3 {
    const candidates = this.nodes.filter((n) => {
      if (n.neighbors.length === 0) return false;
      const d = n.pos.distanceTo(near);
      return d >= minD && d <= maxD;
    });
    const coverOnly = candidates.filter((n) => n.isCover);
    const pool = coverOnly.length > 0 ? coverOnly : candidates.length > 0 ? candidates : this.nodes;
    if (pool.length === 0) return near.clone();
    return pool[Math.floor(Math.random() * pool.length)].pos.clone();
  }

  getFarthestNode(from: THREE.Vector3): THREE.Vector3 {
    if (this.nodes.length === 0) return from.clone();
    let best = this.nodes[0];
    let bestD = -1;
    for (const n of this.nodes) {
      if (n.neighbors.length === 0) continue;
      const d = n.pos.distanceToSquared(from);
      if (d > bestD) {
        bestD = d;
        best = n;
      }
    }
    return best.pos.clone();
  }
}
