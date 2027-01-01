import * as THREE from 'three';
import { acceleratedRaycast, computeBoundsTree, disposeBoundsTree } from 'three-mesh-bvh';
import { SurfaceMaterial } from '../types/game';

// Register three-mesh-bvh extensions once
const protoGeo = THREE.BufferGeometry.prototype as any;
if (!protoGeo.computeBoundsTree) {
  protoGeo.computeBoundsTree = computeBoundsTree;
  protoGeo.disposeBoundsTree = disposeBoundsTree;
  THREE.Mesh.prototype.raycast = acceleratedRaycast;
}

export interface ColliderBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  material: SurfaceMaterial;
  bulletPassable?: boolean;
}

export interface RampCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  yStart: number;
  yEnd: number;
  axis: 'x' | 'z'; // direction going from min -> max
  material: SurfaceMaterial;
}

export interface LightZone {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  indoor: boolean;
  brightness: number; // 0.25 (pitch dark bunker) -> 1.35 (sunlit yard)
}

export interface RayHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  distance: number;
  material: SurfaceMaterial;
  object: THREE.Object3D;
}

export class PhysicsWorld {
  public colliders: ColliderBox[] = [];
  public ramps: RampCollider[] = [];
  public lightZones: LightZone[] = [];
  public raycastMeshes: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();
  private tmpNormalMatrix = new THREE.Matrix3();

  constructor() {
    (this.raycaster as any).firstHitOnly = true;
  }

  clear(): void {
    this.colliders = [];
    this.ramps = [];
    this.lightZones = [];
    this.raycastMeshes = [];
  }

  addBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    material: SurfaceMaterial = 'concrete'
  ): ColliderBox {
    const box: ColliderBox = {
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minY: cy - h / 2,
      maxY: cy + h / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      material,
    };
    this.colliders.push(box);
    return box;
  }

  addRamp(ramp: RampCollider): void {
    this.ramps.push(ramp);
  }

  addLightZone(zone: LightZone): void {
    this.lightZones.push(zone);
  }

  registerMesh(mesh: THREE.Mesh, material: SurfaceMaterial = 'concrete', buildBvh = true): void {
    mesh.userData.surfaceMaterial = material;
    const posAttr = (mesh.geometry as any)?.attributes?.position;
    if (buildBvh && mesh.geometry && posAttr && posAttr.count > 72) {
      const geo = mesh.geometry as THREE.BufferGeometry & { computeBoundsTree?: () => void };
      if (geo.computeBoundsTree && !(geo as any).boundsTree) {
        try {
          geo.computeBoundsTree();
        } catch {
          // ignore if incompatible geometry
        }
      }
    }
    this.raycastMeshes.push(mesh);
  }

  sampleZone(pos: THREE.Vector3, defaultBrightness = 0.9): { indoor: boolean; brightness: number } {
    for (let i = this.lightZones.length - 1; i >= 0; i--) {
      const z = this.lightZones[i];
      if (
        pos.x >= z.minX && pos.x <= z.maxX &&
        pos.y >= z.minY && pos.y <= z.maxY &&
        pos.z >= z.minZ && pos.z <= z.maxZ
      ) {
        return { indoor: z.indoor, brightness: z.brightness };
      }
    }
    return { indoor: false, brightness: defaultBrightness };
  }

  getSurfaceBelow(pos: THREE.Vector3): SurfaceMaterial {
    let bestY = -Infinity;
    let mat: SurfaceMaterial = 'concrete';
    for (const c of this.colliders) {
      if (pos.x >= c.minX && pos.x <= c.maxX && pos.z >= c.minZ && pos.z <= c.maxZ) {
        if (c.maxY <= pos.y + 0.25 && c.maxY > bestY) {
          bestY = c.maxY;
          mat = c.material;
        }
      }
    }
    for (const r of this.ramps) {
      if (pos.x >= r.minX && pos.x <= r.maxX && pos.z >= r.minZ && pos.z <= r.maxZ) {
        const t = r.axis === 'x'
          ? (pos.x - r.minX) / Math.max(0.01, r.maxX - r.minX)
          : (pos.z - r.minZ) / Math.max(0.01, r.maxZ - r.minZ);
        const ry = r.yStart + (r.yEnd - r.yStart) * Math.max(0, Math.min(1, t));
        if (ry <= pos.y + 0.25 && ry > bestY) {
          bestY = ry;
          mat = r.material;
        }
      }
    }
    return mat;
  }

  canStandUp(feetPos: THREE.Vector3, radius: number, standHeight: number): boolean {
    const minY = feetPos.y + 0.2;
    const maxY = feetPos.y + standHeight;
    for (const c of this.colliders) {
      if (
        feetPos.x + radius > c.minX &&
        feetPos.x - radius < c.maxX &&
        feetPos.z + radius > c.minZ &&
        feetPos.z - radius < c.maxZ &&
        maxY > c.minY &&
        minY < c.maxY
      ) {
        return false;
      }
    }
    return true;
  }

  moveCapsule(
    feetPos: THREE.Vector3,
    vel: THREE.Vector3,
    radius: number,
    height: number,
    dt: number,
    gravity = 22.0
  ): { onGround: boolean } {
    const safeDt = Math.min(dt, 0.05);
    vel.y -= gravity * safeDt;

    // Horizontal motion separated for clean sliding
    feetPos.x += vel.x * safeDt;
    this.resolveHorizontal(feetPos, radius, height, true);

    feetPos.z += vel.z * safeDt;
    this.resolveHorizontal(feetPos, radius, height, false);

    // Vertical motion
    feetPos.y += vel.y * safeDt;
    let onGround = false;

    // Ramp snap
    for (const r of this.ramps) {
      if (
        feetPos.x + radius * 0.4 >= r.minX &&
        feetPos.x - radius * 0.4 <= r.maxX &&
        feetPos.z + radius * 0.4 >= r.minZ &&
        feetPos.z - radius * 0.4 <= r.maxZ
      ) {
        const t = r.axis === 'x'
          ? (feetPos.x - r.minX) / Math.max(0.01, r.maxX - r.minX)
          : (feetPos.z - r.minZ) / Math.max(0.01, r.maxZ - r.minZ);
        const clampedT = Math.max(0, Math.min(1, t));
        const ry = r.yStart + (r.yEnd - r.yStart) * clampedT;
        if (feetPos.y <= ry + 0.35 && feetPos.y >= ry - 0.8 && vel.y <= 1.2) {
          feetPos.y = ry;
          vel.y = 0;
          onGround = true;
        }
      }
    }

    // Box floor / ceiling resolution
    for (const c of this.colliders) {
      if (
        feetPos.x + radius > c.minX &&
        feetPos.x - radius < c.maxX &&
        feetPos.z + radius > c.minZ &&
        feetPos.z - radius < c.maxZ
      ) {
        // Landing on top
        if (feetPos.y <= c.maxY && feetPos.y >= c.maxY - 0.72 && vel.y <= 0 && c.maxY - c.minY > 0.04) {
          feetPos.y = c.maxY;
          vel.y = 0;
          onGround = true;
        } else if (feetPos.y + height > c.minY && feetPos.y < c.minY && vel.y > 0) {
          // Hitting ceiling
          feetPos.y = c.minY - height;
          vel.y = 0;
        }
      }
    }

    // Safety floor clamp
    if (feetPos.y < -12) {
      feetPos.set(0, 1.0, 0);
      vel.set(0, 0, 0);
      onGround = true;
    }

    return { onGround };
  }

  private resolveHorizontal(
    feetPos: THREE.Vector3,
    radius: number,
    height: number,
    isX: boolean
  ): void {
    const stepUp = 0.42;
    for (let iter = 0; iter < 2; iter++) {
      for (const c of this.colliders) {
        if (feetPos.y + height <= c.minY + 0.02 || feetPos.y >= c.maxY - 0.02) continue;

        if (
          feetPos.x + radius > c.minX &&
          feetPos.x - radius < c.maxX &&
          feetPos.z + radius > c.minZ &&
          feetPos.z - radius < c.maxZ
        ) {
          // Allow auto step-up onto low curbs/steps
          if (c.maxY - feetPos.y <= stepUp && c.maxY > feetPos.y) {
            feetPos.y = c.maxY;
            continue;
          }

          if (isX) {
            const pushLeft = feetPos.x + radius - c.minX;
            const pushRight = c.maxX - (feetPos.x - radius);
            if (pushLeft < pushRight) feetPos.x -= pushLeft;
            else feetPos.x += pushRight;
          } else {
            const pushFront = feetPos.z + radius - c.minZ;
            const pushBack = c.maxZ - (feetPos.z - radius);
            if (pushFront < pushBack) feetPos.z -= pushFront;
            else feetPos.z += pushBack;
          }
        }
      }
    }
  }

  raycastWorld(origin: THREE.Vector3, dir: THREE.Vector3, maxDist = 200): RayHit | null {
    this.raycaster.set(origin, dir);
    this.raycaster.near = 0.02;
    this.raycaster.far = maxDist;
    const hits = this.raycaster.intersectObjects(this.raycastMeshes, false);
    if (hits.length === 0) return null;
    const h = hits[0];
    const normal = new THREE.Vector3(0, 1, 0);
    if (h.face) {
      this.tmpNormalMatrix.getNormalMatrix(h.object.matrixWorld);
      normal.copy(h.face.normal).applyMatrix3(this.tmpNormalMatrix).normalize();
    }
    return {
      point: h.point.clone(),
      normal,
      distance: h.distance,
      material: (h.object.userData?.surfaceMaterial as SurfaceMaterial) ?? 'concrete',
      object: h.object,
    };
  }

  private rayBlockedByAABB(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const invX = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
    const invY = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
    const invZ = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (c.bulletPassable) continue;
      let t1 = (c.minX - a.x) * invX;
      let t2 = (c.maxX - a.x) * invX;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      let tmin = t1;
      let tmax = t2;

      t1 = (c.minY - a.y) * invY;
      t2 = (c.maxY - a.y) * invY;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmax || tmin > t2) continue;
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;

      t1 = (c.minZ - a.z) * invZ;
      t2 = (c.maxZ - a.z) * invZ;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmax || tmin > t2) continue;
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;

      if (tmax >= 0.02 && tmin <= 0.98) {
        return true;
      }
    }
    return false;
  }

  hasLineOfSight(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dir = new THREE.Vector3().subVectors(b, a);
    const dist = dir.length();
    if (dist < 0.05) return true;
    // Fast analytical AABB check eliminates ~95% of triangle raycasts!
    if (this.rayBlockedByAABB(a, b)) return false;
    dir.multiplyScalar(1 / dist);
    const hit = this.raycastWorld(a, dir, dist - 0.12);
    return hit === null;
  }

  checkLeanOffset(eyePos: THREE.Vector3, sideDir: THREE.Vector3, maxDist: number): number {
    const hit = this.raycastWorld(eyePos, sideDir, maxDist + 0.22);
    if (!hit) return maxDist;
    return Math.max(0, hit.distance - 0.22);
  }
}
