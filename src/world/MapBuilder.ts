import * as THREE from 'three';
import { PBRTextureSet, TextureLibrary, cloneTexRepeat, makeRepeatedStandardMaterial } from '../graphics/ProceduralTextures';
import { PhysicsWorld } from './PhysicsWorld';
import { NavGraph } from './NavGraph';
import { EnvMood } from '../graphics/EnvironmentBuilder';
import { SurfaceMaterial } from '../types/game';
import { AssetManager } from '../assets/AssetManager';
import { applyMaterialUnify, unifyObjectMaterials } from '../graphics/MaterialUnify';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

export interface ExplosiveBarrel {
  id: string;
  mesh: THREE.Group;
  pos: THREE.Vector3;
  hp: number;
  exploded: boolean;
  ignitedTimer: number;
}

export interface FlickerLight {
  light: THREE.PointLight;
  baseIntensity: number;
  bulbMat?: THREE.MeshBasicMaterial;
  baseBulbColor?: THREE.Color;
  phase: number;
  flickerSpeed: number;
  blackoutDim: boolean;
}

export interface SteelTarget {
  id: string;
  pivot: THREE.Group;
  distanceLabel: string;
  hitTimer: number;
  movingBaseX?: number;
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
}

export interface BuiltMap {
  id: string;
  name: string;
  mood: EnvMood;
  group: THREE.Group;
  alphaSpawns: THREE.Vector3[];
  syndicateSpawns: THREE.Vector3[];
  zombieSpawns: THREE.Vector3[];
  ffaSpawns: THREE.Vector3[];
  supplyCratePos: THREE.Vector3;
  barrels: ExplosiveBarrel[];
  flickerLights: FlickerLight[];
  sunLight: THREE.DirectionalLight | null;
  hemiLight: THREE.HemisphereLight;
  rainSystem: THREE.LineSegments | null;
  dustSystem: THREE.Points | null;
  steelTargets: SteelTarget[];
  smokePlumes?: Array<{ sprite: THREE.Sprite; tex: THREE.Texture; phase: number; speed: number }>;
  defaultBrightness: number;
  hasRain: boolean;
  nav: NavGraph;
}

export class MapBuilder {
  public readonly group = new THREE.Group();
  public readonly physics: PhysicsWorld;
  public readonly textures: TextureLibrary;
  public readonly barrels: ExplosiveBarrel[] = [];
  public readonly flickerLights: FlickerLight[] = [];
  public readonly steelTargets: SteelTarget[] = [];
  public readonly smokePlumes: Array<{ sprite: THREE.Sprite; tex: THREE.Texture; phase: number; speed: number }> = [];
  private barrelCounter = 0;

  constructor(physics: PhysicsWorld, textures: TextureLibrary) {
    this.physics = physics;
    this.textures = textures;
  }

  private getMat(
    set: PBRTextureSet,
    uTile: number,
    vTile: number,
    metalness = 0.08,
    roughnessScale = 1.0,
    colorHex = 0xffffff
  ): THREE.MeshStandardMaterial {
    return makeRepeatedStandardMaterial(set, Math.max(0.25, uTile), Math.max(0.25, vTile), {
      metalness,
      roughness: roughnessScale,
      color: colorHex,
    });
  }

  addBox(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    set: PBRTextureSet,
    surface: SurfaceMaterial = 'concrete',
    opts: {
      tileSize?: number;
      metalness?: number;
      roughness?: number;
      color?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
      collide?: boolean;
    } = {}
  ): THREE.Mesh {
    const tile = opts.tileSize ?? 3.6;
    const mat = this.getMat(
      set,
      Math.max(w, d) / tile,
      h / tile < 0.25 ? Math.min(w, d) / tile : h / tile,
      opts.metalness ?? (surface === 'metal' ? 0.68 : 0.06),
      opts.roughness ?? 1.0,
      opts.color ?? 0xffffff
    );
    const geo = new THREE.BoxGeometry(w, h, d);
    if (geo.attributes.uv) geo.setAttribute('uv1', geo.attributes.uv); // enable Poly Haven aoMap!
    applyMaterialUnify(mat, 'level');
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    this.group.add(mesh);

    if (opts.collide !== false) {
      this.physics.addBox(x, y, z, w, h, d, surface);
    }
    this.physics.registerMesh(mesh, surface);
    return mesh;
  }

