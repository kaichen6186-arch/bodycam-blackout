import * as THREE from 'three';
import { BuiltMap, MapBuilder } from '../MapBuilder';
import { PhysicsWorld } from '../PhysicsWorld';
import { TextureLibrary } from '../../graphics/ProceduralTextures';
import { NavGraph } from '../NavGraph';
import { AssetManager } from '../../assets/AssetManager';

/**
 * TACTICAL FIRING RANGE & KILLHOUSE
 * Interactive steel silhouette targets at 10m / 25m / 50m / 80m + moving rail targets,
 * explosive drums, weapon workbench kiosk, distance markers, and instant Blackout toggle!
 */
export function buildRangeMap(
  physics: PhysicsWorld,
  textures: TextureLibrary,
  isBlackout = false
): BuiltMap {
  const b = new MapBuilder(physics, textures);
  const nav = new NavGraph();
  const assets = AssetManager.get();
  const floorTex = assets.getTexture('Asphalt031') ?? textures.concreteFloor;
  const wallTex = assets.getTexture('Concrete047A') ?? textures.concreteWall;

  // Long concrete shooting lane (36x106m)
  b.addFloor(0, 0, -28, 36, 108, floorTex, 'concrete', 5.0, 0.5, false, 0x9aa0a6);
  // Dirt/asphalt downrange berm
  b.addBox(0, 4.2, -82, 38, 8.4, 2.0, wallTex, 'concrete', { tileSize: 4.5, color: 0x8e9296 });
  b.addBox(-18, 3.0, -28, 0.7, 6.0, 108, wallTex, 'concrete', { tileSize: 4.5, color: 0x8e9296 });
  b.addBox(18, 3.0, -28, 0.7, 6.0, 108, wallTex, 'concrete', { tileSize: 4.5, color: 0x8e9296 });
  b.addBox(0, 3.0, 26, 36, 6.0, 0.7, wallTex, 'concrete', { tileSize: 4.5, color: 0x8e9296 });

  // Covered firing line shelter + steel roof trusses & bay dividers
  b.addBox(0, 4.4, 15, 24, 0.35, 10, wallTex, 'concrete', { tileSize: 4.0, color: 0x767a80 });
  b.addBox(-11.5, 2.2, 11, 0.5, 4.4, 0.5, textures.rustedSteel, 'metal');
  b.addBox(11.5, 2.2, 11, 0.5, 4.4, 0.5, textures.rustedSteel, 'metal');
  for (const dx of [-6, 6]) {
    b.addBox(dx, 1.35, 9.2, 0.22, 2.7, 2.2, wallTex, 'concrete', { tileSize: 2.5, color: 0x6c7076 });
  }
  for (const tz of [-12, -32, -52]) {
    b.addBox(0, 5.8, tz, 35.2, 0.28, 0.32, textures.rustedSteel, 'metal', { collide: false });
  }
  // Painted distance signage along both side walls
  for (const [zPos, label] of [[-2, '10M'], [-17, '25M'], [-42, '50M'], [-67, '75M']] as Array<[number, string]>) {
    const c = document.createElement('canvas');
    c.width = 192;
    c.height = 96;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1b1f24';
    ctx.fillRect(0, 0, 192, 96);
    ctx.strokeStyle = '#e5a93c';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, 184, 88);
    ctx.fillStyle = '#f4f6f8';
    ctx.font = 'bold 50px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 96, 50);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({ map: tex });
    for (const side of [-1, 1]) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.95), mat);
      sign.position.set(side * 17.55, 2.8, zPos);
      sign.rotation.y = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      b.group.add(sign);
    }
  }
  // Low concrete firing bench barrier
  b.addBox(0, 0.55, 8.5, 16, 1.1, 0.75, textures.concreteWall, 'concrete', { tileSize: 2.0 });

  // Interactive Steel Targets at 10m, 25m, 50m, 75m
  b.addSteelTarget(-4.5, 0, -2, '10M');
  b.addSteelTarget(0, 0, -2, '10M');
  b.addSteelTarget(4.5, 0, -2, '10M');

  b.addSteelTarget(-6.5, 0, -17, '25M', 2.4, 1.5);
  b.addSteelTarget(0, 0, -17, '25M');
  b.addSteelTarget(6.5, 0, -17, '25M', 2.4, 1.9);

  b.addSteelTarget(-7, 0, -42, '50M', 3.5, 1.3);
  b.addSteelTarget(0, 0, -42, '50M');
  b.addSteelTarget(7, 0, -42, '50M');

  b.addSteelTarget(-4.5, 0, -67, '75M');
  b.addSteelTarget(4.5, 0, -67, '75M');

  // Explosive hazard drums downrange for fun ballistics testing
  b.addExplosiveBarrel(-9.5, 0, -10);
  b.addExplosiveBarrel(9.5, 0, -28);
  b.addExplosiveBarrel(-10, 0, -52);

  // Supply Terminal right beside firing line
  b.addSupplyTerminal(-9.2, 0, 14.5);

  // Wet puddles for reflection showcase
  b.addWetPuddle(0, 0, 2, 8, 5);
  b.addWetPuddle(-4, 0, -26, 7, 6);

  // Overhead bay lighting
  b.addFixtureLight(-6, 4.1, 14, 0xebf2fa, isBlackout ? 1.5 : 10, 14, 'fluorescent', 0);
  b.addFixtureLight(6, 4.1, 14, 0xebf2fa, isBlackout ? 1.5 : 10, 14, 'fluorescent', 0);
  b.addFixtureLight(0, 5.2, -17, 0xffd89e, isBlackout ? 1.8 : 14, 24, 'sodium', 0);
  b.addFixtureLight(0, 5.2, -42, 0xd8e8fa, isBlackout ? 1.8 : 14, 26, 'sodium', 0);

  const hemiLight = new THREE.HemisphereLight(
    isBlackout ? 0x161e2b : 0xb4c2d0,
    0x2c2b28,
    isBlackout ? 0.22 : 0.78
  );
  b.group.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(isBlackout ? 0x3b506e : 0xfff4e2, isBlackout ? 0.35 : 2.3);
  sunLight.position.set(22, 36, 18);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(1024, 1024);
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 55;
  sunLight.shadow.camera.bottom = -55;
  sunLight.shadow.bias = -0.0004;
  b.group.add(sunLight);

  physics.addLightZone({
    minX: -18, maxX: 18, minY: 0, maxY: 12, minZ: -82, maxZ: 26,
    indoor: false,
    brightness: isBlackout ? 0.2 : 1.15,
  });

  nav.addNode(0, 0, 14);
  nav.addNode(0, 0, 6);
  nav.autoConnect(12, 2.5, physics);

  return {
    id: 'range',
    name: 'TACTICAL FIRING RANGE',
    mood: isBlackout ? 'duskRain' : 'overcast',
    group: b.group,
    alphaSpawns: [new THREE.Vector3(0, 0.1, 14.5)],
    syndicateSpawns: [new THREE.Vector3(0, 0.1, -20)],
    zombieSpawns: [new THREE.Vector3(0, 0.1, -30)],
    ffaSpawns: [new THREE.Vector3(0, 0.1, 14.5)],
    supplyCratePos: new THREE.Vector3(-9.2, 0, 14.5),
    barrels: b.barrels,
    flickerLights: b.flickerLights,
    sunLight,
    hemiLight,
    rainSystem: null,
    dustSystem: b.createDustParticles(28, 84, 5, 280),
    steelTargets: b.steelTargets,
    defaultBrightness: isBlackout ? 0.22 : 1.05,
    hasRain: false,
    nav,
  };
}
