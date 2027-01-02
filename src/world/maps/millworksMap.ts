import * as THREE from 'three';
import { BuiltMap, MapBuilder } from '../MapBuilder';
import { PhysicsWorld } from '../PhysicsWorld';
import { TextureLibrary } from '../../graphics/ProceduralTextures';
import { NavGraph } from '../NavGraph';
import { AssetManager } from '../../assets/AssetManager';
import { setUnifyEnvironment } from '../../graphics/MaterialUnify';

/**
 * SECTOR 04: MILLWORKS (PHOTOREAL OVERHAUL)
 * Abandoned overcast industrial compound with dense photo-scanned trees,
 * overgrown weeds, wrecked Crown Vic, UH-60 silhouette, half-open bay shutters,
 * fire escape, AC units, overhead crane, DecalAtlas leaks/graffiti/cracks,
 * rising smoke plume, and real-time planar wet puddle reflections!
 */
export function buildMillworksMap(
  physics: PhysicsWorld,
  textures: TextureLibrary,
  isBlackout = false,
  enablePlanar = true,
  shadowSize = 4096
): BuiltMap {
  const b = new MapBuilder(physics, textures);
  const nav = new NavGraph();
  const assets = AssetManager.get();

  const wallConc = assets.getTexture('Concrete047A') ?? textures.concreteFloor;
  const wallDark = assets.getTexture('Concrete047A') ?? textures.concreteFloor;
  const brickTex = assets.getTexture('Bricks097') ?? textures.weatheredBrick;
  const asphaltTex = assets.getTexture('Asphalt031') ?? textures.wetAsphalt;
  const groundTex = assets.getTexture('Ground110') ?? textures.concreteFloor;
  const metalWalk = assets.getTexture('MetalWalkway013') ?? textures.rustedSteel;

  setUnifyEnvironment(isBlackout ? 0.65 : 0.42, 0.0, [
    { minX: -18, maxX: 18, minY: 0, maxY: 8.5, minZ: -22, maxZ: 8 },
  ]);

  // Strictly disjoint non-overlapping ground slabs at y=0 (ZERO coplanar z-fighting!)
  // Factory interior: x ∈ [-18, +18], z ∈ [-22, +8]
  b.addFloor(0, 0, -7, 36, 30, wallDark, 'concrete', 5.0, 0.5, false, 0x9c9e9a);
  // Front wet asphalt courtyard: x ∈ [-35, +35], z ∈ [+8, +29]
  b.addFloor(0, 0, 18.5, 70, 21, asphaltTex, 'asphalt', 4.6, 0.4, false, 0x9aa0a6);
  // Rear service alley: x ∈ [-18, +18], z ∈ [-29, -22]
  b.addFloor(0, 0, -25.5, 36, 7, groundTex, 'concrete', 5.2, 0.5, false, 0x8d8e8a);
  // West & East perimeter alleys: x ∈ [-35, -18] & [+18, +35], z ∈ [-29, +8]
  b.addFloor(-26.5, 0, -10.5, 17, 37, groundTex, 'concrete', 5.2, 0.4, false, 0x8d8e8a);
  b.addFloor(26.5, 0, -10.5, 17, 37, groundTex, 'concrete', 5.2, 0.4, false, 0x8d8e8a);

  // Outer perimeter compound walls with buttress pilasters & coping caps (never flat dark slabs!)
  b.addBox(0, 2.9, -29, 70, 5.8, 0.7, wallConc, 'concrete', { tileSize: 5.5, color: 0xa2a6aa });
  b.addBox(0, 2.9, 29, 70, 5.8, 0.7, wallConc, 'concrete', { tileSize: 5.5, color: 0xa2a6aa });
  b.addBox(-35, 2.9, 0, 0.7, 5.8, 58, wallConc, 'concrete', { tileSize: 5.5, color: 0xa2a6aa });
  b.addBox(35, 2.9, 0, 0.7, 5.8, 58, wallConc, 'concrete', { tileSize: 5.5, color: 0xa2a6aa });
  for (const wx of [-28, -18, -8, 8, 18, 28]) {
    b.addBox(wx, 2.9, -28.55, 0.65, 5.8, 0.35, wallDark, 'concrete', { tileSize: 4.5, color: 0x808488, collide: false });
    b.addBox(wx, 2.9, 28.55, 0.65, 5.8, 0.35, wallDark, 'concrete', { tileSize: 4.5, color: 0x808488, collide: false });
  }
  for (const wz of [-20, -10, 0, 10, 20]) {
    b.addBox(-34.55, 2.9, wz, 0.35, 5.8, 0.65, wallDark, 'concrete', { tileSize: 4.5, color: 0x808488, collide: false });
    b.addBox(34.55, 2.9, wz, 0.35, 5.8, 0.65, wallDark, 'concrete', { tileSize: 4.5, color: 0x808488, collide: false });
  }
  b.addBox(0, 5.9, -29, 70.6, 0.22, 0.92, wallDark, 'concrete', { tileSize: 5.0, color: 0x62666b, collide: false });
  b.addBox(0, 5.9, 29, 70.6, 0.22, 0.92, wallDark, 'concrete', { tileSize: 5.0, color: 0x62666b, collide: false });
  b.addBox(-35, 5.9, 0, 0.92, 0.22, 58.6, wallDark, 'concrete', { tileSize: 5.0, color: 0x62666b, collide: false });
  b.addBox(35, 5.9, 0, 0.92, 0.22, 58.6, wallDark, 'concrete', { tileSize: 5.0, color: 0x62666b, collide: false });

  // Central Factory Turbine Hall (x: -18..18, z: -22..8, height 8.2m) — muted weathered concrete (NOT chalky white!)
  b.addWallWithDoor(-18, 0, -7, 30, 8.2, 0.55, 'z', 4, 4.2, 3.8, brickTex, 'concrete', 3.2, 0x7a7068);
  b.addWallWithDoor(18, 0, -7, 30, 8.2, 0.55, 'z', -4, 4.2, 3.8, brickTex, 'concrete', 3.2, 0x7a7068);
  b.addWallWithDoor(0, 0, -22, 36, 8.2, 0.55, 'x', 0, 5.2, 4.0, wallConc, 'concrete', 5.5, 0x7c8078);
  b.addWallWithDoor(-9, 0, 8, 18, 8.2, 0.55, 'x', 0, 4.6, 4.0, wallConc, 'concrete', 5.8, 0x7c8078);
  b.addWallWithDoor(9, 0, 8, 18, 8.2, 0.55, 'x', 0, 4.6, 4.0, wallConc, 'concrete', 5.8, 0x7c8078);

  // Architectural buttress pilasters, roof parapet, awnings, struts, HVAC
  for (const px of [-17.5, -12, -6, 0, 6, 12, 17.5]) {
    b.addBox(px, 4.1, 8.45, 0.55, 8.2, 0.42, wallDark, 'concrete', { tileSize: 5.0, color: 0x767a7f });
  }
  b.addBox(0, 8.35, 8.42, 36.8, 0.38, 0.72, textures.rustedSteel, 'metal', { color: 0x3b3f44 });
  b.addBox(-9, 4.35, 9.15, 5.6, 0.16, 1.85, textures.rustedSteel, 'metal', { color: 0x45494d });
  b.addBox(9, 4.35, 9.15, 5.6, 0.16, 1.85, textures.rustedSteel, 'metal', { color: 0x45494d });
  const strutMat = new THREE.MeshStandardMaterial({ color: 0x2a2d32, metalness: 0.78, roughness: 0.45 });
  for (const sx of [-11.3, -6.7, 6.7, 11.3]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 0.1), strutMat);
    strut.position.set(sx, 3.85, 8.95);
    strut.rotation.x = 0.65;
    b.group.add(strut);
  }
  // Rooftop industrial HVAC & pipes
  b.addBox(-12, 9.0, 4, 3.4, 1.25, 2.2, textures.rustedSteel, 'metal', { color: 0x525860, collide: false });
  b.addBox(11, 8.9, 2.5, 2.8, 1.05, 1.8, textures.rustedSteel, 'metal', { color: 0x4c525a, collide: false });
  b.addCleanAirduct(-4, 8.2, 6.8, 6.2, 1.1, 0.65, Math.PI / 2);
  b.addCleanAirduct(4, 8.2, 6.8, 6.2, 1.1, 0.65, Math.PI / 2);

  // Asymmetric weathered bay shutters + steel roll-box headers (ZERO floating posters in right bay!)
  const bayShut = b.addProp('bay_shutter', -9, 2.5, 8.15, 0, 1.05, false, 'metal');
  const rollDoor = b.addProp('bay_shutter', 9, 2.98, 8.15, 0, 1.05, false, 'metal');
  for (const sh of [bayShut, rollDoor]) {
    if (!sh) continue;
    sh.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshStandardMaterial)?.color) {
        m.material = (m.material as THREE.MeshStandardMaterial).clone();
        (m.material as THREE.MeshStandardMaterial).color.multiplyScalar(0.52);
      }
    });
  }
  const hdrMat = new THREE.MeshStandardMaterial({ color: 0x202429, metalness: 0.65, roughness: 0.55 });
  for (const hx of [-9, 9]) {
    const hdr = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.44, 0.42), hdrMat);
    hdr.position.set(hx, 4.15, 8.28);
    b.group.add(hdr);
  }
  // Asymmetric weathered AC units (breaks copy-paste mirrored symmetry!)
  b.addProp('exterior_aircon_unit', -14.8, 5.1, 8.55, 0, 1.25, false, 'metal');
  b.addProp('exterior_aircon_unit', 3.4, 5.4, 8.55, 0, 1.15, false, 'metal');
  b.addProp('exterior_aircon_unit', 14.2, 4.5, 8.55, 0, 1.22, false, 'metal');
  b.addProp('security_light', -9, 4.75, 8.52, 0, 1.15, false, 'metal');
  b.addProp('security_light', 9, 4.75, 8.52, 0, 1.15, false, 'metal');
  b.addProp('utility_box_01', -2.6, 1.1, 8.38, 0, 1.2, false, 'metal');
  b.addProp('utility_box_02', 2.8, 1.1, 8.38, 0, 1.2, false, 'metal');
  b.addCleanPipeRun(-17.2, 0, 8.65, 6.2, 0);
  b.addProp('overhead_crane', 0, 5.8, -8.5, 0, 0.9, false, 'metal');

  // Authentic dark Leaking003 water-runoff streaks under roofline, AC brackets & interior walls!
  for (const [lx, lw, lh, op] of [[-14.8, 2.2, 3.8, 0.85], [-8.4, 2.8, 3.4, 0.72], [-2.5, 2.0, 4.0, 0.78], [3.4, 2.4, 3.6, 0.82], [10.2, 2.6, 3.4, 0.76], [14.5, 2.2, 4.0, 0.80]]) {
    b.addLeakDecal(lx, 6.1, 8.29, lw, lh, 0, op, 0x20231e);
  }
  b.addLeakDecal(-14.8, 3.6, 8.30, 1.4, 2.4, 0, 0.78, 0x22201b);
  b.addLeakDecal(3.4, 3.9, 8.30, 1.3, 2.4, 0, 0.78, 0x22201b);
  // Interior leak streaks & clean wall-mounted pipe run (keeps west doorway completely clear!)
  for (const ix of [-12, -4, 4, 12]) {
    b.addLeakDecal(ix, 5.6, -21.70, 2.4, 4.2, 0, 0.82, 0x1e211c);
  }
  b.addCleanPipeRun(-17.45, 0, -14.0, 6.0, Math.PI / 2);
  b.addProp('barrel_stove', -8.0, 0, -5.5, 0.4, 1.15, true, 'metal');
  b.addProp('cardboard_box_01', 6.8, 0, -5.2, 0.25, 1.25, false, 'wood');
  // Subtle oil/crack floor decals + dense rubble piles breaking flat asphalt!
  b.addRubbleCluster(-5.2, 0, 11.2, 1.8, 10);
  b.addRubbleCluster(4.8, 0, 12.6, 1.6, 9);
  b.addRubbleCluster(-1.2, 0, 16.5, 2.0, 11);
  b.addRubbleCluster(10.8, 0, 14.2, 1.5, 8);
  b.addRubbleCluster(-5.0, 0, -2.5, 1.8, 9);
  b.addRubbleCluster(4.2, 0, -9.8, 2.0, 10);
  // Rich foreground decay right in front of the player's boots
  b.addRubbleCluster(-3.8, 0, 18.8, 1.8, 10);
  b.addRubbleCluster(2.2, 0, 18.4, 1.5, 9);
  b.addRubbleCluster(-0.4, 0, 20.1, 1.6, 8);

  // Split Roof with open central Skylight Bay -> real raymarched Godrays + soft Fresnel shafts!
  b.addBox(0, 8.2, -16.5, 36.6, 0.45, 11.2, wallDark, 'concrete', { tileSize: 5.5, color: 0x626668 });
  b.addBox(0, 8.2, 2.5, 36.6, 0.45, 11.2, wallDark, 'concrete', { tileSize: 5.5, color: 0x626668 });
  for (const bx of [-12, -4, 4, 12]) {
    b.addBox(bx, 8.15, -7, 0.45, 0.55, 8.4, textures.rustedSteel, 'metal');
  }
  // Skylight steel truss cross-mullions & perimeter roof curbs (zero floating beams!)
  for (const tz of [-10, -7, -4]) {
    b.addBox(0, 8.15, tz, 35.6, 0.20, 0.22, textures.rustedSteel, 'metal', { collide: false });
  }
  b.addBox(0, 8.28, -10.9, 36.2, 0.34, 0.28, textures.rustedSteel, 'metal', { collide: false });
  b.addBox(0, 8.28, -3.1, 36.2, 0.34, 0.28, textures.rustedSteel, 'metal', { collide: false });
  if (!isBlackout) {
    b.addGodRayShaft(-7.5, 8.0, -7, 8.0, 4.8, 0xf2f6fa, 0.11);
    b.addGodRayShaft(6.0, 8.0, -7, 8.0, 4.8, 0xf2eee4, 0.095);
  }

  // Structural interior pillars & 2nd floor steel catwalks
  for (const px of [-9, 9]) {
    for (const pz of [-15, -7, 1]) {
      b.addBox(px, 4.1, pz, 0.9, 8.2, 0.9, wallDark, 'concrete', { tileSize: 4.5 });
    }
  }
  // Disjoint second-floor steel catwalks (back z ∈ [-20.75, -16.25], sides z ∈ [-16.25, +0.2] meeting ramps flush!)
  b.addFloor(0, 3.8, -18.5, 34, 4.5, metalWalk, 'metal', 2.4, 0.25);
  b.addFloor(-14.5, 3.8, -8.025, 5.0, 16.45, metalWalk, 'metal', 2.4, 0.25);
  b.addFloor(14.5, 3.8, -8.025, 5.0, 16.45, metalWalk, 'metal', 2.4, 0.25);
  // Matte dark steel mezzanine fascia trim (kills underside moiré) & safety handrails!
  const railMat = new THREE.MeshStandardMaterial({ color: 0x262a2e, metalness: 0.45, roughness: 0.88 });
  for (const s of [-1, 1]) {
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.22, 16.55), railMat);
    fascia.position.set(s * 14.5, 3.55, -8.025);
    b.group.add(fascia);
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 16.45), railMat);
    topRail.position.set(s * 12.1, 4.78, -8.025);
    b.group.add(topRail);
    const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 16.45), railMat);
    midRail.position.set(s * 12.1, 4.30, -8.025);
    b.group.add(midRail);
    for (let pz = -16; pz <= 0.2; pz += 2.7) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 0.06), railMat);
      post.position.set(s * 12.1, 4.30, pz);
      b.group.add(post);
    }
    // Grounded vertical steel I-beam columns supporting the mezzanine slabs
    for (const cz of [-15, -7.5, 0.0]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.6, 0.22), railMat);
      col.position.set(s * 12.1, 1.8, cz);
      col.castShadow = true;
      col.receiveShadow = true;
      b.group.add(col);
    }
  }
  // Ramps bolt flush to catwalk edge z=+0.2 (y=3.8) down to factory floor z=+7.0 (y=0) — ZERO slab clipping!
  b.addRamp(-14.5, 3.8, 0, 3.6, 3.4, 6.8, 'z', metalWalk, 'metal');
  b.addRamp(14.5, 3.8, 0, 3.6, 3.4, 6.8, 'z', metalWalk, 'metal');
  b.addBox(0, 4.3, -16.3, 24, 0.95, 0.14, textures.rustedSteel, 'metal');

  // Heavy cover inside turbine hall
  b.addShippingContainer(0, 0, -7, 'blue', Math.PI / 2);
  b.addCrateStack(-6, 0, -12, 3);
  b.addCrateStack(5.5, 0, -2, 2);
  b.addSandbagWall(-4.5, 0, 3.5, 4.2, 'x');
  b.addSandbagWall(4.5, 0, -12.5, 4.0, 'z');
  b.addExplosiveBarrel(-3.5, 0, -4.5);
  b.addExplosiveBarrel(6.5, 0, -8.5);
  b.addExplosiveBarrel(0.5, 3.8, -18.2);

  // Exterior courtyard cover & dense photogrammetric clutter (with solid collision!)
  b.addShippingContainer(-14, 0, 18.5, 'red', Math.PI / 2);
  b.addShippingContainer(14, 0, 18.5, 'olive', Math.PI / 2);
  b.addShippingContainer(-26, 0, 4, 'blue', 0);
  b.addShippingContainer(26, 0, -4, 'red', 0);
  b.addShippingContainer(26, 0, -16, 'olive', 0);
  // Rear & side alley tactical cover so perimeter corridors feel grounded & playable
  b.addCrateStack(-24.5, 0, -14, 2);
  b.addSandbagWall(-24.5, 0, -6.5, 3.6, 'x');
  b.addCrateStack(24.5, 0, 6.5, 2);
  b.addSandbagWall(25.5, 0, 13.5, 3.2, 'x');
  b.addCrateStack(-8.5, 0, -25.5, 2);
  b.addSandbagWall(8.5, 0, -25.5, 3.6, 'z');
  b.addRubbleCluster(-25, 0, -18, 1.8, 8);
  b.addRubbleCluster(25, 0, 10, 1.6, 8);
  b.addRubbleCluster(0, 0, -25.5, 2.0, 9);
  b.addSandbagWall(-1.2, 0, 16.8, 3.2, 'x');
  b.addSandbagWall(2.8, 0, 17.8, 2.6, 'x');
  b.addBurnedCar(7.5, 0, 21.5, 0.42);
  b.addProp('portable_generator', -5.8, 0, 10.6, 0.4, 1.35, true, 'metal');
  b.addProp('Barrel_01', 4.8, 0, 9.8, 0, 1.1, true, 'metal');
  b.addProp('Barrel_02', 5.6, 0, 10.3, 1.2, 1.08, true, 'metal');
  b.addProp('barrel_stove', -10.8, 0, 12.2, 0.3, 1.15, true, 'metal');
  b.addProp('old_tyre', -4.2, 0, 10.4, 0.8, 1.15, true, 'concrete');
  b.addProp('old_tyre', -3.6, 0, 10.8, -0.5, 1.15, true, 'concrete');
  b.addProp('old_tyre', 12.2, 0, 10.5, 0.2, 1.15, true, 'concrete');
  b.addProp('rusted_wheel_rim_01', 6.4, 0, 15.2, 0.7, 1.15, false, 'metal');
  b.addProp('propane_tank', -13.2, 0, 9.4, 0.4, 1.1, true, 'metal');
  b.addProp('metal_trash_can', 12.5, 0, 9.3, -0.2, 1.1, true, 'metal');
  b.addProp('cardboard_box_01', -11.6, 0, 9.5, 0.6, 1.2, true, 'wood');
  b.addProp('cardboard_box_01', 11.4, 0, 9.6, -0.4, 1.15, true, 'wood');
  b.addProp('wooden_crate_02', -4.4, 0, 14.8, 0.25, 1.2, true, 'wood');
  b.addProp('ammo_box', -3.6, 0, 15.6, -0.3, 1.4, false, 'metal');
  b.addProp('cement_bag', 5.2, 0, 15.5, 0.4, 1.25, false, 'concrete');
  b.addProp('medical_box', -1.8, 0, 16.4, 0.35, 1.3, false, 'metal');
  b.addProp('metal_jerrycan_green', 2.4, 0, 16.2, -0.6, 1.2, false, 'metal');
  b.addProp('trashbag', -12.6, 0, 9.2, 0.3, 1.25, false, 'concrete');
  b.addProp('trashbag', -13.1, 0, 9.5, 1.5, 1.1, false, 'concrete');
  b.addProp('water_manhole_cover', -1.5, 0.005, 13.8, 0, 1.0, false, 'metal');
  b.addProp('water_manhole_cover', 5.5, 0.005, 12.8, 0.5, 1.0, false, 'metal');
  // Grounded steel utility poles WITH collision terminating overhead cables cleanly
  b.addUtilityPole(-18.5, 0, 16.5, 5.4);
  b.addUtilityPole(18.5, 0, 16.5, 5.4);
  // Clean straight chain-link fence runs with bullet-passable collision (zero catalog clutter!)
  b.addCleanChainlinkFence(-10.5, 0, 26.8, 3, 0, true);
  b.addCleanChainlinkFence(10.5, 0, 26.8, 3, 0, true);
  // Individual boulders with solid collision (no 6-rock spread catalog!)
  b.addPropParts('rock_moss_set_01', [/rock01$/], -17.0, 0, 13.5, 0.8, 0.9, true, 'concrete');
  b.addPropParts('rock_moss_set_01', [/rock02$/], 16.8, 0, 14.0, 2.1, 0.85, true, 'concrete');
  b.addExplosiveBarrel(-9.5, 0, 19.5);
  b.addExplosiveBarrel(22, 0, 6);

  // Overhead cables
  b.addCable([-18.5, 5.1, 16.5], [-17.5, 6.2, 8.5], 0.85);
  b.addCable([18.5, 5.1, 16.5], [17.5, 6.2, 8.5], 0.85);
  b.addCable([-17.5, 6.2, 8.5], [0, 6.5, 8.5], 0.55);
  b.addCable([0, 6.5, 8.5], [17.5, 6.2, 8.5], 0.55);

  // Billowing smoke plume + dense photo-scanned forest backdrop (removed tall uh60 whose tail poked above wall in fog)
  b.addRealisticTree(28, 0, -34, 15.2, false, 0x525d49);
  b.addSmokePlume(-22, 6, -34, 18, 0.42);
  b.addSmokePlume(18, 3, -38, 15, 0.36);

  // Dense photo-scanned Orchard forest ringing the industrial compound (~480 tris/tree, ZERO GPU stall!)
  const treeSpots: Array<[number, number, number, number, boolean]> = [
    [-30, -34, 14.5, 0x5c6652, false], [-21, -35, 16.0, 0x4f5a46, false],
    [-12, -37, 13.8, 0x67705b, false], [-3, -36, 15.2, 0x545f4a, false],
    [7, -36, 14.8, 0x5e6854, false], [17, -35, 16.5, 0x4c5644, false],
    [26, -34, 13.5, 0x626c56, false], [34, -32, 15.0, 0x525d49, false],
    [-38, -22, 14.0, 0x58624d, false], [-39, -10, 15.6, 0x4d5745, false],
    [-38, 4, 14.2, 0x626d56, false], [-37, 18, 13.4, 0x555f4c, false],
    [38, -20, 15.0, 0x525d48, false], [39, -8, 14.2, 0x616b55, false],
    [38, 6, 15.8, 0x4e5846, false], [37, 18, 13.6, 0x5a644f, false],
    [-27, 15, 11.2, 0x5f6954, true], [27, 15, 11.8, 0x525c48, true],
    [-28, -14, 12.6, 0x58624e, true], [28, -14, 12.2, 0x4f5946, true],
    [-29, 24, 10.6, 0x606b54, false], [29, 24, 10.8, 0x56604b, false],
  ];
  for (const [tx, tz, h, tint, sh] of treeSpots) {
    b.addRealisticTree(tx, 0, tz, h, sh, tint);
  }

  // Overgrown bushes, ferns & weeds kept strictly along wall foundations/curbs (ZERO weeds in open wet asphalt!)
  const weedSpots: Array<[string, number, number, number]> = [
    ['shrub_02', -16.8, 9.0, 1.1], ['shrub_02', 16.5, 9.0, 1.15],
    ['shrub_02', -18.8, 15.6, 0.95], ['shrub_02', 18.8, 15.6, 1.0],
    ['fern_02', -14.8, 8.9, 1.15], ['fern_02', 14.8, 8.9, 1.15],
    ['weed_plant_02', -18.4, 10.8, 1.3], ['weed_plant_02', 18.4, 10.8, 1.3],
    ['weed_plant_02', -12.6, 28.0, 1.4], ['weed_plant_02', 12.6, 28.0, 1.4],
    ['grass_medium_01', -15.8, 8.8, 1.5], ['grass_medium_02', 15.8, 8.8, 1.5],
    ['grass_medium_01', -10.5, 8.7, 1.4], ['grass_medium_02', 10.5, 8.7, 1.4],
    ['grass_medium_01', -5.8, 8.7, 1.3], ['grass_medium_02', 5.8, 8.7, 1.3],
    ['grass_medium_01', -20.5, 28.1, 1.7], ['grass_medium_02', 20.5, 28.1, 1.7],
    ['grass_medium_01', -34.0, 14.0, 1.6], ['grass_medium_02', 34.0, 14.0, 1.6],
    ['weed_plant_02', -0.8, 8.7, 1.2], ['grass_medium_01', 0.8, 8.7, 1.2],
  ];
  for (const [slug, wx, wz, sc] of weedSpots) {
    b.addFoliage(slug, wx, 0, wz, sc, Math.random() * Math.PI * 2, false);
  }

  // Real-time feathered organic planar wet puddles mirroring the blown-out white sky, trees & factory facade!
  b.addWetPuddle(-2.8, 0.02, 18.2, 6.2, 4.4, 0.92, enablePlanar);
  b.addWetPuddle(-2.2, 0.02, 13.2, 7.5, 5.2, 0.9, enablePlanar);
  b.addWetPuddle(6.5, 0.02, 13.8, 4.8, 3.6, 0.8, false);
  b.addWetPuddle(0.5, 0.015, -6.5, 6.8, 5.0, 0.92, enablePlanar);

  b.addSupplyTerminal(-12.5, 0, 12.2);

  // Light Zones
  physics.addLightZone({
    minX: -18, maxX: 18, minY: 0, maxY: 8.5, minZ: -22, maxZ: 8,
    indoor: true,
    brightness: isBlackout ? 0.20 : 0.48,
  });
  physics.addLightZone({
    minX: -35, maxX: 35, minY: 0, maxY: 16, minZ: 8, maxZ: 29,
    indoor: false,
    brightness: isBlackout ? 0.30 : 1.25,
  });

  // Interior fixtures
  b.addFixtureLight(-10, 7.8, -14, 0xd8e8fa, isBlackout ? 2.5 : 14, 18, 'fluorescent', 0.8);
  b.addFixtureLight(10, 7.8, -14, 0xd8e8fa, isBlackout ? 2.0 : 12, 18, 'fluorescent', 0);
  b.addFixtureLight(-10, 7.8, 2, 0xf2dfc2, isBlackout ? 2.0 : 11, 16, 'fluorescent', 0);
  b.addFixtureLight(10, 7.8, 2, 0xd8e8fa, isBlackout ? 1.8 : 11, 16, 'fluorescent', 2.2);
  b.addFixtureLight(0, 3.6, -18.5, 0xff5a45, isBlackout ? 4.0 : 6.5, 11, 'emergency', 1.4);
  b.addFixtureLight(-9, 5.0, 9.0, 0xffd28e, isBlackout ? 3.5 : 8.5, 14, 'sodium', 0);
  b.addFixtureLight(9, 5.0, 9.0, 0xffd28e, isBlackout ? 3.5 : 8.5, 14, 'sodium', 0.9);

  // Overcast Bodycam/Unrecord sky illumination + crisp dark shadow contrast!
  const leftBounce = new THREE.DirectionalLight(0x8fa4bc, isBlackout ? 0.12 : 0.16);
  leftBounce.position.set(-26, 16, 22);
  b.group.add(leftBounce);

  const hemiLight = new THREE.HemisphereLight(
    isBlackout ? 0x1a2230 : 0xb8c4d2,
    isBlackout ? 0x0b0d10 : 0x262b30,
    isBlackout ? 0.20 : 0.28
  );
  b.group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(isBlackout ? 0x4b6480 : 0xf4f6f9, isBlackout ? 0.34 : 2.15);
  sunLight.position.set(34, 22, 18);
  sunLight.castShadow = true;
  const clampedShadow = Math.min(4096, Math.max(512, shadowSize));
  sunLight.shadow.mapSize.set(clampedShadow, clampedShadow);
  sunLight.shadow.camera.left = -36;
  sunLight.shadow.camera.right = 36;
  sunLight.shadow.camera.top = 36;
  sunLight.shadow.camera.bottom = -36;
  sunLight.shadow.camera.near = 2;
  sunLight.shadow.camera.far = 105;
  sunLight.shadow.bias = -0.00035;
  sunLight.shadow.normalBias = 0.035;
  b.group.add(sunLight);

  const dustSystem = b.createDustParticles(54, 46, 8, 280);
  (dustSystem.material as THREE.PointsMaterial).size = 0.055;
  (dustSystem.material as THREE.PointsMaterial).opacity = 0.08;

  // Physics-verified multi-floor navmesh (zero edges cross walls, containers, trees, or props!)
  const coverHints: Array<[number, number, number, boolean]> = [
    // Explicit turbine hall doorway center portals
    [-9, 0, 8, false], [9, 0, 8, false], [-18, 0, -3, false], [18, 0, -11, false], [0, 0, -22, false],
    // Tactical cover & flanking anchor points
    [-22, 0, 24, false], [-10, 0, 24, true], [0, 0, 24, false], [10, 0, 24, true], [22, 0, 24, false],
    [-18, 0, 13, false], [-8, 0, 13, true], [0, 0, 14, true], [8, 0, 13, true], [18, 0, 13, false],
    [-28, 0, 12, false], [-23, 0, 4, true], [-28, 0, -6, false], [-23, 0, -16, true], [-28, 0, -24, false],
    [28, 0, 12, false], [23, 0, 4, true], [28, 0, -6, false], [23, 0, -16, true], [28, 0, -24, false],
    [-10, 0, 4, true], [-3, 0, 4, true], [4, 0, 4, true], [10, 0, 4, true],
    [-10, 0, -3, false], [-4, 0, -3, true], [4, 0, -3, true], [10, 0, -3, false],
    [-10, 0, -12, true], [-3, 0, -12, true], [3, 0, -12, true], [10, 0, -12, true],
    [-6, 0, -19, false], [0, 0, -19, false], [6, 0, -19, false],
    [-16, 0, -26, false], [0, 0, -26, false], [16, 0, -26, false],
    [-14.5, 3.8, -4, true], [-14.5, 3.8, -14, true], [-8, 3.8, -18.5, true], [0, 3.8, -18.5, true], [8, 3.8, -18.5, true], [14.5, 3.8, -14, true], [14.5, 3.8, -4, true],
  ];
  nav.buildFromPhysics(physics, {
    minX: -33,
    maxX: 33,
    minZ: -27.5,
    maxZ: 27.5,
    step: 2.2,
    levels: [0, 3.8],
    clearanceRadius: 0.45,
    coverHints,
  });

  return {
    id: 'millworks',
    name: 'SECTOR 04: MILLWORKS',
    mood: isBlackout ? 'duskRain' : 'overcast',
    group: b.group,
    alphaSpawns: [
      new THREE.Vector3(-1.5, 0.1, 21.5),
      new THREE.Vector3(-5.8, 0.1, 18.2),
      new THREE.Vector3(3.8, 0.1, 18.2),
      new THREE.Vector3(-9.5, 0.1, 22.5),
      new THREE.Vector3(8.5, 0.1, 22.5),
    ],
    syndicateSpawns: [
      new THREE.Vector3(-6, 0.1, -25.5),
      new THREE.Vector3(0, 0.1, -26),
      new THREE.Vector3(6, 0.1, -25.5),
      new THREE.Vector3(-14, 0.1, -25.5),
      new THREE.Vector3(14, 0.1, -25.5),
    ],
    zombieSpawns: [
      new THREE.Vector3(-29, 0.1, -22),
      new THREE.Vector3(29, 0.1, -22),
      new THREE.Vector3(0, 0.1, -26.5),
      new THREE.Vector3(-30, 0.1, 8),
      new THREE.Vector3(30, 0.1, 8),
      new THREE.Vector3(-20, 0.1, 25),
      new THREE.Vector3(20, 0.1, 25),
    ],
    ffaSpawns: [
      new THREE.Vector3(-28, 0.1, 22),
      new THREE.Vector3(28, 0.1, 22),
      new THREE.Vector3(-28, 0.1, -22),
      new THREE.Vector3(28, 0.1, -22),
      new THREE.Vector3(0, 0.1, 14),
      new THREE.Vector3(0, 0.1, -18),
      new THREE.Vector3(-12, 0.1, -4),
      new THREE.Vector3(12, 0.1, -4),
    ],
    supplyCratePos: new THREE.Vector3(0, 0, 12.5),
    barrels: b.barrels,
    flickerLights: b.flickerLights,
    sunLight,
    hemiLight,
    rainSystem: null,
    dustSystem,
    steelTargets: b.steelTargets,
    smokePlumes: b.smokePlumes,
    defaultBrightness: isBlackout ? 0.3 : 1.0,
    hasRain: false,
    nav,
  };
}
