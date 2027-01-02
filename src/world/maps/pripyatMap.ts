import * as THREE from 'three';
import { BuiltMap, MapBuilder } from '../MapBuilder';
import { PhysicsWorld } from '../PhysicsWorld';
import { TextureLibrary } from '../../graphics/ProceduralTextures';
import { NavGraph } from '../NavGraph';
import { AssetManager } from '../../assets/AssetManager';
import { setUnifyEnvironment } from '../../graphics/MaterialUnify';

/**
 * PRIPYAT COURT: CQB BLOCK (PHOTOREAL OVERHAUL)
 * Rain-slicked dusk urban courtyard with real-time planar wet puddles,
 * animated raindrop ripple normals, destroyed Ford Crown Vic wrecks + rising smoke,
 * 2K Asphalt031 & Bricks097, overgrown trees/weeds, fire escapes, AC units,
 * sodium doorway sconces, DecalAtlas leaks/graffiti, and East dusk fill!
 */
export function buildPripyatMap(
  physics: PhysicsWorld,
  textures: TextureLibrary,
  isBlackout = false,
  enablePlanar = true,
  shadowSize = 2048
): BuiltMap {
  const b = new MapBuilder(physics, textures);
  const nav = new NavGraph();
  const assets = AssetManager.get();

  const asphaltTex = assets.getTexture('Asphalt031') ?? textures.wetAsphalt;
  const brickTex = assets.getTexture('Bricks097') ?? textures.weatheredBrick;
  const upperWallTex = assets.getTexture('Concrete047A') ?? textures.concreteFloor;
  const intFloorTex = assets.getTexture('Concrete047A') ?? textures.concreteFloor;

  setUnifyEnvironment(0.88, 1.0, [
    { minX: -26, maxX: -10, minY: 0, maxY: 7.4, minZ: -16, maxZ: 16 },
    { minX: 10, maxX: 26, minY: 0, maxY: 7.4, minZ: -16, maxZ: 16 },
  ]);

  b.addFloor(0, 0, 0, 64, 56, asphaltTex, 'asphalt', 4.6, 0.5, false, 0x3b4552);

  b.addBox(0, 3.8, -28, 64, 7.6, 0.7, brickTex, 'concrete', { tileSize: 2.5, color: 0x5c5450 });
  b.addBox(0, 3.8, 28, 64, 7.6, 0.7, brickTex, 'concrete', { tileSize: 2.5, color: 0x5c5450 });
  b.addBox(-32, 3.8, 0, 0.7, 7.6, 56, brickTex, 'concrete', { tileSize: 2.5, color: 0x5c5450 });
  b.addBox(32, 3.8, 0, 0.7, 7.6, 56, brickTex, 'concrete', { tileSize: 2.5, color: 0x5c5450 });

  for (const side of [-1, 1]) {
    const cx = side * 18;
    const innerX = side * 10;
    const outerX = side * 26;

    b.addFloor(cx, 0.03, 0, 16, 32, intFloorTex, 'concrete', 4.0, 0.1, false);
    b.addFloor(cx, 3.6, 0, 16, 32, intFloorTex, 'concrete', 4.0, 0.25, false);
    b.addBox(cx, 7.35, 0, 16.4, 0.35, 32.4, upperWallTex, 'concrete', { tileSize: 5.0 });

    b.addWallWithDoor(innerX, 0, -8, 16, 3.6, 0.45, 'z', 2, 3.0, 2.5, brickTex, 'concrete', 2.4, 0x5e5652);
    b.addWallWithDoor(innerX, 0, 8, 16, 3.6, 0.45, 'z', -2, 3.0, 2.5, brickTex, 'concrete', 2.4, 0x5e5652);
    b.addBox(innerX - side * 0.25, 3.6, 0, 0.28, 0.34, 32.2, upperWallTex, 'concrete', { color: 0x454d56, collide: false });
    b.addBox(innerX - side * 0.25, 7.2, 0, 0.34, 0.38, 32.4, upperWallTex, 'concrete', { color: 0x3b424a, collide: false });
    b.addWallWithWindow(innerX, 3.6, -8, 16, 3.6, 0.45, 'z', 0, 4.2, 1.0, 1.6, upperWallTex, 'concrete', 0x54606e);
    b.addWallWithWindow(innerX, 3.6, 8, 16, 3.6, 0.45, 'z', 0, 4.2, 1.0, 1.6, upperWallTex, 'concrete', 0x54606e);

    b.addBox(outerX, 3.6, 0, 0.45, 7.2, 32, upperWallTex, 'concrete', { tileSize: 7.0, color: 0x505c6a });
    // Damp weathered slate end walls readable in blue twilight (never blazing white nor #000 black!)
    b.addWallWithDoor(cx, 0, -16, 16, 7.2, 0.45, 'x', -side * 2, 3.2, 2.6, upperWallTex, 'concrete', 6.0, 0x54606e);
    b.addWallWithDoor(cx, 0, 16, 16, 7.2, 0.45, 'x', -side * 2, 3.2, 2.6, upperWallTex, 'concrete', 6.0, 0x54606e);
    b.addLeakDecal(cx + side * 2.4, 5.2, 16.26, 2.6, 3.8, 0, 0.80, 0x202428);
    b.addLeakDecal(cx - side * 4.2, 5.0, 16.26, 2.8, 4.0, 0, 0.78, 0x202428);
    b.addWallWithDoor(cx, 0, 0, 15, 3.5, 0.35, 'x', side * 2, 2.4, 2.4, upperWallTex, 'concrete', 5.0, 0x505c68);
    b.addRamp(cx + side * 4.5, 0, 3.6, 6, 3.0, 7.4, 'z', intFloorTex, 'concrete');

    // Soviet concrete balcony slabs & dark steel railings + roof drainpipes breaking boxy facade!
    const balMat = new THREE.MeshStandardMaterial({ color: 0x454e58, roughness: 0.90, metalness: 0.08 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x23272e, roughness: 0.65, metalness: 0.68 });
    for (const bz of [-8, 8]) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 4.4), balMat);
      slab.position.set(innerX - side * 0.58, 3.56, bz);
      b.group.add(slab);
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 4.4), railMat);
      rail.position.set(innerX - side * 1.00, 4.52, bz);
      b.group.add(rail);
      for (const rz of [-2.1, 0, 2.1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.95, 0.05), railMat);
        post.position.set(innerX - side * 1.00, 4.05, bz + rz);
        b.group.add(post);
      }
    }
    for (const pz of [-14.5, 14.5]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 7.2, 8), railMat);
      pipe.position.set(innerX - side * 0.34, 3.6, pz);
      b.group.add(pipe);
    }

    // Darkened AC units & real Leaking003 water streaks
    const ac = b.addProp('exterior_aircon_unit', innerX - side * 0.45, 4.9, 12.2, side < 0 ? Math.PI / 2 : -Math.PI / 2, 1.2, false, 'metal');
    if (ac) {
      ac.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && (m.material as THREE.MeshStandardMaterial)?.color) {
          m.material = (m.material as THREE.MeshStandardMaterial).clone();
          (m.material as THREE.MeshStandardMaterial).color.multiplyScalar(0.50);
        }
      });
    }
    b.addProp('utility_box_01', innerX - side * 0.35, 1.6, 13.8, side < 0 ? Math.PI / 2 : -Math.PI / 2, 1.2, false, 'metal');
    b.addLeakDecal(innerX - side * 0.24, 5.2, 12.0, 2.4, 3.6, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0.80, 0x202428);
    b.addLeakDecal(innerX - side * 0.24, 5.4, -3.5, 2.8, 3.8, side < 0 ? Math.PI / 2 : -Math.PI / 2, 0.78, 0x202428);

    b.addFixtureLight(cx, 3.3, -8, 0xc8e0f0, isBlackout ? 1.8 : 9.5, 13, 'fluorescent', 1.7);
    b.addFixtureLight(cx, 3.3, 8, 0xffd2a0, isBlackout ? 1.5 : 8.0, 12, 'fluorescent', 0);
    b.addFixtureLight(cx, 6.9, 0, 0xd86048, isBlackout ? 2.5 : 5.5, 11, 'emergency', 0.9);

    physics.addLightZone({
      minX: side < 0 ? -26 : 10, maxX: side < 0 ? -10 : 26,
      minY: 0, maxY: 7.4, minZ: -16, maxZ: 16,
      indoor: true,
      brightness: isBlackout ? 0.18 : 0.45,
    });
  }

  // Skybridge with engineered steel underside truss & vertical corner support columns (+0.015 avoids edge z-fighting!)
  b.addFloor(0, 3.615, 0, 20, 4.0, textures.rustedSteel, 'metal', 2.4, 0.28);
  b.addBox(0, 4.15, -1.9, 20, 0.95, 0.16, upperWallTex, 'concrete', { tileSize: 7.0, color: 0x464e58 });
  b.addBox(0, 4.15, 1.9, 20, 0.95, 0.16, upperWallTex, 'concrete', { tileSize: 7.0, color: 0x464e58 });
  for (const bz of [-1.85, 1.85]) {
    b.addBox(0, 3.22, bz, 20, 0.28, 0.24, textures.rustedSteel, 'metal', { color: 0x353b42, collide: false });
    for (const sx of [-9.6, 9.6]) {
      b.addBox(sx, 1.75, bz, 0.26, 3.5, 0.26, textures.rustedSteel, 'metal', { color: 0x2c3238, collide: true });
      const brace = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, 2.2, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x2c3238, metalness: 0.72, roughness: 0.55 })
      );
      brace.position.set(sx - Math.sign(sx) * 0.75, 2.55, bz);
      brace.rotation.z = Math.sign(sx) * 0.68;
      b.group.add(brace);
    }
  }
  for (let tx = -8; tx <= 8; tx += 4) {
    b.addBox(tx, 3.22, 0, 0.24, 0.26, 3.9, textures.rustedSteel, 'metal', { color: 0x353b42, collide: false });
  }

  // Two recessed dim warm apartment windows with dark mullions so upper block reads alive in twilight!
  const winGlowMat = new THREE.MeshBasicMaterial({ color: 0x5a4024 });
  const mullionMat = new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.85 });
  for (const [wx, wz, rotY] of [[-9.74, 8.0, Math.PI / 2], [9.74, -8.0, -Math.PI / 2]] as Array<[number, number, number]>) {
    const wg = new THREE.Group();
    wg.position.set(wx, 5.2, wz);
    wg.rotation.y = rotY;
    wg.add(new THREE.Mesh(new THREE.PlaneGeometry(3.8, 1.45), winGlowMat));
    const mv = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.5, 0.08), mullionMat);
    const mh = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.10, 0.08), mullionMat);
    wg.add(mv, mh);
    b.group.add(wg);
  }

  // Destroyed charred weathered Ford Crown Vic wrecks (readable soot-metal silhouette, zero white glow!)
  b.addBurnedCar(-2.5, 0, 9.5, 0.45, 0x3b4048);
  b.addSmokePlume(-2.5, 1.2, 9.5, 6.5, 0.28);
  const emberLight = new THREE.PointLight(0xff6b22, 1.8, 6.5, 1.8);
  emberLight.position.set(-2.5, 0.85, 9.5);
  b.group.add(emberLight);
  b.flickerLights.push({
    light: emberLight,
    baseIntensity: 1.8,
    phase: 0.4,
    flickerSpeed: 2.2,
    blackoutDim: false,
  });
  b.addBurnedCar(3.2, 0, -9.2, -0.6, 0x343a42);
  b.addSandbagWall(-1.2, 0, 18.2, 3.4, 'x');
  b.addSandbagWall(2.6, 0, 19.0, 2.6, 'x');
  b.addSandbagWall(0, 0, -18.5, 5.2, 'x');
  b.addRubbleCluster(-5.5, 0, 14.5, 1.8, 10);
  b.addRubbleCluster(4.5, 0, 15.2, 1.6, 8);
  b.addRubbleCluster(1.2, 0, 11.2, 1.8, 8);
  b.addRubbleCluster(-3.8, 0, 4.5, 1.6, 9);
  b.addCrateStack(-4.5, 0, -1.5, 3);
  b.addCrateStack(4.5, 0, 2.5, 2);
  b.addExplosiveBarrel(-1.2, 0, 4.5);
  b.addExplosiveBarrel(2.2, 0, -4.5);

  // Real-time planar wet puddles mirroring amber lamps & twilight sky!
  b.addWetPuddle(-3, 0, 1.5, 8.5, 7.0, 0.85, enablePlanar);
  b.addWetPuddle(3, 0, -14, 7.2, 5.6, 0.85, false);
  b.addWetPuddle(-4.5, 0, 12.5, 6.8, 5.6, 0.92, enablePlanar);

  // Supply terminal moved cleanly out of main courtyard lane & squad spawns
  b.addSupplyTerminal(-7.2, 0, 19.2);

  // Grounded steel lamp poles + clean straight chain-link fences (no broken lamps or catalog clutter!)
  b.addUtilityPole(-6.8, 0, 15, 5.2, true, 1);
  b.addUtilityPole(6.8, 0, -15, 5.2, true, -1);
  b.addCleanChainlinkFence(-4, 0, 24.5, 3, 0, true);
  b.addCleanChainlinkFence(4, 0, 24.5, 3, 0, true);
  b.addProp('trashbag', -9.1, 0, 11, 0.4, 1.3, false, 'concrete');
  b.addProp('trashbag', 9.0, 0, -10, 1.2, 1.25, false, 'concrete');
  b.addProp('cardboard_box_01', -8.8, 0, 12.6, 0.3, 1.15, true, 'wood');
  b.addProp('old_tyre', 8.4, 0, 11.2, 0.9, 1.15, true, 'concrete');
  b.addProp('metal_trash_can', -8.6, 0, 16.5, 0.4, 1.1, true, 'metal');
  b.addProp('water_manhole_cover', 0.4, 0.02, 13.5, 0, 1.0, false, 'metal');
  b.addProp('Barrel_01', -8.6, 0, 3.5, 0, 1.08, true, 'metal');
  b.addProp('barrel_03', 8.6, 0, -3.5, 0.6, 1.08, true, 'metal');
  b.addProp('utility_box_01', -9.6, 1.5, -2.5, Math.PI / 2, 1.35, false, 'metal');
  b.addProp('portable_generator', 7.5, 0, 14.5, -0.5, 1.25, true, 'metal');
  b.addCable([-10, 5.8, 8], [10, 5.8, 8], 0.8);
  b.addCable([-10, 5.8, -8], [10, 5.8, -8], 0.8);
  b.addCable([-6.8, 5.3, 15], [-10, 5.8, 12], 0.55);

  // Overgrown dusk foliage silhouettes framing courtyard & rooftops (fast Orchard trees!)
  b.addRealisticTree(-12, 0, -24, 13.5, false, 0x3b4844);
  b.addRealisticTree(-4, 0, -25, 14.8, false, 0x33403c);
  b.addRealisticTree(5, 0, -26, 13.2, false, 0x394542);
  b.addRealisticTree(13, 0, -24, 14.2, false, 0x34423e);
  b.addRealisticTree(-22, 0, -26, 15.0, false, 0x2f3b3a);
  b.addRealisticTree(22, 0, -26, 15.2, false, 0x2f3b3a);
  b.addFoliage('shrub_02', -9.1, 0, 14.2, 1.0, 0.5, false);
  b.addFoliage('shrub_02', 9.1, 0, 13.6, 1.0, 1.3, false);
  b.addFoliage('weed_plant_02', -9.3, 0, 15.6, 1.25, 0.2, false);
  b.addFoliage('grass_medium_01', 9.3, 0, 15.8, 1.4, 0.7, false);
  b.addFoliage('grass_medium_02', -9.3, 0, 12.2, 1.4, 1.4, false);

  // Warm amber sodium pools + East doorway bulkhead sconce
  b.addFixtureLight(-6.5, 4.9, 15, 0xff9a3e, isBlackout ? 6.0 : 32, 18, 'sodium', 0.4);
  b.addFixtureLight(6.5, 4.9, -15, 0xff9a3e, isBlackout ? 6.0 : 32, 18, 'sodium', 0);
  b.addFixtureLight(9.6, 3.3, 10, 0xff9a3e, isBlackout ? 4.0 : 14, 14, 'sodium', 0.8);
  // Soft warm volumetric mist halo sprites around both amber sodium streetlamps!
  for (const [lx, lz] of [[-6.5, 15], [6.5, -15]]) {
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: textures.dustSprite,
        color: 0xff9a3e,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    halo.position.set(lx, 4.9, lz);
    halo.scale.set(5.5, 5.5, 1);
    b.group.add(halo);

    const pool = new THREE.SpotLight(0xff9a3e, isBlackout ? 12 : 90, 26, Math.PI * 0.34, 0.78, 1.35);
    pool.position.set(lx, 5.3, lz);
    pool.target.position.set(lx + (lx < 0 ? 0.6 : -0.6), 0, lz);
    b.group.add(pool);
    b.group.add(pool.target);
  }
  b.addFixtureLight(0, 3.24, 0, 0x8fb4de, isBlackout ? 2.5 : 18, 18, 'fluorescent', 1.2);

  // Dominant cool dusk sky direction balanced so upper weathered concrete stays readable in twilight
  const eastFill = new THREE.DirectionalLight(0x4b6e9c, isBlackout ? 0.08 : 0.24);
  eastFill.position.set(26, 18, 10);
  b.group.add(eastFill);

  const hemiLight = new THREE.HemisphereLight(
    isBlackout ? 0x162436 : 0x3a5478,
    0x101620,
    isBlackout ? 0.24 : 0.46
  );
  b.group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(isBlackout ? 0x28405e : 0x4c70a0, isBlackout ? 0.24 : 0.52);
  sunLight.position.set(-24, 38, 20);
  sunLight.castShadow = true;
  const clamped = Math.min(2048, Math.max(512, shadowSize));
  sunLight.shadow.mapSize.set(clamped, clamped);
  sunLight.shadow.camera.left = -38;
  sunLight.shadow.camera.right = 38;
  sunLight.shadow.camera.top = 34;
  sunLight.shadow.camera.bottom = -34;
  sunLight.shadow.bias = -0.00045;
  b.group.add(sunLight);

  const rainSystem = b.createRainParticles(60, 52, 16);

  // Physics-verified multi-floor navmesh with explicit apartment & skybridge doorway portals
  const coverHints: Array<[number, number, number, boolean]> = [
    // Apartment doorways (inner x=±10 at z=±6, end walls z=±16 at x=±16, mid walls z=0 at x=±20)
    [-10, 0, -6, false], [-10, 0, 6, false], [10, 0, -6, false], [10, 0, 6, false],
    [-16, 0, -16, false], [-16, 0, 16, false], [16, 0, -16, false], [16, 0, 16, false],
    [-20, 0, 0, false], [20, 0, 0, false],
    // Courtyard & tactical cover hints
    [-5, 0, 22, false], [0, 0, 22, true], [5, 0, 22, false],
    [-6, 0, 12, true], [0, 0, 12, false], [6, 0, 12, true],
    [-6, 0, 0, true], [0, 0, 0, false], [6, 0, 0, true],
    [-6, 0, -12, true], [0, 0, -12, false], [6, 0, -12, true],
    [-5, 0, -22, false], [0, 0, -22, true], [5, 0, -22, false],
    [-16, 0, 10, true], [-16, 0, 0, true], [-16, 0, -10, true],
    [-22, 0, -18, false], [-22, 0, 18, false],
    [-14, 3.6, 0, true], [-14, 3.6, -8, true],
    [16, 0, 10, true], [16, 0, 0, true], [16, 0, -10, true],
    [22, 0, -18, false], [22, 0, 18, false],
    [14, 3.6, 0, true], [14, 3.6, 8, true],
    [-8, 3.6, 0, true], [0, 3.6, 0, true], [8, 3.6, 0, true],
  ];
  nav.buildFromPhysics(physics, {
    minX: -30,
    maxX: 30,
    minZ: -26,
    maxZ: 26,
    step: 2.2,
    levels: [0, 3.6],
    clearanceRadius: 0.45,
    coverHints,
  });

  return {
    id: 'pripyat',
    name: 'PRIPYAT COURT: CQB BLOCK',
    mood: 'duskRain',
    group: b.group,
    alphaSpawns: [
      new THREE.Vector3(-3.8, 0.1, 22.8),
      new THREE.Vector3(0.8, 0.1, 23.4),
      new THREE.Vector3(4.6, 0.1, 22.2),
      new THREE.Vector3(-7.5, 0.1, 21.8),
      new THREE.Vector3(7.5, 0.1, 21.5),
    ],
    syndicateSpawns: [
      new THREE.Vector3(-3, 0.1, -23),
      new THREE.Vector3(0, 0.1, -23.5),
      new THREE.Vector3(3, 0.1, -23),
      new THREE.Vector3(-8, 0.1, -21),
      new THREE.Vector3(8, 0.1, -21),
    ],
    zombieSpawns: [
      new THREE.Vector3(-1.6, 0.1, 7.5),
      new THREE.Vector3(2.8, 0.1, 3.8),
      new THREE.Vector3(-2.6, 0.1, 0.5),
      new THREE.Vector3(-25, 0.1, -22),
      new THREE.Vector3(25, 0.1, -22),
      new THREE.Vector3(-18, 0.1, -12),
      new THREE.Vector3(18, 0.1, -12),
    ],
    ffaSpawns: [
      new THREE.Vector3(-24, 0.1, 21),
      new THREE.Vector3(24, 0.1, 21),
      new THREE.Vector3(-24, 0.1, -21),
      new THREE.Vector3(24, 0.1, -21),
      new THREE.Vector3(-16, 0.1, 0),
      new THREE.Vector3(16, 0.1, 0),
      new THREE.Vector3(0, 3.7, 0),
      new THREE.Vector3(0, 0.1, 14),
    ],
    supplyCratePos: new THREE.Vector3(-7.2, 0, 19.2),
    barrels: b.barrels,
    flickerLights: b.flickerLights,
    sunLight,
    hemiLight,
    rainSystem,
    dustSystem: null,
    steelTargets: b.steelTargets,
    smokePlumes: b.smokePlumes,
    defaultBrightness: isBlackout ? 0.25 : 0.72,
    hasRain: true,
    nav,
  };
}
