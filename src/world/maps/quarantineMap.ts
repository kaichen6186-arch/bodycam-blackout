import * as THREE from 'three';
import { BuiltMap, MapBuilder } from '../MapBuilder';
import { PhysicsWorld } from '../PhysicsWorld';
import { TextureLibrary } from '../../graphics/ProceduralTextures';
import { NavGraph } from '../NavGraph';
import { AssetManager } from '../../assets/AssetManager';
import { setUnifyEnvironment } from '../../graphics/MaterialUnify';

/**
 * SITE 19: SUBWAY BUNKER (PHOTOREAL OVERHAUL)
 * Grimy underground metro station with overhead air ducts, hanging industrial lamps,
 * WetFloorSign, debris/cardboard/tyres, DecalAtlas leaks & graffiti, warm amber
 * subway cars, crimson zombie silhouette rim backlight, and shadow-casting flashlight.
 */
export function buildQuarantineMap(
  physics: PhysicsWorld,
  textures: TextureLibrary,
  isBlackout = false,
  _enablePlanar = false,
  _shadowSize = 2048
): BuiltMap {
  const b = new MapBuilder(physics, textures);
  const nav = new NavGraph();
  const assets = AssetManager.get();

  const wallTex = assets.getTexture('Concrete047A') ?? textures.concreteFloor;
  // Use grimy Concrete047A instead of glossy linear-striped Concrete048 (kills bowling-alley streak & peanut glare!)
  const floorTex = assets.getTexture('Concrete047A') ?? textures.concreteFloor;

  setUnifyEnvironment(0.45, 0.0, [
    { minX: -30, maxX: 30, minY: 0, maxY: 6.2, minZ: -22, maxZ: 22 },
  ]);

  b.addFloor(0, 0, 0, 60, 44, floorTex, 'concrete', 5.2, 0.5, false, 0x5c6064);

  const ceilMesh = b.addBox(0, 6.2, 0, 60.8, 0.5, 44.8, wallTex, 'concrete', {
    tileSize: 6.5, castShadow: false, roughness: 0.94, metalness: 0.02, color: 0x5c6670,
  });
  const ceilMat = ceilMesh.material as THREE.MeshStandardMaterial;
  ceilMat.roughness = 0.94;
  ceilMat.metalness = 0.02;
  ceilMat.envMapIntensity = 0.25;
  ceilMat.needsUpdate = true;

  for (const gz of [-14, -7, 0, 7, 14]) {
    b.addBox(0, 5.75, gz, 59, 0.36, 0.42, textures.rustedSteel, 'metal', { color: 0x32373c, castShadow: false, collide: false });
  }

  // Clean continuous overhead industrial HVAC ductwork running down the subway concourse
  b.addCleanAirduct(-3.6, 5.25, -4, 7.6, 0.85, 0.48, 0);
  b.addCleanAirduct(-3.6, 5.25, 4, 7.6, 0.85, 0.48, 0);
  b.addCleanAirduct(3.6, 5.25, -4, 7.6, 0.85, 0.48, 0);
  b.addCleanAirduct(3.6, 5.25, 4, 7.6, 0.85, 0.48, 0);

  // Outer bunker walls
  b.addBox(0, 3.0, -22, 60, 6.0, 0.8, wallTex, 'concrete', { tileSize: 4.5, color: 0x6c7278 });
  b.addBox(0, 3.0, 22, 60, 6.0, 0.8, wallTex, 'concrete', { tileSize: 4.5, color: 0x6c7278 });
  b.addBox(-30, 3.0, 0, 0.8, 6.0, 44, wallTex, 'concrete', { tileSize: 4.5, color: 0x6c7278 });
  b.addBox(30, 3.0, 0, 0.8, 6.0, 44, wallTex, 'concrete', { tileSize: 4.5, color: 0x6c7278 });

  // Framing structural pillars with authentic Leaking003 water runoff stains (NO yellow/red cartoon triangles!)
  for (const px of [-16, -4.6, 4.6, 16]) {
    for (const pz of [-8.5, 8.5]) {
      b.addBox(px, 3.0, pz, 1.05, 6.0, 1.05, wallTex, 'concrete', { tileSize: 4.2, color: 0x6c7278 });
      b.addLeakDecal(px, 3.2, pz + 0.54, 0.95, 3.4, 0, 0.62, 0x3a3d38);
    }
  }
  b.addLeakDecal(-1.2, 3.4, -13.7, 2.8, 3.6, 0, 0.65, 0x3a3d38);
  b.addLeakDecal(7.5, 3.2, -13.7, 2.6, 3.4, 0, 0.60, 0x3a3d38);
  b.addRubbleCluster(-2.8, 0, 3.5, 2.0, 10);
  b.addRubbleCluster(2.6, 0, -2.5, 1.8, 9);
  b.addRubbleCluster(-1.2, 0, -7.8, 2.2, 11);
  b.addRubbleCluster(4.2, 0, 7.2, 1.6, 8);
  b.addRubbleCluster(-3.4, 0, 8.6, 1.4, 9);
  b.addRubbleCluster(1.8, 0, 6.8, 1.5, 8);

  // Two enterable rusted Subway Cars
  b.addSubwayCar(-10.5, 0, 0);
  b.addSubwayCar(10.5, 0, 0);

  // Side Containment Control Rooms
  b.addWallWithDoor(-10, 0, -14, 18, 6.0, 0.45, 'x', 2, 3.4, 2.8, wallTex, 'concrete', 5.0);
  b.addWallWithDoor(10, 0, -14, 18, 6.0, 0.45, 'x', -2, 3.4, 2.8, wallTex, 'concrete', 5.0);
  b.addWallWithDoor(-10, 0, 14, 18, 6.0, 0.45, 'x', 2, 3.4, 2.8, wallTex, 'concrete', 5.0);
  b.addWallWithDoor(10, 0, 14, 18, 6.0, 0.45, 'x', -2, 3.4, 2.8, wallTex, 'concrete', 5.0);

  // Floor dampness handled purely via MaterialUnify world-space FBM (ZERO glowing oval puddle pancakes!)
  b.addSandbagWall(-3.6, 0, 9.2, 3.2, 'x');
  b.addSandbagWall(3.6, 0, -9.2, 3.2, 'x');
  b.addCrateStack(-22, 0, -5, 3);
  b.addCrateStack(22, 0, 5, 3);
  b.addExplosiveBarrel(-3.5, 0, 5.2);
  b.addExplosiveBarrel(3.5, 0, -5.2);
  b.addExplosiveBarrel(-18, 0, 8.5);
  b.addExplosiveBarrel(18, 0, -8.5);

  b.addSupplyTerminal(0, 0, 18.5);

  // Rich underground subway clutter & weathered WetFloorSign (never glows radioactively!)
  const wfs = b.addProp('WetFloorSign_01', -2.1, 0, 6.4, 0.45, 1.15, false, 'metal');
  if (wfs) {
    wfs.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshStandardMaterial)?.color) {
        const cm = (m.material as THREE.MeshStandardMaterial).clone();
        cm.color.multiplyScalar(0.07);
        cm.roughness = 0.88;
        m.material = cm;
      }
    });
  }
  b.addProp('cardboard_box_01', 3.4, 0, 7.2, -0.35, 1.15, true, 'wood');
  b.addProp('metal_trash_can', -5.4, 0, 7.6, 0.2, 1.1, true, 'metal');
  b.addProp('old_tyre', 6.0, 0, -7.2, 0.8, 1.1, true, 'concrete');
  b.addProp('water_manhole_cover', 0, 0.02, 2.5, 0, 1.0, false, 'metal');
  b.addProp('utility_box_01', -7.4, 1.4, 8.5, Math.PI / 2, 1.3, false, 'metal');
  b.addProp('utility_box_02', 7.4, 1.4, -8.5, -Math.PI / 2, 1.3, false, 'metal');
  b.addProp('worn_metal_rack', -6.8, 0, -4.5, Math.PI / 2, 1.15, true, 'metal');
  b.addProp('worn_metal_rack', 6.8, 0, 4.5, -Math.PI / 2, 1.15, true, 'metal');
  b.addProp('medical_box', -6.5, 0.96, -4.2, 0.3, 1.35, false, 'metal');
  b.addProp('ammo_box', 6.5, 0.96, 4.2, -0.4, 1.4, false, 'metal');
  b.addProp('portable_generator', -3.2, 0, -9.2, 0.25, 1.3, true, 'metal');
  b.addProp('trashbag', -15.2, 0, -3.5, 0.6, 1.25, false, 'concrete');
  const barrel2 = b.addProp('Barrel_02', 2.8, 0, 8.2, 0, 1.05, true, 'metal');
  if (barrel2) {
    barrel2.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && (m.material as THREE.MeshStandardMaterial)?.color) {
        const cm = (m.material as THREE.MeshStandardMaterial).clone();
        cm.color.multiplyScalar(0.35);
        m.material = cm;
      }
    });
  }
  b.addProp('hanging_industrial_lamp', 0, 4.9, 6, 0, 1.3, false, 'metal');
  b.addProp('hanging_industrial_lamp', 0, 4.9, -6, 0, 1.3, false, 'metal');
  // Steel conduit rods grounding hanging lamps cleanly into y=6.0 ceiling slab (zero floating UFOs!)
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x1c2026, metalness: 0.75, roughness: 0.48 });
  for (const lz of [-6, 6]) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.15, 6), rodMat);
    rod.position.set(0, 5.45, lz);
    b.group.add(rod);
  }
  b.addProp('caged_hanging_light', -4, 5.5, 0, 0, 1.25, false, 'metal');
  b.addProp('caged_hanging_light', 4, 5.5, 0, 0, 1.25, false, 'metal');
  b.addCable([-8, 5.2, 8.5], [8, 5.2, 8.5], 0.45);
  b.addCable([-8, 5.2, -8.5], [8, 5.2, -8.5], 0.45);

  physics.addLightZone({
    minX: -30, maxX: 30, minY: 0, maxY: 6.2, minZ: -22, maxZ: 22,
    indoor: true,
    brightness: isBlackout ? 0.16 : 0.38,
  });

  b.addFixtureLight(-16, 5.2, -10, 0x9fc2e6, isBlackout ? 3.5 : 16, 24, 'fluorescent', 1.8, 6.0);
  b.addFixtureLight(16, 5.2, -10, 0xff3b30, isBlackout ? 5.5 : 20, 24, 'emergency', 2.4, 6.0);
  b.addFixtureLight(-16, 5.2, 10, 0xff3b30, isBlackout ? 5.5 : 20, 24, 'emergency', 1.5, 6.0);
  b.addFixtureLight(16, 5.2, 10, 0x9fc2e6, isBlackout ? 3.5 : 16, 24, 'fluorescent', 0.9, 6.0);
  b.addFixtureLight(0, 4.5, 0, 0xcadff5, isBlackout ? 2.5 : 7, 24, 'fluorescent', 3.1, 6.0);
  b.addFixtureLight(0, 5.2, -18, 0xff3b30, isBlackout ? 4.5 : 9, 22, 'emergency', 0.7, 6.0);
  b.addFixtureLight(0, 5.2, 18, 0x8cc8f0, isBlackout ? 3.5 : 15, 22, 'fluorescent', 0, 6.0);

  // Lower soft cool grazing bounce lights (illuminates HVAC ducts WITHOUT ceiling specular hotspots!)
  for (const [bx, bz] of [[-3.2, 0], [3.2, 0], [0, 6.5], [0, -6.5]] as Array<[number, number]>) {
    const bounce = new THREE.PointLight(0x526b88, isBlackout ? 2.5 : 6.0, 22, 1.5);
    bounce.position.set(bx, 3.9, bz);
    b.group.add(bounce);
  }

  // Crimson silhouette backlight directly behind Wave 1 Mixamo zombies!
  const rimLight = new THREE.PointLight(0xff3428, 16, 16, 1.5);
  rimLight.position.set(0, 2.3, -15.2);
  b.group.add(rimLight);

  const hemiLight = new THREE.HemisphereLight(
    isBlackout ? 0x202d3f : 0x3a4a5e,
    0x191f26,
    isBlackout ? 0.28 : 0.48
  );
  b.group.add(hemiLight);

  const dustSystem = b.createDustParticles(54, 40, 5.5, 260);
  (dustSystem.material as THREE.PointsMaterial).size = 0.06;
  (dustSystem.material as THREE.PointsMaterial).opacity = 0.22;

  // Physics-verified navmesh routing cleanly through containment doorways & around subway cars
  const coverHints: Array<[number, number, number, boolean]> = [
    // Explicit containment room doorway portals
    [-8, 0, -14, false], [8, 0, -14, false], [-8, 0, 14, false], [8, 0, 14, false],
    [-22, 0, -18, false], [-10, 0, -18, true], [0, 0, -18, false], [10, 0, -18, true], [22, 0, -18, false],
    [-22, 0, -9, true], [-10, 0, -10, true], [0, 0, -10, true], [10, 0, -10, true], [22, 0, -9, true],
    [-22, 0, 0, false], [-6, 0, 0, true], [0, 0, 0, false], [6, 0, 0, true], [22, 0, 0, false],
    [-22, 0, 9, true], [-10, 0, 10, true], [0, 0, 10, true], [10, 0, 10, true], [22, 0, 9, true],
    [-22, 0, 18, false], [-10, 0, 18, true], [0, 0, 18, false], [10, 0, 18, true], [22, 0, 18, false],
  ];
  nav.buildFromPhysics(physics, {
    minX: -28,
    maxX: 28,
    minZ: -20,
    maxZ: 20,
    step: 2.1,
    levels: [0],
    clearanceRadius: 0.45,
    coverHints,
  });

  return {
    id: 'quarantine',
    name: 'SITE 19: SUBWAY BUNKER',
    mood: 'underground',
    group: b.group,
    alphaSpawns: [
      new THREE.Vector3(0, 0.1, 12.2),
      new THREE.Vector3(-4, 0.1, 12.2),
      new THREE.Vector3(4, 0.1, 12.2),
      new THREE.Vector3(0, 0.1, 16.5),
    ],
    syndicateSpawns: [
      new THREE.Vector3(-4, 0.1, -18.5),
      new THREE.Vector3(0, 0.1, -19),
      new THREE.Vector3(4, 0.1, -18.5),
      new THREE.Vector3(12, 0.1, -18),
    ],
    zombieSpawns: [
      new THREE.Vector3(-1.8, 0.1, -6.8),
      new THREE.Vector3(1.6, 0.1, -9.8),
      new THREE.Vector3(0.0, 0.1, -12.6),
      new THREE.Vector3(-25, 0.1, -18),
      new THREE.Vector3(25, 0.1, -18),
      new THREE.Vector3(-25, 0.1, 0),
      new THREE.Vector3(25, 0.1, 0),
    ],
    ffaSpawns: [
      new THREE.Vector3(-24, 0.1, 18),
      new THREE.Vector3(24, 0.1, 18),
      new THREE.Vector3(-24, 0.1, -18),
      new THREE.Vector3(24, 0.1, -18),
      new THREE.Vector3(0, 0.1, 0),
      new THREE.Vector3(-18, 0.1, 0),
      new THREE.Vector3(18, 0.1, 0),
    ],
    supplyCratePos: new THREE.Vector3(0, 0, 18.5),
    barrels: b.barrels,
    flickerLights: b.flickerLights,
    sunLight: null,
    hemiLight,
    rainSystem: null,
    dustSystem,
    steelTargets: b.steelTargets,
    smokePlumes: b.smokePlumes,
    defaultBrightness: isBlackout ? 0.18 : 0.42,
    hasRain: false,
    nav,
  };
}