  addFloor(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    set: PBRTextureSet,
    surface: SurfaceMaterial = 'concrete',
    tileSize = 4.5,
    thickness = 0.4,
    _wetClearcoat = false,
    colorHex = 0xffffff
  ): THREE.Mesh {
    const rx = Math.max(1, w / tileSize);
    const ry = Math.max(1, d / tileSize);
    // Standard PBR driven by real Poly Haven roughnessMap + aoMap (kills milky white ice & saves ~18 FPS!)
    const mat = this.getMat(set, rx, ry, surface === 'metal' ? 0.65 : 0.04, 0.92, colorHex);
    const geo = new THREE.BoxGeometry(w, thickness, d);
    if (geo.attributes.uv) geo.setAttribute('uv1', geo.attributes.uv);
    applyMaterialUnify(mat, surface === 'metal' ? 'level' : 'ground');
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y - thickness / 2, z);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.physics.addBox(x, y - thickness / 2, z, w, thickness, d, surface);
    this.physics.registerMesh(mesh, surface);
    return mesh;
  }

  addWallWithDoor(
    x: number,
    yBase: number,
    z: number,
    length: number,
    height: number,
    thickness: number,
    axis: 'x' | 'z',
    doorOffset: number,
    doorWidth: number,
    doorHeight: number,
    set: PBRTextureSet,
    surface: SurfaceMaterial = 'concrete',
    tileSize = 3.6,
    colorHex = 0xffffff
  ): void {
    const leftLen = (length / 2 + doorOffset) - doorWidth / 2;
    const rightLen = length - leftLen - doorWidth;
    const lintelH = height - doorHeight;

    const place = (localOffset: number, segY: number, segLen: number, segH: number) => {
      if (segLen <= 0.05 || segH <= 0.05) return;
      if (axis === 'x') {
        this.addBox(x + localOffset, yBase + segY, z, segLen, segH, thickness, set, surface, { tileSize, color: colorHex });
      } else {
        this.addBox(x, yBase + segY, z + localOffset, thickness, segH, segLen, set, surface, { tileSize, color: colorHex });
      }
    };

    place(-length / 2 + leftLen / 2, height / 2, leftLen, height);
    place(length / 2 - rightLen / 2, height / 2, rightLen, height);
    place(doorOffset, doorHeight + lintelH / 2, doorWidth, lintelH);

    // Steel door frame trim for architectural realism
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, metalness: 0.72, roughness: 0.42 });
    const fGeo = axis === 'x'
      ? new THREE.BoxGeometry(0.1, doorHeight, thickness + 0.08)
      : new THREE.BoxGeometry(thickness + 0.08, doorHeight, 0.1);
    for (const s of [-1, 1]) {
      const f = new THREE.Mesh(fGeo, frameMat);
      if (axis === 'x') f.position.set(x + doorOffset + s * (doorWidth / 2), yBase + doorHeight / 2, z);
      else f.position.set(x, yBase + doorHeight / 2, z + doorOffset + s * (doorWidth / 2));
      f.castShadow = true;
      f.receiveShadow = true;
      this.group.add(f);
    }
  }

  addWallWithWindow(
    x: number,
    yBase: number,
    z: number,
    length: number,
    height: number,
    thickness: number,
    axis: 'x' | 'z',
    winOffset: number,
    winWidth: number,
    sillHeight: number,
    winHeight: number,
    set: PBRTextureSet,
    surface: SurfaceMaterial = 'concrete',
    colorHex = 0xffffff
  ): void {
    const leftLen = (length / 2 + winOffset) - winWidth / 2;
    const rightLen = length - leftLen - winWidth;
    const topH = height - sillHeight - winHeight;

    const place = (localOffset: number, segY: number, segLen: number, segH: number) => {
      if (segLen <= 0.05 || segH <= 0.05) return;
      if (axis === 'x') {
        this.addBox(x + localOffset, yBase + segY, z, segLen, segH, thickness, set, surface, { color: colorHex });
      } else {
        this.addBox(x, yBase + segY, z + localOffset, thickness, segH, segLen, set, surface, { color: colorHex });
      }
    };

    place(-length / 2 + leftLen / 2, height / 2, leftLen, height);
    place(length / 2 - rightLen / 2, height / 2, rightLen, height);
    place(winOffset, sillHeight / 2, winWidth, sillHeight);
    place(winOffset, sillHeight + winHeight + topH / 2, winWidth, topH);
  }

  addRamp(
    cx: number,
    yStart: number,
    yEnd: number,
    cz: number,
    width: number,
    length: number,
    axis: 'x' | 'z',
    set: PBRTextureSet,
    surface: SurfaceMaterial = 'metal'
  ): void {
    const dy = yEnd - yStart;
    const hyp = Math.hypot(length, dy);
    const angle = Math.atan2(dy, length);
    const thickness = 0.24;
    const isMetal = surface === 'metal';

    // Real PBR-textured ramp deck (normal/roughness/AO — never a flat untextured grey slab!)
    const deckMat = this.getMat(
      set,
      Math.max(1.2, width / 1.8),
      Math.max(2.0, hyp / 2.2),
      isMetal ? 0.42 : 0.08,
      isMetal ? 0.68 : 0.90,
      isMetal ? 0x8e959c : 0xa4a6a8
    );
    applyMaterialUnify(deckMat, 'level');

    const geo = axis === 'x'
      ? new THREE.BoxGeometry(hyp, thickness, width)
      : new THREE.BoxGeometry(width, thickness, hyp);
    const mesh = new THREE.Mesh(geo, deckMat);
    const midY = (yStart + yEnd) / 2;
    mesh.position.set(cx, midY - thickness / 2, cz);
    if (axis === 'x') mesh.rotation.z = angle;
    else mesh.rotation.x = -angle;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.physics.registerMesh(mesh, surface);

    this.physics.addRamp({
      minX: cx - (axis === 'x' ? length / 2 : width / 2),
      maxX: cx + (axis === 'x' ? length / 2 : width / 2),
      minZ: cz - (axis === 'z' ? length / 2 : width / 2),
      maxZ: cz + (axis === 'z' ? length / 2 : width / 2),
      yStart,
      yEnd,
      axis,
      material: surface,
    });

    // Weathered industrial steel materials for stringers, tread ribs, posts & handrails
    const steelMat = this.getMat(this.textures.rustedSteel, 0.5, Math.max(1.5, hyp / 2.2), 0.55, 0.66, 0x62686e);
    applyMaterialUnify(steelMat, 'level');
    const railMat = this.getMat(this.textures.rustedSteel, 0.3, Math.max(1.5, hyp / 2.5), 0.62, 0.58, 0x484e54);
    applyMaterialUnify(railMat, 'level');
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x9b792a, metalness: 0.25, roughness: 0.72 });

    // 1. Structural steel side stringer beams + yellow industrial edge warning strip
    for (const side of [-1, 1]) {
      const sOff = side * (width / 2 + 0.04);
      const stringerGeo = axis === 'x'
        ? new THREE.BoxGeometry(hyp + 0.08, 0.34, 0.12)
        : new THREE.BoxGeometry(0.12, 0.34, hyp + 0.08);
      const stringer = new THREE.Mesh(stringerGeo, steelMat);
      if (axis === 'x') {
        stringer.position.set(cx, midY - 0.12, cz + sOff);
        stringer.rotation.z = angle;
      } else {
        stringer.position.set(cx + sOff, midY - 0.12, cz);
        stringer.rotation.x = -angle;
      }
      stringer.castShadow = true;
      stringer.receiveShadow = true;
      this.group.add(stringer);

      // Subtle weathered hazard edge stripe along the deck lip
      if (isMetal) {
        const stripeGeo = axis === 'x'
          ? new THREE.BoxGeometry(hyp - 0.05, 0.02, 0.07)
          : new THREE.BoxGeometry(0.07, 0.02, hyp - 0.05);
        const stripe = new THREE.Mesh(stripeGeo, trimMat);
        const lipOff = side * (width / 2 - 0.06);
        if (axis === 'x') {
          stripe.position.set(cx, midY + 0.008, cz + lipOff);
          stripe.rotation.z = angle;
        } else {
          stripe.position.set(cx + lipOff, midY + 0.008, cz);
          stripe.rotation.x = -angle;
        }
        stripe.receiveShadow = true;
        this.group.add(stripe);
      }
    }

    // 2. Non-slip steel traction cleats across metal ramps (visual detail flush on top surface)
    if (isMetal) {
      const cleatCount = Math.max(4, Math.floor(length / 0.62));
      const cleatGeo = axis === 'x'
        ? new THREE.BoxGeometry(0.055, 0.018, width - 0.24)
        : new THREE.BoxGeometry(width - 0.24, 0.018, 0.055);
      for (let i = 1; i < cleatCount; i++) {
        const frac = i / cleatCount;
        const along = -length / 2 + frac * length;
        const yAt = yStart + dy * frac;
        const cleat = new THREE.Mesh(cleatGeo, railMat);
        if (axis === 'x') {
          cleat.position.set(cx + along, yAt + 0.006, cz);
          cleat.rotation.z = angle;
        } else {
          cleat.position.set(cx, yAt + 0.006, cz + along);
          cleat.rotation.x = -angle;
        }
        cleat.receiveShadow = true;
        this.group.add(cleat);
      }
    }

    // 3. Complete industrial guardrails: top rail + mid rail + vertical posts anchored into the stringers
    const postCount = Math.max(4, Math.round(length / 1.45));
    const postGeo = new THREE.BoxGeometry(0.055, 0.98, 0.055);
    for (const side of [-1, 1]) {
      const rOff = side * (width / 2 + 0.02);
      for (const railH of [0.94, 0.48]) {
        const rSize = railH > 0.7 ? 0.065 : 0.045;
        const rGeo = axis === 'x'
          ? new THREE.BoxGeometry(hyp, rSize, rSize)
          : new THREE.BoxGeometry(rSize, rSize, hyp);
        const rail = new THREE.Mesh(rGeo, railMat);
        if (axis === 'x') {
          rail.position.set(cx, midY + railH, cz + rOff);
          rail.rotation.z = angle;
        } else {
          rail.position.set(cx + rOff, midY + railH, cz);
          rail.rotation.x = -angle;
        }
        rail.castShadow = true;
        this.group.add(rail);
      }
      // Vertical stanchion posts connecting handrail directly into ramp deck/stringer
      for (let i = 0; i <= postCount; i++) {
        const frac = i / postCount;
        const along = -length / 2 + frac * length;
        const yAt = yStart + dy * frac;
        const post = new THREE.Mesh(postGeo, railMat);
        if (axis === 'x') {
          post.position.set(cx + along, yAt + 0.47, cz + rOff);
        } else {
          post.position.set(cx + rOff, yAt + 0.47, cz + along);
        }
        post.castShadow = true;
        this.group.add(post);
      }
    }

    // 4. Grounded vertical steel support columns underneath the elevated half of the ramp
    const highY = Math.max(yStart, yEnd);
    if (highY > 1.2) {
      const supportFracs = yStart > yEnd ? [0.14, 0.46] : [0.54, 0.86];
      for (const frac of supportFracs) {
        const along = -length / 2 + frac * length;
        const yAt = yStart + dy * frac - thickness;
        if (yAt < 0.5) continue;
        const colGeo = new THREE.BoxGeometry(0.18, yAt, 0.18);
        for (const side of [-1, 1]) {
          const cOff = side * (width / 2 - 0.12);
          const col = new THREE.Mesh(colGeo, steelMat);
          if (axis === 'x') col.position.set(cx + along, yAt / 2, cz + cOff);
          else col.position.set(cx + cOff, yAt / 2, cz + along);
          col.castShadow = true;
          col.receiveShadow = true;
          this.group.add(col);
        }
      }
    }

    // 5. Flush steel entry threshold plate at ground end
    const lowAlong = yStart < yEnd ? -length / 2 - 0.12 : length / 2 + 0.12;
    const lowY = Math.min(yStart, yEnd);
    const plateGeo = axis === 'x'
      ? new THREE.BoxGeometry(0.32, 0.025, width + 0.12)
      : new THREE.BoxGeometry(width + 0.12, 0.025, 0.32);
    const plate = new THREE.Mesh(plateGeo, steelMat);
    if (axis === 'x') plate.position.set(cx + lowAlong, lowY + 0.012, cz);
    else plate.position.set(cx, lowY + 0.012, cz + lowAlong);
    plate.receiveShadow = true;
    this.group.add(plate);
  }

  addShippingContainer(
    x: number,
    yBase: number,
    z: number,
    variant: 'blue' | 'red' | 'olive',
    rotY = 0
  ): void {
    const len = 6.2;
    const h = 2.6;
    const w = 2.45;
    const tint = variant === 'blue' ? 0x32475c : variant === 'red' ? 0x6e3129 : 0x46523d;
    // Use desaturated roughness/AO + crisp corrugated normalMap (NO orange rust diffuse tinting blue into green!)
    const isZ = Math.abs(rotY) < 0.1 || Math.abs(Math.abs(rotY) - Math.PI) < 0.1;
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    if (!isZ) g.rotation.y = Math.PI / 2;

    const bodyMat = new THREE.MeshStandardMaterial({
      color: tint,
      map: this.textures.concreteFloor?.map ? cloneTexRepeat(this.textures.concreteFloor.map, 2.2, 1.0) : undefined,
      roughnessMap: this.textures.rustedSteel?.roughnessMap ? cloneTexRepeat(this.textures.rustedSteel.roughnessMap, 2.8, 1.2) : undefined,
      normalMap: this.textures.corrugated?.normalMap ? cloneTexRepeat(this.textures.corrugated.normalMap, 4.5, 1.0) : undefined,
      normalScale: new THREE.Vector2(1.25, 1.25),
      metalness: 0.34,
      roughness: 0.68,
    });
    applyMaterialUnify(bodyMat, 'level');
    const bodyGeo = new THREE.BoxGeometry(w, h, len);
    if (bodyGeo.attributes.uv) bodyGeo.setAttribute('uv1', bodyGeo.attributes.uv);
    const body = new THREE.Mesh(bodyGeo, bodyMat);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    this.physics.registerMesh(body, 'metal');

    // Steel perimeter corner posts & rails (breaks flat box silhouette!)
    const railMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, metalness: 0.75, roughness: 0.48 });
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, h + 0.04, 0.14), railMat);
        post.position.set(sx * (w / 2 - 0.04), h / 2, sz * (len / 2 - 0.04));
        g.add(post);
      }
      // Door vertical locking bars on +Z end
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, h - 0.3, 6), railMat);
      bar.position.set(sx * 0.48, h / 2, len / 2 + 0.04);
      g.add(bar);
    }

    this.group.add(g);
    this.physics.addBox(x, yBase + h / 2, z, isZ ? w : len, h, isZ ? len : w, 'metal');
  }

  addProp(
    slug: string,
    x: number,
    yBase: number,
    z: number,
    rotY = 0,
    scale = 1.0,
    collide = false,
    surface: SurfaceMaterial = 'concrete'
  ): THREE.Group | null {
    const clone = AssetManager.get().cloneProp(slug);
    if (!clone) return null;
    // Performance: disable shadow casting only on tiny flat clutter props (keep grounded shadows on tyres/cans/boxes/barrels!)
    const noShadow =
      slug === 'trashbag' || slug === 'ammo_box' || slug === 'cement_bag' ||
      slug === 'medical_box' || slug === 'power_box_01' ||
      slug === 'mounted_fluorescent_lights' || slug === 'caged_hanging_light' ||
      slug === 'modular_chainlink_fence' || slug === 'flood_lights' ||
      slug === 'water_manhole_cover';
    if (noShadow) {
      clone.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = false; });
    }
    clone.scale.setScalar(scale);
    clone.rotation.y = rotY;
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const center = new THREE.Vector3();
    box.getCenter(center);
    clone.position.set(x - center.x, yBase - box.min.y, z - center.z);
    unifyObjectMaterials(clone, 'prop');
    this.group.add(clone);

    if (collide) {
      const sz = new THREE.Vector3();
      box.getSize(sz);
      this.physics.addBox(x, yBase + sz.y / 2, z, Math.max(0.25, sz.x * 0.9), Math.max(0.25, sz.y * 0.95), Math.max(0.25, sz.z * 0.9), surface);
      clone.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          this.physics.registerMesh(o as THREE.Mesh, surface);
        }
      });
    }
    return clone;
  }

  addPropParts(
    slug: string,
    namePatterns: RegExp[],
    x: number,
    yBase: number,
    z: number,
    rotY = 0,
    scale = 1.0,
    collide = false,
    surface: SurfaceMaterial = 'concrete',
    bulletPassable = false
  ): THREE.Group | null {
    const clone = AssetManager.get().clonePropParts(slug, namePatterns);
    if (!clone) return null;
    clone.scale.setScalar(scale);
    clone.rotation.y = rotY;
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const center = new THREE.Vector3();
    box.getCenter(center);
    clone.position.set(x - center.x, yBase - box.min.y, z - center.z);
    unifyObjectMaterials(clone, 'prop');
    this.group.add(clone);

    if (collide) {
      const sz = new THREE.Vector3();
      box.getSize(sz);
      const col = this.physics.addBox(
        x,
        yBase + sz.y / 2,
        z,
        Math.max(0.25, sz.x * 0.92),
        Math.max(0.25, sz.y * 0.95),
        Math.max(0.25, sz.z * 0.92),
        surface
      );
      if (bulletPassable) col.bulletPassable = true;
      else {
        clone.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) this.physics.registerMesh(o as THREE.Mesh, surface);
        });
      }
    }
    return clone;
  }

  /** Clean straight chain-link fence run using ONLY the panel & post meshes (zero catalog clutter!). */
  addCleanChainlinkFence(
    x: number,
    yBase: number,
    z: number,
    panels = 3,
    rotY = 0,
    collide = true
  ): THREE.Group {
    const fence = new THREE.Group();
    fence.position.set(x, yBase, z);
    fence.rotation.y = rotY;
    const panelW = 2.02;
    const panelH = 2.15;
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b4148, metalness: 0.72, roughness: 0.48 });

    // Generate crisp alpha-tested diamond chain-link wire texture once
    const wc = document.createElement('canvas');
    wc.width = 64;
    wc.height = 64;
    const wctx = wc.getContext('2d')!;
    wctx.clearRect(0, 0, 64, 64);
    wctx.strokeStyle = 'rgba(130, 140, 150, 0.92)';
    wctx.lineWidth = 3;
    wctx.beginPath();
    wctx.moveTo(0, 32); wctx.lineTo(32, 0); wctx.lineTo(64, 32); wctx.lineTo(32, 64); wctx.closePath();
    wctx.moveTo(0, 0); wctx.lineTo(64, 64);
    wctx.moveTo(64, 0); wctx.lineTo(0, 64);
    wctx.stroke();
    const wireTex = new THREE.CanvasTexture(wc);
    wireTex.wrapS = THREE.RepeatWrapping;
    wireTex.wrapT = THREE.RepeatWrapping;
    wireTex.repeat.set(panelW * 5.5, panelH * 5.5);
    wireTex.colorSpace = THREE.SRGBColorSpace;
    const meshMat = new THREE.MeshStandardMaterial({
      map: wireTex,
      alphaTest: 0.35,
      transparent: false,
      side: THREE.DoubleSide,
      metalness: 0.65,
      roughness: 0.45,
    });

    const totalW = panels * panelW;
    for (let i = 0; i <= panels; i++) {
      const px = -totalW / 2 + i * panelW;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.038, panelH + 0.08, 8), frameMat);
      post.position.set(px, (panelH + 0.08) / 2, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      fence.add(post);
      if (i < panels) {
        const cx = px + panelW / 2;
        const wire = new THREE.Mesh(new THREE.PlaneGeometry(panelW - 0.04, panelH - 0.08), meshMat);
        wire.position.set(cx, panelH / 2, 0);
        fence.add(wire);
        const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, panelW, 6), frameMat);
        topBar.rotation.z = Math.PI / 2;
        topBar.position.set(cx, panelH, 0);
        fence.add(topBar);
        const botBar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, panelW, 6), frameMat);
        botBar.rotation.z = Math.PI / 2;
        botBar.position.set(cx, 0.08, 0);
        fence.add(botBar);
      }
    }
    this.group.add(fence);

    if (collide) {
      const isAlongX = Math.abs(Math.cos(rotY)) >= Math.abs(Math.sin(rotY));
      const col = this.physics.addBox(
        x,
        yBase + panelH / 2,
        z,
        isAlongX ? totalW : 0.16,
        panelH,
        isAlongX ? 0.16 : totalW,
        'metal'
      );
      col.bulletPassable = true;
    }
    return fence;
  }

  /** Clean vertical steel industrial pipe run with flanges & shutoff valve (never blocks doorways!). */
  addCleanPipeRun(x: number, yBase: number, z: number, height = 6.2, rotY = 0): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    g.rotation.y = rotY;
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0x565c62, metalness: 0.72, roughness: 0.48 });
    const flangeMat = new THREE.MeshStandardMaterial({ color: 0x2c3036, metalness: 0.78, roughness: 0.42 });
    for (const [px, r] of [[-0.14, 0.075], [0.10, 0.055]] as Array<[number, number]>) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(r, r, height, 10), pipeMat);
      pipe.position.set(px, height / 2, 0);
      pipe.castShadow = true;
      g.add(pipe);
      for (let fy = 1.2; fy < height; fy += 2.2) {
        const fl = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.48, r * 1.48, 0.08, 10), flangeMat);
        fl.position.set(px, fy, 0);
        g.add(fl);
      }
    }
    const valve = new THREE.Mesh(
      new THREE.TorusGeometry(0.11, 0.018, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x8a2c22, roughness: 0.65, metalness: 0.35 })
    );
    valve.position.set(-0.14, 1.45, 0.14);
    g.add(valve);
    this.group.add(g);
    this.physics.addBox(x, yBase + Math.min(2.6, height) / 2, z, 0.55, Math.min(2.6, height), 0.35, 'metal');
    return g;
  }

  /** Clean single-run galvanized rectangular HVAC duct (no Blender kitbash catalog sheet!). */
  addCleanAirduct(x: number, yBase: number, z: number, length = 7.5, width = 0.85, height = 0.48, rotY = 0): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    g.rotation.y = rotY;
    const ductMat = new THREE.MeshStandardMaterial({ color: 0x5c636a, metalness: 0.72, roughness: 0.46 });
    const seamMat = new THREE.MeshStandardMaterial({ color: 0x363b42, metalness: 0.80, roughness: 0.40 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(width, height, length), ductMat);
    body.position.set(0, height / 2, 0);
    body.receiveShadow = true;
    g.add(body);
    const seams = Math.max(2, Math.floor(length / 2.4));
    for (let i = 0; i <= seams; i++) {
      const sz = -length / 2 + (i / seams) * length;
      const flange = new THREE.Mesh(new THREE.BoxGeometry(width + 0.07, height + 0.07, 0.06), seamMat);
      flange.position.set(0, height / 2, sz);
      g.add(flange);
    }
    this.group.add(g);
    return g;
  }

  /** Grounded steel utility pole with crossarm & solid collision box. */
  addUtilityPole(x: number, yBase: number, z: number, height = 5.4, withLamp = false, lampDirX = 0): THREE.Group {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a2e33, metalness: 0.72, roughness: 0.62 });
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.125, height, 10), poleMat);
    pole.position.y = height / 2;
    pole.castShadow = true;
    pole.receiveShadow = true;
    g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 0.08), poleMat);
    arm.position.y = height - 0.25;
    g.add(arm);
    if (withLamp) {
      const reach = lampDirX === 0 ? 0.65 : Math.sign(lampDirX) * 0.75;
      const boom = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(reach) + 0.1, 0.06, 0.06), poleMat);
      boom.position.set(reach / 2, height - 0.08, 0);
      g.add(boom);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.10, 0.22), poleMat);
      hood.position.set(reach, height - 0.14, 0);
      g.add(hood);
    }
    this.group.add(g);
    this.physics.addBox(x, yBase + height / 2, z, 0.34, height, 0.34, 'metal');
    this.physics.registerMesh(pole, 'metal');
    return g;
  }

  addCable(start: [number, number, number], end: [number, number, number], sag = 0.65): void {
    const s = new THREE.Vector3(...start);
    const e = new THREE.Vector3(...end);
    const mid = s.clone().lerp(e, 0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(s, mid, e);
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 14, 0.022, 6, false),
      new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.72, metalness: 0.3 })
    );
    mesh.castShadow = true;
    this.group.add(mesh);
  }

  addSandbagWall(x: number, yBase: number, z: number, length: number, axis: 'x' | 'z'): void {
    // Use real photo-scanned Poly Haven concrete Jersey road barriers for authentic tactical cover!
    const count = Math.max(1, Math.round(length / 1.6));
    const step = length / count;
    const slug = count % 2 === 0 ? 'concrete_road_barrier_02' : 'concrete_road_barrier';
    for (let i = 0; i < count; i++) {
      const off = -length / 2 + step * (i + 0.5);
      const bx = axis === 'x' ? x + off : x;
      const bz = axis === 'z' ? z + off : z;
      const rot = axis === 'x' ? 0 : Math.PI / 2;
      const placed = this.addProp(slug, bx, yBase, bz, rot, 1.0, false, 'concrete');
      if (!placed) {
        const mat = this.getMat(this.textures.concreteWall, 1.2, 1.0, 0.05, 0.9);
        const m = new THREE.Mesh(new THREE.BoxGeometry(axis === 'x' ? step * 0.95 : 0.6, 1.05, axis === 'z' ? step * 0.95 : 0.6), mat);
        m.position.set(bx, yBase + 0.525, bz);
        m.castShadow = true;
        m.receiveShadow = true;
        this.group.add(m);
        this.physics.registerMesh(m, 'concrete');
      }
    }
    this.physics.addBox(x, yBase + 0.55, z, axis === 'x' ? length : 0.68, 1.1, axis === 'z' ? length : 0.68, 'concrete');
  }

  addCrateStack(x: number, yBase: number, z: number, count = 2): void {
    const p1 = this.addProp('wooden_military_crate', x, yBase, z, 0.12, 1.35, true, 'wood');
    if (!p1) this.addBox(x, yBase + 0.55, z, 1.1, 1.1, 1.1, this.textures.woodCrate, 'wood', { tileSize: 1.1 });
    if (count >= 2) {
      this.addProp('old_military_crate', x + 0.15, yBase + 0.56, z + 0.08, -0.25, 1.15, false, 'wood');
      this.addProp('ammo_box', x + 0.85, yBase, z + 0.45, 0.45, 1.45, false, 'metal');
    }
    if (count >= 3) {
      this.addProp('metal_jerrycan_green', x - 0.72, yBase, z + 0.28, 0.8, 1.15, false, 'metal');
      this.addProp('cement_bag', x + 0.95, yBase, z - 0.35, 0.2, 1.2, false, 'concrete');
    }
  }

  /** Projects photoreal vertical water-runoff stain using the bundled Leaking003 2K PBR set! */
  addLeakDecal(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotY = 0,
    opacity = 0.82,
    tintHex = 0x222620
  ): void {
    const leak = AssetManager.get().getTexture('Leaking003');
    if (!leak?.map) return;
    const mat = new THREE.MeshStandardMaterial({
      map: leak.map,
      normalMap: leak.normalMap,
      roughnessMap: leak.roughnessMap,
      color: tintHex,
      roughness: 0.90,
      metalness: 0.0,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    m.receiveShadow = true;
    this.group.add(m);
  }

  /** Scatters grounded concrete rubble with textured chunks & dark contact-dirt skirt (kills PS2 floating confetti!). */
  addRubbleCluster(x: number, yBase: number, z: number, spread = 1.6, count = 8): void {
    // Dark feathered radial contact-dirt/gravel decal skirt directly under cluster
    const skirtMat = new THREE.MeshBasicMaterial({
      color: 0x1a1d20,
      alphaMap: this.textures.puddleAlpha,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(spread * 2.2, spread * 2.2), skirtMat);
    skirt.rotation.x = -Math.PI / 2;
    skirt.position.set(x, yBase + 0.008, z);
    this.group.add(skirt);

    const matConc = new THREE.MeshStandardMaterial({
      color: 0x4e5254,
      map: this.textures.concreteFloor.map,
      normalMap: this.textures.concreteFloor.normalMap,
      roughnessMap: this.textures.concreteFloor.roughnessMap,
      roughness: 0.96,
      metalness: 0.02,
    });
    const matBrick = new THREE.MeshStandardMaterial({
      color: 0x4c3a30,
      map: this.textures.concreteFloor.map,
      roughness: 0.96,
      metalness: 0.0,
    });
    applyMaterialUnify(matConc, 'prop');
    applyMaterialUnify(matBrick, 'prop');
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + Math.sin(x * 7 + i * 3.1) * 1.1;
      const dist = Math.random() * spread;
      const sx = 0.09 + Math.random() * 0.22;
      const sy = 0.03 + Math.random() * 0.08;
      const sz = 0.09 + Math.random() * 0.20;
      const geo = i % 3 === 0
        ? new THREE.BoxGeometry(sx, sy, sz)
        : new THREE.DodecahedronGeometry(sx * 0.54, 1);
      const m = new THREE.Mesh(geo, i % 4 === 0 ? matBrick : matConc);
      m.position.set(x + Math.cos(ang) * dist, yBase + sy * 0.14, z + Math.sin(ang) * dist);
      m.scale.set(1.0, 0.58, 1.0);
      m.rotation.set(Math.random() * 0.25, Math.random() * Math.PI * 2, Math.random() * 0.25);
      m.castShadow = sx > 0.15;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** Projects a decal cell from the CC0 ambientCG DecalAtlas onto any wall or floor surface! */
  addAtlasDecal(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    rotX: number,
    rotY: number,
    rotZ: number,
    cellCol = 0,
    cellRow = 0,
    gridCols = 4,
    gridRows = 4,
    opacity = 0.82
  ): void {
    const atlas = AssetManager.get().decalAtlas;
    if (!atlas?.map) return;
    const map = atlas.map.clone();
    map.repeat.set(1 / gridCols, 1 / gridRows);
    map.offset.set(cellCol / gridCols, 1 - (cellRow + 1) / gridRows);
    map.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({
      map,
      normalMap: atlas.normalMap,
      roughnessMap: atlas.roughnessMap,
      roughness: 0.92,
      metalness: 0.0,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z);
    m.rotation.set(rotX, rotY, rotZ);
    m.receiveShadow = true;
    this.group.add(m);
  }

  /** Animated Unity Labs CC0 smoke plume flipbook (8x8 wispysmoke02). */
  addSmokePlume(x: number, y: number, z: number, size = 10, opacity = 0.38): void {
    const src = AssetManager.get().vfxFlipbooks.get('smoke');
    if (!src) return;
    const tex = src.clone();
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1 / 8, 1 / 8);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: 0x3b4046,
      transparent: true,
      opacity,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y + size * 0.42, z);
    sp.scale.set(size, size, 1);
    this.group.add(sp);
    this.smokePlumes.push({ sprite: sp, tex, phase: Math.random() * 64, speed: 10 + Math.random() * 4 });
  }

  /**
   * Builds a lush, organic, photo-scanned tree (~480 tris total vs 17M-tri Poly Haven GLTFs!)
   * using Orchard bark/normal/roughness maps and layered alpha-tested branch whorls.
   */
  addRealisticTree(
    x: number,
    yBase: number,
    z: number,
    height = 11.0,
    castShadow = true,
    tintHex = 0x626c58
  ): THREE.Group {
    const assets = AssetManager.get();
    const barkMap = assets.foliageTextures.get('orchard_bark');
    const branchMap = assets.foliageTextures.get('orchard_branches');
    const barkNor = assets.foliageTextures.get('orchard_normal');
    const barkRough = assets.foliageTextures.get('orchard_roughness');

    const tree = new THREE.Group();
    tree.position.set(x, yBase, z);
    const seed = Math.abs(Math.sin(x * 12.9898 + z * 78.233)) * 1000;
    const rng = (k: number) => {
      const s = Math.sin(seed + k * 41.31) * 43758.5453;
      return s - Math.floor(s);
    };

    const barkMat = new THREE.MeshStandardMaterial({
      color: barkMap ? 0x9b9288 : 0x3b332c,
      map: barkMap ? cloneTexRepeat(barkMap, 2, 3.5) : undefined,
      normalMap: barkNor ? cloneTexRepeat(barkNor, 2, 3.5) : undefined,
      roughnessMap: barkRough ? cloneTexRepeat(barkRough, 2, 3.5) : undefined,
      roughness: 0.94,
      metalness: 0.02,
    });
    applyMaterialUnify(barkMat, 'prop');

    // Tapered organic curved trunk with root flare
    const trunkH = height * 0.68;
    const rBot = height * 0.042;
    const rTop = height * 0.011;
    const trunkGeo = new THREE.CylinderGeometry(rTop, rBot, trunkH, 7, 4);
    const pos = trunkGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vy = pos.getY(i);
      const t = (vy + trunkH / 2) / trunkH;
      const flare = t < 0.14 ? 1.0 + (0.14 - t) * 2.4 : 1.0;
      const swayX = Math.sin(t * 2.8 + seed) * height * 0.024 * t;
      const swayZ = Math.cos(t * 2.3 + seed * 0.7) * height * 0.022 * t;
      pos.setX(i, pos.getX(i) * flare + swayX);
      pos.setZ(i, pos.getZ(i) * flare + swayZ);
    }
    trunkGeo.computeVertexNormals();
    const trunk = new THREE.Mesh(trunkGeo, barkMat);
    trunk.position.y = trunkH / 2 - 0.08;
    trunk.castShadow = castShadow;
    trunk.receiveShadow = true;
    tree.add(trunk);

    // Solid trunk collision & bullet-stop registration!
    const trunkColW = Math.max(0.52, rBot * 2.5);
    this.physics.addBox(x, yBase + Math.min(4.2, trunkH) / 2, z, trunkColW, Math.min(4.2, trunkH), trunkColW, 'wood');
    this.physics.registerMesh(trunk, 'wood');

    // 4 primary angled limbs sharply tapered & seated deeper inside the trunk axis
    const limbCount = 4;
    for (let i = 0; i < limbCount; i++) {
      const ang = (i / limbCount) * Math.PI * 2 + rng(i) * 0.7;
      const ly = trunkH * (0.50 + i * 0.10);
      const lLen = height * (0.28 + rng(i + 10) * 0.12);
      const limb = new THREE.Mesh(
        new THREE.CylinderGeometry(rTop * 0.14, rBot * 0.30, lLen, 5, 1),
        barkMat
      );
      limb.position.set(Math.cos(ang) * lLen * 0.18, ly + lLen * 0.20, Math.sin(ang) * lLen * 0.18);
      limb.rotation.order = 'YXZ';
      limb.rotation.y = -ang + Math.PI / 2;
      limb.rotation.z = 0.72 + rng(i + 20) * 0.26;
      limb.castShadow = castShadow;
      tree.add(limb);
    }

    // Layered alpha-tested photo-scanned Orchard branch whorls (cupped cards, ~320 tris total!)
    const baseColor = new THREE.Color(tintHex);
    const leafMatA = new THREE.MeshStandardMaterial({
      color: baseColor,
      map: branchMap ?? undefined,
      alphaTest: 0.36,
      transparent: false,
      side: THREE.DoubleSide,
      roughness: 0.88,
      metalness: 0.0,
    });
    const leafMatB = leafMatA.clone();
    leafMatB.color = baseColor.clone().multiplyScalar(0.76);
    applyMaterialUnify(leafMatA, 'prop');
    applyMaterialUnify(leafMatB, 'prop');

    const cardGeo = new THREE.PlaneGeometry(1, 1, 2, 2);
    const cPos = cardGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const cx = cPos.getX(i);
      const cy = cPos.getY(i);
      // Gentle downward cup so branches catch overhead overcast light naturally
      cPos.setZ(i, -(cx * cx + cy * cy) * 0.28);
    }
    cardGeo.computeVertexNormals();

    const tiers = [
      { y: 0.38, r: 0.20, count: 5, w: 0.42, h: 0.32, pitch: 0.52 },
      { y: 0.49, r: 0.23, count: 5, w: 0.46, h: 0.35, pitch: 0.38 },
      { y: 0.62, r: 0.20, count: 5, w: 0.46, h: 0.36, pitch: 0.24 },
      { y: 0.76, r: 0.14, count: 4, w: 0.38, h: 0.32, pitch: 0.12 },
      { y: 0.89, r: 0.05, count: 3, w: 0.30, h: 0.28, pitch: -0.25 },
    ];
    let idx = 0;
    for (const tier of tiers) {
      for (let i = 0; i < tier.count; i++) {
        idx++;
        const ang = (i / tier.count) * Math.PI * 2 + tier.y * 5.2 + rng(idx + 30) * 0.55;
        const rad = height * tier.r * (0.78 + rng(idx + 60) * 0.44);
        const card = new THREE.Mesh(cardGeo, idx % 2 === 0 ? leafMatA : leafMatB);
        card.scale.set(height * tier.w * (0.88 + rng(idx) * 0.28), height * tier.h * (0.88 + rng(idx + 90) * 0.26), 1);
        card.position.set(
          Math.cos(ang) * rad,
          height * (tier.y + (rng(idx + 120) - 0.5) * 0.06),
          Math.sin(ang) * rad
        );
        card.rotation.order = 'YXZ';
        card.rotation.y = -ang + Math.PI / 2 + (rng(idx + 150) - 0.5) * 0.6;
        card.rotation.x = tier.pitch + (rng(idx + 180) - 0.5) * 0.28;
        card.castShadow = castShadow && idx % 3 === 0;
        card.receiveShadow = true;
        tree.add(card);
      }
    }

    this.group.add(tree);
    return tree;
  }

  /** Places photo-scanned foliage/trees/grass with organic scale & rotation variation. */
  addFoliage(slug: string, x: number, yBase: number, z: number, scale = 1.0, rotY = Math.random() * Math.PI * 2, castShadow = true): THREE.Group | null {
    const clone = AssetManager.get().cloneProp(slug);
    if (!clone) return null;
    clone.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = castShadow;
      m.receiveShadow = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mt of mats) {
        const sm = mt as THREE.MeshStandardMaterial;
        if (sm?.isMeshStandardMaterial && sm.alphaTest === 0 && (sm.transparent || /leaf|needle|grass|fern|weed|shrub/i.test(slug))) {
          sm.alphaTest = 0.35;
          sm.transparent = false;
          sm.side = THREE.DoubleSide;
          sm.roughness = Math.max(0.75, sm.roughness ?? 0.8);
        }
      }
    });
    clone.scale.setScalar(scale);
    clone.rotation.y = rotY;
    clone.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(clone);
    const center = new THREE.Vector3();
    box.getCenter(center);
    clone.position.set(x - center.x, yBase - box.min.y - 0.02, z - center.z);
    this.group.add(clone);
    return clone;
  }

  addWetPuddle(x: number, y: number, z: number, w: number, d: number, envIntensity = 0.55, usePlanar = false): void {
    if (usePlanar) {
      try {
        const geo = new THREE.PlaneGeometry(w, d);
        const reflector = new Reflector(geo, {
          clipBias: 0.004,
          textureWidth: 512,
          textureHeight: 512,
          color: 0xdce6f0,
          shader: {
            uniforms: {
              color: { value: null },
              tDiffuse: { value: null },
              textureMatrix: { value: null },
            },
            vertexShader: /* glsl */ `
              uniform mat4 textureMatrix;
              varying vec4 vUv;
              varying vec2 vLocalUv;
              void main() {
                vLocalUv = uv;
                vUv = textureMatrix * vec4(position, 1.0);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: /* glsl */ `
              uniform vec3 color;
              uniform sampler2D tDiffuse;
              varying vec4 vUv;
              varying vec2 vLocalUv;
              float pHash(vec2 p) {
                p = fract(p * vec2(123.34, 456.21));
                p += dot(p, p + 45.32);
                return fract(p.x * p.y);
              }
              float pNoise(vec2 p) {
                vec2 i = floor(p);
                vec2 f = fract(p);
                f = f * f * (3.0 - 2.0 * f);
                return mix(
                  mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x),
                  mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x),
                  f.y
                );
              }
              void main() {
                // Organic feathered puddle with explicit UV-border falloff (ZERO hard rectangle edge ever!)
                vec2 c = (vLocalUv - 0.5) * 2.0;
                float n = pNoise(vLocalUv * 4.2 + 1.7) * 0.65 + pNoise(vLocalUv * 9.5 - 3.1) * 0.35;
                float dist = length(c * vec2(1.08, 1.12)) + (n - 0.5) * 0.52;
                float edge = smoothstep(0.0, 0.24, min(min(vLocalUv.x, 1.0 - vLocalUv.x), min(vLocalUv.y, 1.0 - vLocalUv.y)));
                float mask = smoothstep(0.95, 0.28, dist) * edge;
                if (mask < 0.01) discard;
                vec4 proj = vUv;
                proj.xy += (vec2(n - 0.5, pNoise(vLocalUv * 12.0) - 0.5)) * 0.014 * proj.w;
                vec4 base = texture2DProj(tDiffuse, proj);
                // Clamp sky reflections so edges blend organically without razor-white border!
                vec3 refl = min(base.rgb * color * 0.95, vec3(1.12));
                gl_FragColor = vec4(refl, mask * 0.78);
              }
            `,
          },
        });
        reflector.rotation.x = -Math.PI / 2;
        reflector.position.set(x, y + 0.014, z);
        const rMat = reflector.material as THREE.ShaderMaterial;
        if (rMat) {
          rMat.transparent = true;
          rMat.depthWrite = false;
        }
        // Smart distance & facing frustum culling (zero quality loss in foreground!)
        const origBeforeRender = reflector.onBeforeRender.bind(reflector);
        const puddleCenter = new THREE.Vector3(x, y, z);
        const camDir = new THREE.Vector3();
        const toPuddle = new THREE.Vector3();
        let reflFrame = 0;
        reflector.onBeforeRender = (renderer, scene, camera, geometry, material, group) => {
          const distSq = camera.position.distanceToSquared(puddleCenter);
          if (distSq > 900) return; // > 30m: skip offscreen render
          toPuddle.subVectors(puddleCenter, camera.position);
          if (distSq > 36) {
            camera.getWorldDirection(camDir);
            if (camDir.dot(toPuddle.normalize()) < -0.25) return; // behind camera
          }
          if (distSq > 256 && ((reflFrame++ & 1) === 1)) return; // 16-30m: alternate frames
          origBeforeRender(renderer, scene, camera, geometry, material, group);
        };
        this.group.add(reflector);
        return;
      } catch {
        // fallback to glossy clearcoat puddle below
      }
    }
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x0e141c,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.12,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.08,
      alphaMap: this.textures.puddleAlpha,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y + 0.014, z);
    m.receiveShadow = true;
    this.group.add(m);
  }

  addGodRayShaft(x: number, yTop: number, z: number, height: number, width: number, color = 0xdbe6f2, opacity = 0.10): void {
    const geo = new THREE.CylinderGeometry(width * 0.36, width * 0.92, height, 24, 1, true);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: opacity },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          vUv = uv;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mv.xyz;
          vNormalV = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        varying vec3 vNormalV;
        varying vec3 vViewPos;
        void main() {
          // Soft Fresnel edge fade + smooth axial top/bottom dissolve (visible dusty beam, zero hard edges!)
          float fres = pow(abs(dot(normalize(vNormalV), normalize(vViewPos))), 1.5);
          float axial = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float a = fres * axial * uOpacity;
          gl_FragColor = vec4(uColor * a, a);
        }
      `,
    });
    const shaft = new THREE.Mesh(geo, mat);
    shaft.position.set(x, yTop - height / 2, z);
    shaft.rotation.z = 0.14;
    shaft.rotation.x = 0.08;
    this.group.add(shaft);
  }

  addFixtureLight(
    x: number,
    y: number,
    z: number,
    color: number,
    intensity: number,
    distance: number,
    kind: 'fluorescent' | 'emergency' | 'sodium' = 'fluorescent',
    flickerSpeed = 0,
    ceilingY?: number
  ): FlickerLight {
    const light = new THREE.PointLight(color, intensity, distance, 1.8);
    light.position.set(x, y - 0.18, z);
    this.group.add(light);

    const bulbColor = new THREE.Color(color).multiplyScalar(3.2); // >1.0 triggers crisp HDR bloom!
    const bulbMat = new THREE.MeshBasicMaterial({ color: bulbColor });

    if (ceilingY !== undefined && ceilingY > y + 0.1) {
      const rodH = ceilingY - y;
      const rodMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.78, roughness: 0.45 });
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, rodH, 6), rodMat);
      rod.position.set(x, y + rodH / 2, z);
      this.group.add(rod);
    }

    if (kind === 'fluorescent') {
      const housing = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.08, 0.24),
        new THREE.MeshStandardMaterial({ color: 0x262a2f, metalness: 0.65, roughness: 0.4 })
      );
      housing.position.set(x, y, z);
      this.group.add(housing);
      const tube = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.04, 0.14), bulbMat);
      tube.position.set(x, y - 0.05, z);
      this.group.add(tube);
    } else if (kind === 'emergency') {
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 10), bulbMat);
      beacon.position.set(x, y, z);
      this.group.add(beacon);
    } else {
      // Streetlamp head
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.16, 0.35), new THREE.MeshStandardMaterial({ color: 0x23262b, metalness: 0.7, roughness: 0.4 }));
      head.position.set(x, y + 0.08, z);
      this.group.add(head);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.05, 0.26), bulbMat);
      lens.position.set(x, y - 0.02, z);
      this.group.add(lens);
    }

    const entry: FlickerLight = {
      light,
      baseIntensity: intensity,
      bulbMat,
      baseBulbColor: bulbColor.clone(),
      phase: Math.random() * Math.PI * 2,
      flickerSpeed,
      blackoutDim: true,
    };
    this.flickerLights.push(entry);
    return entry;
  }

  addExplosiveBarrel(x: number, yBase: number, z: number): ExplosiveBarrel {
    const id = `barrel_${this.barrelCounter++}`;
    const g = new THREE.Group();
    g.position.set(x, yBase, z);

    const realBarrel = AssetManager.get().cloneProp(this.barrelCounter % 2 === 0 ? 'barrel_03' : 'Barrel_01');
    if (realBarrel) {
      realBarrel.scale.setScalar(1.08);
      realBarrel.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const tinted = orig.clone();
        tinted.color = new THREE.Color(0x7d261d); // weathered crimson hazard tint (never glows plastic-red under flashlights)
        tinted.roughness = 0.78;
        m.material = tinted;
        m.userData = { barrelId: id, surfaceMaterial: 'metal' };
        this.physics.registerMesh(m, 'metal');
      });
      g.add(realBarrel);
    } else {
      const drumMat = new THREE.MeshStandardMaterial({
        color: 0xa6261d,
        normalMap: this.textures.rustedSteel.normalMap,
        roughnessMap: this.textures.rustedSteel.roughnessMap,
        metalness: 0.55,
        roughness: 0.75,
      });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.96, 14), drumMat);
      body.position.y = 0.48;
      body.castShadow = true;
      body.userData = { barrelId: id, surfaceMaterial: 'metal' };
      g.add(body);
      this.physics.registerMesh(body, 'metal');
    }

    this.group.add(g);
    this.physics.addBox(x, yBase + 0.48, z, 0.64, 0.98, 0.64, 'metal');

    const barrel: ExplosiveBarrel = {
      id,
      mesh: g,
      pos: new THREE.Vector3(x, yBase + 0.48, z),
      hp: 40,
      exploded: false,
      ignitedTimer: 0,
    };
    this.barrels.push(barrel);
    return barrel;
  }

  addSupplyTerminal(x: number, yBase: number, z: number): void {
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    // Replace placeholder green box with real photo-scanned military crate + ammo box + medbox + subtle bezel monitor!
    const crate = this.addProp('old_military_crate', x, yBase, z, 0.08, 1.35, true, 'wood');
    if (crate) {
      this.addProp('ammo_box', x - 0.35, yBase + 0.48, z + 0.1, 0.4, 1.25, false, 'metal');
      this.addProp('medical_box', x + 0.32, yBase + 0.48, z - 0.05, -0.25, 1.15, false, 'metal');
    } else {
      const caseMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.65, 0.7),
        new THREE.MeshStandardMaterial({ color: 0x3b4436, metalness: 0.3, roughness: 0.7 })
      );
      caseMesh.position.y = 0.325;
      g.add(caseMesh);
      this.physics.addBox(x, yBase + 0.325, z, 1.2, 0.65, 0.7, 'wood');
    }

    const bezel = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.28, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x1a1e22, metalness: 0.7, roughness: 0.4 })
    );
    bezel.position.set(0, 0.72, 0.18);
    bezel.rotation.x = -0.22;
    g.add(bezel);
    // Canvas-drawn tactical radar display recessed inside beveled laptop frame (no flat cyan block!)
    const rc = document.createElement('canvas');
    rc.width = 256;
    rc.height = 144;
    const rctx = rc.getContext('2d')!;
    rctx.fillStyle = '#071418';
    rctx.fillRect(0, 0, 256, 144);
    rctx.strokeStyle = 'rgba(72, 200, 224, 0.25)';
    rctx.lineWidth = 1;
    for (let gx = 16; gx < 256; gx += 24) { rctx.beginPath(); rctx.moveTo(gx, 0); rctx.lineTo(gx, 144); rctx.stroke(); }
    for (let gy = 12; gy < 144; gy += 24) { rctx.beginPath(); rctx.moveTo(0, gy); rctx.lineTo(256, gy); rctx.stroke(); }
    rctx.strokeStyle = '#3dc2d8';
    rctx.lineWidth = 2;
    for (const rad of [22, 42, 60]) { rctx.beginPath(); rctx.arc(82, 72, rad, 0, Math.PI * 2); rctx.stroke(); }
    rctx.fillStyle = '#5ee8a0';
    rctx.beginPath(); rctx.arc(98, 56, 4, 0, Math.PI * 2); rctx.fill();
    rctx.fillStyle = '#e5a93c';
    rctx.beginPath(); rctx.arc(62, 92, 4, 0, Math.PI * 2); rctx.fill();
    rctx.fillStyle = '#7cd6e6';
    rctx.font = 'bold 14px monospace';
    rctx.fillText('SUPPLY UPLINK', 152, 42);
    rctx.font = '11px monospace';
    rctx.fillStyle = '#4eaab8';
    rctx.fillText('AMMO   250 CR', 152, 72);
    rctx.fillText('ARMOR  300 CR', 152, 92);
    rctx.fillText('[B] ACCESS', 152, 118);
    const radarTex = new THREE.CanvasTexture(rc);
    radarTex.colorSpace = THREE.SRGBColorSpace;

    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.22),
      new THREE.MeshBasicMaterial({ map: radarTex })
    );
    screen.position.set(0, 0.72, 0.208);
    screen.rotation.x = -0.22;
    g.add(screen);

    this.group.add(g);
  }

  addSubwayCar(x: number, yBase: number, z: number): void {
    const len = 14.5;
    const w = 2.9;
    const h = 2.85;
    const bodyMat = this.getMat(this.textures.rustedSteel, 4, 1.4, 0.36, 0.70, 0x7a8692);
    const roofMat = this.getMat(this.textures.rustedSteel, 4, 1.2, 0.32, 0.74, 0x5c6670);
    roofMat.aoMap = null;
    const railMat = new THREE.MeshStandardMaterial({ color: 0x383c40, metalness: 0.85, roughness: 0.38 });
    const tieMat = this.getMat(this.textures.woodCrate, 1, 1, 0.02, 0.96, 0x26201a);

    // Steel rails & wooden sleepers underneath car so it sits firmly grounded!
    for (const rx of [-0.72, 0.72]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, len + 5), railMat);
      rail.position.set(x + rx, yBase + 0.055, z);
      this.group.add(rail);
    }
    for (let sz = -len / 2 - 2; sz <= len / 2 + 2; sz += 1.05) {
      const tie = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.07, 0.22), tieMat);
      tie.position.set(x, yBase + 0.035, z + sz);
      this.group.add(tie);
    }
    // 4 wheel bogie trucks
    for (const bz of [-4.6, 4.6]) {
      const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.34, 1.6), railMat);
      bogie.position.set(x, yBase + 0.26, z + bz);
      this.group.add(bogie);
    }

    // Floor slab lifted onto bogies
    const floorMat = this.getMat(this.textures.concreteFloor, 3, 1.5, 0.22, 0.82, 0x4a4f54);
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, len), floorMat);
    f.position.set(x, yBase + 0.44, z);
    f.receiveShadow = true;
    this.group.add(f);
    this.physics.addBox(x, yBase + 0.44, z, w, 0.2, len, 'metal');
    this.physics.registerMesh(f, 'metal');

    // Curved segmented barrel roof!
    const roof = new THREE.Mesh(
      new THREE.CylinderGeometry(w * 0.52, w * 0.52, len, 12, 1, false, 0, Math.PI),
      roofMat
    );
    roof.rotation.z = Math.PI / 2;
    roof.rotation.y = Math.PI / 2;
    roof.scale.set(1, 1, 0.26);
    roof.position.set(x, yBase + h - 0.06, z);
    roof.castShadow = true;
    this.group.add(roof);

    // Side panels with open doorways (split waist stripe cleanly per panel — never blocks doors!)
    for (const s of [-1, 1]) {
      for (const zOff of [-5.2, 0, 5.2]) {
        const pLen = zOff === 0 ? 3.8 : 3.2;
        const panel = this.addBox(
          x + s * (w / 2 - 0.1),
          yBase + 0.44 + (h - 0.5) / 2,
          z + zOff,
          0.18,
          h - 0.5,
          pLen,
          this.textures.rustedSteel,
          'metal',
          { color: 0x74808a, metalness: 0.36 }
        );
        panel.receiveShadow = true;
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(0.21, 0.16, pLen - 0.04),
          new THREE.MeshStandardMaterial({ color: 0x4c341d, roughness: 0.88, metalness: 0.12 })
        );
        stripe.position.set(x + s * (w / 2 - 0.1), yBase + 1.25, z + zOff);
        this.group.add(stripe);
        // Dark tinted glass window strip + rubber mullions so metro cars never read as flat solid boxes!
        const winMat = new THREE.MeshStandardMaterial({ color: 0x0b0f14, roughness: 0.22, metalness: 0.55 });
        const win = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.62, pLen - 0.38), winMat);
        win.position.set(x + s * (w / 2 - 0.1), yBase + 1.98, z + zOff);
        this.group.add(win);
        const mullMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.72, metalness: 0.45 });
        const mull = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.64, 0.07), mullMat);
        mull.position.set(x + s * (w / 2 - 0.1), yBase + 1.98, z + zOff);
        this.group.add(mull);
      }
      // Vertical steel grab poles framing the open doorways
      for (const dz of [-2.4, 2.4]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, h - 0.55, 6), railMat);
        pole.position.set(x + s * (w / 2 - 0.24), yBase + h * 0.5, z + dz);
        this.group.add(pole);
      }
    }
    this.addBox(x, yBase + h / 2 + 0.15, z - len / 2 + 0.1, w, h - 0.3, 0.2, this.textures.rustedSteel, 'metal', { color: 0x5c6670 });
    this.addBox(x, yBase + h / 2 + 0.15, z + len / 2 - 0.1, w, h - 0.3, 0.2, this.textures.rustedSteel, 'metal', { color: 0x5c6670 });

    // Warm amber emergency interior glow so open doorways, steel rails & curved roofs read vividly!
    this.addFixtureLight(x, yBase + h - 0.22, z, 0xff9a52, 8.0, 12.0, 'fluorescent', 2.4);
  }

  addBurnedCar(x: number, yBase: number, z: number, rotY = 0, tintHex = 0x262a2e): void {
    // Prefer real 2.18MB Destroyed Ford Crown Vic (`burnt_car.glb`) over tarp car!
    // NOTE: burnt_car.glb uses KHR_materials_unlit (MeshBasicMaterial) -> MUST convert to PBR MeshStandardMaterial
    // and re-apply MaterialUnify so it stops glowing pure white in dusk/night scenes!
    const wrecked = this.addProp('burnt_car', x, yBase, z, rotY, 1.0, true, 'metal');
    if (wrecked) {
      wrecked.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const converted = mats.map((mt) => {
          const anyM = mt as any;
          const std = new THREE.MeshStandardMaterial({
            map: anyM?.map ?? null,
            color: new THREE.Color(tintHex),
            emissive: new THREE.Color(0x000000),
            roughness: 0.82,
            metalness: 0.28,
            side: THREE.DoubleSide,
          });
          applyMaterialUnify(std, 'prop');
          return std;
        });
        m.material = Array.isArray(m.material) ? converted : converted[0];
        m.castShadow = true;
        m.receiveShadow = true;
      });
      return;
    }
    const car = this.addProp('covered_car', x, yBase, z, rotY, 1.05, true, 'metal');
    if (car) return;
    const g = new THREE.Group();
    g.position.set(x, yBase, z);
    g.rotation.y = rotY;
    const mat = this.getMat(this.textures.rustedSteel, 2, 1, 0.52, 0.9, 0x3b3430);
    const lower = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.2), mat);
    lower.position.y = 0.58;
    lower.castShadow = true;
    lower.receiveShadow = true;
    g.add(lower);
    this.group.add(g);
    const isZ = Math.abs(Math.sin(rotY)) < 0.7;
    this.physics.addBox(x, yBase + 0.7, z, isZ ? 2.0 : 4.2, 1.4, isZ ? 4.2 : 2.0, 'metal');
    this.physics.registerMesh(lower, 'metal');
  }

  addSteelTarget(
    x: number,
    yBase: number,
    z: number,
    label: string,
    movingAmp = 0,
    movingSpeed = 0
  ): SteelTarget {
    const id = `target_${this.steelTargets.length}`;
    const stand = new THREE.Mesh(
      new THREE.BoxGeometry(0.55, 0.08, 0.55),
      new THREE.MeshStandardMaterial({ color: 0x26292e, metalness: 0.8, roughness: 0.5 })
    );
    stand.position.set(x, yBase + 0.04, z);
    this.group.add(stand);

    const pivot = new THREE.Group();
    pivot.position.set(x, yBase + 0.08, z);

    const plateMat = new THREE.MeshStandardMaterial({
      color: 0xd8dce0,
      metalness: 0.78,
      roughness: 0.4,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xe85d3f,
      metalness: 0.65,
      roughness: 0.45,
    });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.95, 0.05), plateMat);
    torso.position.y = 1.05;
    torso.castShadow = true;
    torso.userData = { targetId: id, hitZone: 'torso', surfaceMaterial: 'metal' };
    pivot.add(torso);

    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.06), new THREE.MeshStandardMaterial({ color: 0x33373d, metalness: 0.8 }));
    post.position.y = 0.32;
    pivot.add(post);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.055), headMat);
    head.position.y = 1.66;
    head.castShadow = true;
    head.userData = { targetId: id, hitZone: 'head', surfaceMaterial: 'metal' };
    pivot.add(head);

    this.group.add(pivot);
    this.physics.registerMesh(torso, 'metal');
    this.physics.registerMesh(head, 'metal');

    const t: SteelTarget = {
      id,
      pivot,
      distanceLabel: label,
      hitTimer: 0,
      movingBaseX: x,
      moveAmp: movingAmp,
      moveSpeed: movingSpeed,
      movePhase: Math.random() * Math.PI * 2,
    };
    this.steelTargets.push(t);
    return t;
  }

  createRainParticles(width: number, depth: number, height: number): THREE.LineSegments {
    const count = 920;
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * width;
      const y = Math.random() * height;
      const z = (Math.random() - 0.5) * depth;
      const len = 0.55 + Math.random() * 0.45;
      const base = i * 6;
      positions[base] = x;
      positions[base + 1] = y;
      positions[base + 2] = z;
      positions[base + 3] = x + 0.11; // subtle wind slant
      positions[base + 4] = y + len;
      positions[base + 5] = z + 0.04;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x7c92ac,
      transparent: true,
      opacity: 0.10,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geo, mat);
    this.group.add(lines);
    return lines;
  }

  createDustParticles(width: number, depth: number, height: number, count = 420): THREE.Points {
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * width;
      positions[i * 3 + 1] = 0.4 + Math.random() * height;
      positions[i * 3 + 2] = (Math.random() - 0.5) * depth;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      map: this.textures.dustSprite,
      color: 0xd8dce0,
      size: 0.065,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    this.group.add(pts);
    return pts;
  }
}
