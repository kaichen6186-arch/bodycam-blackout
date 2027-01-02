import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { PBRTextureSet } from '../graphics/ProceduralTextures';

export interface LoadedCharacterAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export interface AssetManifest {
  hdris: Record<string, string>;
  textures: Record<string, { diff?: string; nor?: string; rough?: string; ao?: string }>;
  texturesHq?: Record<string, { diff?: string; nor?: string; rough?: string }>;
  props: Record<string, string>;
  weapons: Record<string, string>;
  fpWeapons?: Record<string, string>;
  hqWeapons?: Record<string, string>;
  optics?: string;
  armsTextures?: Record<string, string>;
  foliage?: Record<string, string>;
  decalAtlas?: { diff?: string; nor?: string; rough?: string };
  vfxFlipbooks?: Record<string, string>;
  characters: Record<string, string>;
  sfx: Record<string, string>;
}

/**
 * Loads and caches all verified CC0 / CC BY 4.0 Poly Haven HDRIs, 2K ambientCG PBR textures,
 * high-poly FP gloved-hands firearm rigs, real 3D optics, modern tactical soldiers,
 * destroyed vehicles, foliage, DecalAtlas, VFX flipbooks, and real WAV SFX.
 */
export class AssetManager {
  private static instance: AssetManager | null = null;
  static get(): AssetManager {
    if (!this.instance) this.instance = new AssetManager();
    return this.instance;
  }

  public ready = false;
  public manifest: AssetManifest | null = null;
  public hdris = new Map<string, THREE.DataTexture>();
  public textures = new Map<string, PBRTextureSet>();
  public texturesHq = new Map<string, PBRTextureSet>();
  public props = new Map<string, THREE.Group>();
  public weapons = new Map<string, THREE.Group>();
  public fpWeapons = new Map<string, LoadedCharacterAsset>();
  public hqWeapons = new Map<string, THREE.Group>();
  public opticsRoot: THREE.Group | null = null;
  public armsTextures = new Map<string, THREE.Texture>();
  public foliageTextures = new Map<string, THREE.Texture>();
  public decalAtlas: PBRTextureSet | null = null;
  public vfxFlipbooks = new Map<string, THREE.Texture>();
  public characters = new Map<string, LoadedCharacterAsset>();
  public sfxRaw = new Map<string, ArrayBuffer>();

  private texLoader = new THREE.TextureLoader();
  private gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private rgbeLoader = new RGBELoader();

