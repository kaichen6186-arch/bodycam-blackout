import * as THREE from 'three';

export interface NavNode {
  id: number;
  pos: THREE.Vector3;
  neighbors: number[];
  isCover?: boolean;
  zone?: string;
}

export class NavGraph {
  public nodes: NavNode[] = [];
  private nextId = 0;

  clear(): void {
    this.nodes = [];
    this.nextId = 0;
  }

  addNode(x: number, y: number, z: number, isCover = false, zone = 'main'): number {
    const id = this.nextId++;
    this.nodes.push({
      id,
      pos: new THREE.Vector3(x, y, z),
      neighbors: [],
      isCover,
      zone,
    });
    return id;
  }

  connect(a: number, b: number): void {
    const na = this.nodes[a];
    const nb = this.nodes[b];
    if (!na || !nb) return;
    if (!na.neighbors.includes(b)) na.neighbors.push(b);
    if (!nb.neighbors.includes(a)) nb.neighbors.push(a);
  }

  autoConnect(maxDist = 11.5, maxYDiff = 2.6): void {
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const a = this.nodes[i].pos;
        const b = this.nodes[j].pos;
        if (Math.abs(a.y - b.y) <= maxYDiff && a.distanceTo(b) <= maxDist) {
          this.connect(i, j);
        }
      }
    }
  }

  nearestNode(pos: THREE.Vector3): NavNode | null {
    let best: NavNode | null = null;
    let bestD = Infinity;
    for (const n of this.nodes) {
      const d = n.pos.distanceToSquared(pos);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  findPath(start: THREE.Vector3, goal: THREE.Vector3): THREE.Vector3[] {
    const sNode = this.nearestNode(start);
    const gNode = this.nearestNode(goal);
    if (!sNode || !gNode) return [goal.clone()];
    if (sNode.id === gNode.id) return [goal.clone()];

    const open = new Set<number>([sNode.id]);
    const cameFrom = new Map<number, number>();
    const gScore = new Map<number, number>([[sNode.id, 0]]);
    const fScore = new Map<number, number>([[sNode.id, sNode.pos.distanceTo(gNode.pos)]]);

    while (open.size > 0) {
      let current = -1;
      let bestF = Infinity;
      for (const id of open) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          current = id;
        }
      }
      if (current === gNode.id) {
        const path: THREE.Vector3[] = [];
        let cur: number | undefined = current;
        while (cur !== undefined) {
          path.push(this.nodes[cur].pos.clone());
          cur = cameFrom.get(cur);
        }
        path.reverse();
        path.push(goal.clone());
        return path;
      }
      open.delete(current);
      const curNode = this.nodes[current];
      for (const nId of curNode.neighbors) {
        const nb = this.nodes[nId];
        const tentative = (gScore.get(current) ?? Infinity) + curNode.pos.distanceTo(nb.pos);
        if (tentative < (gScore.get(nId) ?? Infinity)) {
          cameFrom.set(nId, current);
          gScore.set(nId, tentative);
          fScore.set(nId, tentative + nb.pos.distanceTo(gNode.pos));
          open.add(nId);
        }
      }
    }
    return [goal.clone()];
  }

  getRandomCoverNode(near: THREE.Vector3, minD = 5, maxD = 24): THREE.Vector3 {
    const candidates = this.nodes.filter((n) => {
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
      const d = n.pos.distanceToSquared(from);
      if (d > bestD) {
        bestD = d;
        best = n;
      }
    }
    return best.pos.clone();
  }
}