  async preloadAll(
    maxAnisotropy: number,
    onProgress: (pct: number, label: string) => void
  ): Promise<void> {
    if (this.ready) return;
    onProgress(3, 'READING ASSET MANIFEST...');
    const res = await fetch('./assets/manifest.json');
    const manifest: AssetManifest = await res.json();
    this.manifest = manifest;

    const aniso = Math.min(16, maxAnisotropy);
    const loadTex = async (rel: string | undefined, isColor: boolean, repeat = true) => {
      if (!rel) return undefined;
      const t = await this.texLoader.loadAsync(`./${rel}`);
      t.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
      t.anisotropy = aniso;
      t.needsUpdate = true;
      return t;
    };

    const tasks: Array<{ label: string; run: () => Promise<void> }> = [];

    // 1. Base PBR Textures (Poly Haven 1K scans)
    for (const [name, maps] of Object.entries(manifest.textures)) {
      tasks.push({
        label: `PBR: ${name.toUpperCase()}`,
        run: async () => {
          try {
            const [diff, nor, rough, ao] = await Promise.all([
              loadTex(maps.diff, true),
              loadTex(maps.nor, false),
              loadTex(maps.rough, false),
              loadTex(maps.ao, false),
            ]);
            if (diff && nor && rough) {
              this.textures.set(name, { map: diff, normalMap: nor, roughnessMap: rough, aoMap: ao });
            }
          } catch (e) {
            console.warn('Tex failed:', name, e);
          }
        },
      });
    }

    // 2. High-Res 2K ambientCG / Poly Haven WebP Textures
    for (const [name, maps] of Object.entries(manifest.texturesHq ?? {})) {
      tasks.push({
        label: `2K PBR: ${name.toUpperCase()}`,
        run: async () => {
          try {
            const [diff, nor, rough] = await Promise.all([
              loadTex(maps.diff, true),
              loadTex(maps.nor, false),
              loadTex(maps.rough, false),
            ]);
            if (diff && nor && rough) {
              this.texturesHq.set(name, { map: diff, normalMap: nor, roughnessMap: rough });
            }
          } catch (e) {
            console.warn('HQ Tex failed:', name, e);
          }
        },
      });
    }

    // 3. DecalAtlas & VFX Flipbooks & Arms Textures
    if (manifest.decalAtlas?.diff) {
      tasks.push({
        label: 'DECAL ATLAS',
        run: async () => {
          try {
            const [diff, nor, rough] = await Promise.all([
              loadTex(manifest.decalAtlas!.diff, true, false),
              loadTex(manifest.decalAtlas!.nor, false, false),
              loadTex(manifest.decalAtlas!.rough, false, false),
            ]);
            if (diff && nor && rough) {
              this.decalAtlas = { map: diff, normalMap: nor, roughnessMap: rough };
            }
          } catch (e) {
            console.warn('DecalAtlas failed:', e);
          }
        },
      });
    }
    for (const [k, rel] of Object.entries(manifest.vfxFlipbooks ?? {})) {
      tasks.push({
        label: `VFX: ${k.toUpperCase()}`,
        run: async () => {
          try {
            const t = await loadTex(rel, true, false);
            if (t) this.vfxFlipbooks.set(k, t);
          } catch (e) {
            console.warn('VFX failed:', k, e);
          }
        },
      });
    }
    for (const [k, rel] of Object.entries(manifest.armsTextures ?? {})) {
      tasks.push({
        label: `FP ARMS TEX: ${k.toUpperCase()}`,
        run: async () => {
          try {
            const t = await loadTex(rel, k.includes('basecolor'), true);
            if (t) {
              t.flipY = false;
              this.armsTextures.set(k, t);
            }
          } catch (e) {
            console.warn('Arms tex failed:', k, e);
          }
        },
      });
    }
    for (const [k, rel] of Object.entries(manifest.foliage ?? {})) {
      tasks.push({
        label: `FOLIAGE: ${k.toUpperCase()}`,
        run: async () => {
          try {
            const isColor = k.includes('bark') || k.includes('branches');
            const repeat = !k.includes('branches');
            const t = await loadTex(rel, isColor, repeat);
            if (t) this.foliageTextures.set(k, t);
          } catch (e) {
            console.warn('Foliage tex failed:', k, e);
          }
        },
      });
    }

    // 4. HDRIs (Poly Haven 2K .hdr)
    for (const [name, rel] of Object.entries(manifest.hdris)) {
      tasks.push({
        label: `HDRI: ${name.toUpperCase()}`,
        run: async () => {
          try {
            const hdr = await this.rgbeLoader.loadAsync(`./${rel}`);
            hdr.mapping = THREE.EquirectangularReflectionMapping;
            this.hdris.set(name.replace('.hdr', ''), hdr);
          } catch (e) {
            console.warn('HDRI failed:', name, e);
          }
        },
      });
    }

    // 5. High-Poly Optics Pack (`optics.glb`)
    if (manifest.optics) {
      tasks.push({
        label: 'HIGH-POLY OPTICS PACK',
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${manifest.optics}`);
            this.opticsRoot = gltf.scene;
          } catch (e) {
            console.warn('Optics GLB failed:', e);
          }
        },
      });
    }

    // 6. High-Poly First-Person Gloved-Hands Weapon Rigs (`fp/*.glb`)
    for (const [id, rel] of Object.entries(manifest.fpWeapons ?? {})) {
      tasks.push({
        label: `FP RIG: ${id.toUpperCase()}`,
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${rel}`);
            this.fpWeapons.set(id, { scene: gltf.scene, animations: gltf.animations || [] });
          } catch (e) {
            console.warn('FP weapon GLB failed:', id, e);
          }
        },
      });
    }

    // 7. High-Poly World / Workbench Weapons (`weapons_hq/*.glb`)
    for (const [id, rel] of Object.entries(manifest.hqWeapons ?? {})) {
      tasks.push({
        label: `HQ WEAPON: ${id.toUpperCase()}`,
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${rel}`);
            this.hqWeapons.set(id, gltf.scene);
          } catch (e) {
            console.warn('HQ weapon GLB failed:', id, e);
          }
        },
      });
    }

    // 8. Legacy Fallback Weapons (for unique SMGs/pistols/LMG)
    for (const [id, rel] of Object.entries(manifest.weapons)) {
      tasks.push({
        label: `WEAPON: ${id.toUpperCase()}`,
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${rel}`);
            this.weapons.set(id, gltf.scene);
          } catch (e) {
            console.warn('Weapon GLB failed:', id, e);
          }
        },
      });
    }

    // 9. Characters (modern military soldier + SWAT + hazmat zombie)
    for (const [id, rel] of Object.entries(manifest.characters)) {
      tasks.push({
        label: `CHARACTER: ${id.toUpperCase()}`,
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${rel}`);
            this.characters.set(id, { scene: gltf.scene, animations: gltf.animations || [] });
          } catch (e) {
            console.warn('Character GLB failed:', id, e);
          }
        },
      });
    }

    // 10. Photo-Scanned Props, Vehicles & Foliage
    for (const [slug, rel] of Object.entries(manifest.props)) {
      tasks.push({
        label: `SCAN: ${slug.toUpperCase()}`,
        run: async () => {
          try {
            const gltf = await this.gltfLoader.loadAsync(`./${rel}`);
            this.props.set(slug, gltf.scene);
          } catch (e) {
            console.warn('Prop GLB failed:', slug, e);
          }
        },
      });
    }

    // 11. Real CC0 Firearm WAV SFX
    for (const [id, rel] of Object.entries(manifest.sfx)) {
      tasks.push({
        label: `AUDIO: ${id.toUpperCase()}`,
        run: async () => {
          try {
            const r = await fetch(`./${rel}`);
            if (r.ok) this.sfxRaw.set(id, await r.arrayBuffer());
          } catch (e) {
            console.warn('SFX failed:', id, e);
          }
        },
      });
    }

    let done = 0;
    let idx = 0;
    const total = tasks.length;
    const worker = async () => {
      while (idx < total) {
        const i = idx++;
        const t = tasks[i];
        await t.run();
        done++;
        onProgress(Math.round(5 + (done / total) * 95), t.label);
      }
    };
    await Promise.all(Array.from({ length: 8 }, worker));

    this.ready = true;
    onProgress(100, 'SYSTEMS NOMINAL // READY');
  }

  getTexture(name: string): PBRTextureSet | null {
    return this.texturesHq.get(name) ?? this.textures.get(name) ?? null;
  }

  getHdri(key: string): THREE.DataTexture | null {
    return this.hdris.get(key) ?? null;
  }

  cloneProp(slug: string): THREE.Group | null {
    const src = this.props.get(slug);
    if (!src) return null;
    const clone = src.clone(true);
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    return clone;
  }

  /**
   * Extracts ONLY matching named sub-meshes from a multi-part PolyHaven modular kitbash GLTF/GLB
   * so we never accidentally drop an entire Blender catalog sheet into a map!
   */
  clonePropParts(slug: string, namePatterns: RegExp[]): THREE.Group | null {
    const src = this.props.get(slug);
    if (!src) return null;
    const group = new THREE.Group();
    src.updateMatrixWorld(true);
    let found = 0;
    src.traverse((obj) => {
      const nm = obj.name || '';
      if (!namePatterns.some((re) => re.test(nm))) return;
      if (!(obj as THREE.Mesh).isMesh) return;
      const part = obj.clone(true);
      // Reset local offset relative to catalog sheet so each piece centers cleanly at origin!
      part.position.set(0, 0, 0);
      part.rotation.copy(obj.rotation);
      part.scale.copy(obj.scale);
      part.castShadow = true;
      part.receiveShadow = true;
      group.add(part);
      found++;
    });
    return found > 0 ? group : null;
  }

  cloneFpWeapon(id: string): LoadedCharacterAsset | null {
    const src = this.fpWeapons.get(id);
    if (!src) return null;
    const scene = SkeletonUtils.clone(src.scene) as THREE.Group;
    scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return { scene, animations: src.animations };
  }

  /**
   * Extracts only the static high-poly PBR firearm subtree (`Gun_${id}`) from `fp/*.glb`,
   * excluding the skinned arms rig (`FPRig`/`FPArms`). Gives Armory & NPCs 19k–50k tri,
   * multi-texture PBR weapons!
   */
  cloneFpGunOnly(id: string): THREE.Group | null {
    const src = this.fpWeapons.get(id);
    if (!src) return null;
    const gunNode = src.scene.getObjectByName(`Gun_${id}`);
    if (!gunNode) return null;
    const wrapper = new THREE.Group();
    const gunClone = gunNode.clone(true);
    gunClone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    wrapper.add(gunClone);
    return wrapper;
  }

  cloneHqWeapon(id: string): THREE.Group | null {
    const src = this.hqWeapons.get(id);
    if (!src) return null;
    const clone = src.clone(true);
    clone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return clone;
  }

  cloneOptic(nodeName: 'HoloOptic' | 'MicroOptic' | 'ScopeOptic' | 'SniperOptic'): THREE.Object3D | null {
    if (!this.opticsRoot) return null;
    const node = this.opticsRoot.getObjectByName(nodeName);
    if (!node) return null;
    const clone = node.clone(true);
    clone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return clone;
  }

  cloneWeapon(id: string): THREE.Group | null {
    const src = this.weapons.get(id);
    if (!src) return null;
    let hasSkinned = false;
    src.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) hasSkinned = true; });
    const clone = (hasSkinned ? SkeletonUtils.clone(src) : src.clone(true)) as THREE.Group;
    clone.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        (o as THREE.Mesh).frustumCulled = false;
      }
    });
    return clone;
  }

  cloneCharacter(
    id: 'soldier' | 'soldier_mil' | 'soldier_tac' | 'zombie_hazmat' | 'boss_juggernaut' | 'boss_heavy'
  ): LoadedCharacterAsset | null {
    const src = this.characters.get(id);
    if (!src) return null;
    const scene = SkeletonUtils.clone(src.scene) as THREE.Group;
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
      }
    });
    return { scene, animations: src.animations };
  }
}
