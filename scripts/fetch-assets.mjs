import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const PUB = path.join(ROOT, 'public', 'assets');
const UA = 'BodycamBlackout/1.0 (+local-dev-build)';

async function ensureDir(dir) {
  await fs.promises.mkdir(dir, { recursive: true });
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadFile(url, dest, minBytes = 200) {
  if (fs.existsSync(dest)) {
    const stat = fs.statSync(dest);
    if (stat.size >= minBytes) return { skipped: true, size: stat.size };
  }
  await ensureDir(path.dirname(dest));
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < minBytes) throw new Error(`Too small (${buf.length}B) for ${url}`);
  await fs.promises.writeFile(dest, buf);
  return { skipped: false, size: buf.length };
}

async function runPool(tasks, concurrency = 6) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      try {
        results[i] = { ok: true, value: await tasks[i]() };
      } catch (err) {
        results[i] = { ok: false, error: err?.message || String(err) };
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

const HDRIS = [
  ['millworks.hdr', ['factory_yard', 'hanger_exterior_cloudy']],
  ['pripyat.hdr', ['dresden_station_night', 'courtyard_night', 'aarfontein_dusk']],
  ['quarantine.hdr', ['abandoned_hall_01', 'abandoned_garage']],
  ['workbench.hdr', ['abandoned_workshop', 'abandoned_workshop_02']],
];

const TEXTURES = [
  ['concrete_wall', 'concrete_panels'],
  ['concrete_interior', 'cracked_concrete_wall'],
  ['concrete_floor', 'concrete_floor_damaged_01'],
  ['asphalt', 'asphalt_04'],
  ['brick', 'broken_brick_wall'],
  ['corrugated', 'rusty_corrugated_iron'],
  ['rust_metal', 'rusty_metal_02'],
  ['metal_grate', 'metal_grate_rusty'],
  ['wood', 'brown_planks_03'],
  ['debris', 'concrete_debris'],
  ['gunmetal', 'metal_plate'],
];

const PROPS = [
  'concrete_road_barrier',
  'concrete_road_barrier_02',
  'covered_car',
  'Barrel_01',
  'barrel_03',
  'wooden_military_crate',
  'old_military_crate',
  'ammo_box',
  'modular_chainlink_fence',
  'mounted_fluorescent_lights',
  'caged_hanging_light',
  'flood_lights',
  'street_lamp_01',
  'industrial_wall_lamp',
  'modular_industrial_pipes_01',
  'power_box_01',
  'portable_generator',
  'cement_bag',
  'trashbag',
  'metal_jerrycan_green',
  'medical_box',
  'worn_metal_rack',
];

const FPS_KIT_BASE = 'https://raw.githubusercontent.com/petroulacl/fps-asset-kit/main';
const WEAPONS = [
  ['g19.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Pistol_Compact_West.glb`],
  ['m1911.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Pistol_Full_West.glb`],
  ['deagle50.glb', `${FPS_KIT_BASE}/weapons/flat_guns_east/Flat%20Guns%20East/GLB/Pistol_Full_East.glb`],
  ['mp7a2.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/SMG_Compact_West.glb`],
  ['mp5a5.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/SMG_Full_West.glb`],
  ['vector45.glb', `${FPS_KIT_BASE}/weapons/flat_guns_east/Flat%20Guns%20East/GLB/SMG_Compact_East.glb`],
  ['mk18.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Rifle_Assault_West.glb`],
  ['ak105.glb', `${FPS_KIT_BASE}/weapons/flat_guns_east/Flat%20Guns%20East/GLB/Rifle_Assault_East.glb`],
  ['scarh.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Rifle_Battle_West.glb`],
  ['hk416.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Rifle_Assault_West.glb`],
  ['m870.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Shotgun_Pump_West.glb`],
  ['benellim4.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Shotgun_Auto_West.glb`],
  ['m249.glb', `${FPS_KIT_BASE}/weapons/flat_guns_east/Flat%20Guns%20East/GLB/Rifle_Battle_East.glb`],
  ['awm338.glb', `${FPS_KIT_BASE}/weapons/flat_guns_west/Flat%20Guns%20West/GLB/Sniper_Rifle_West.glb`],
];

const CHARACTERS = [
  ['soldier.glb', 'https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/models/gltf/Soldier.glb'],
  ['zombie_hazmat.glb', 'https://raw.githubusercontent.com/RohanVashisht1234/threejs-zombieshooter-game/main/public/zombie_hazmat.glb'],
];

const SFX = [
  ['pistol_1911.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/1911/A_34P.wav`],
  ['pistol_9mm.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/Bersa/F_41P.wav`],
  ['rifle_ar15.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/AR-15/D_24P.wav`],
  ['rifle_ak47.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/AK-47/C_27P.wav`],
  ['smg_m45.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/Carl%20Gustav%20M45/G_20P.wav`],
  ['shotgun_m12.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/Model%2012/K_17P.wav`],
  ['sniper_arisaka.wav', `${FPS_KIT_BASE}/sfx/firearm_sfx/Prepared%20SFX%20Library/Arisaka/E_18P.wav`],
];

const manifest = { hdris: {}, textures: {}, props: {}, weapons: {}, characters: {}, sfx: {}, failed: [] };

async function downloadPolyHavenGltf(slug, outDir) {
  const data = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
  const gltfGroup = data.gltf;
  if (!gltfGroup) throw new Error(`No gltf for ${slug}`);
  const res = gltfGroup['1k'] ? '1k' : Object.keys(gltfGroup)[0];
  const entry = gltfGroup[res]?.gltf;
  if (!entry) throw new Error(`No ${res} gltf entry for ${slug}`);
  const gltfFileName = path.basename(new URL(entry.url).pathname);
  await downloadFile(entry.url, path.join(outDir, gltfFileName));

  const includes = entry.include || {};
  for (const [relPath, meta] of Object.entries(includes)) {
    const cleanRel = relPath.replace(/^\/+/, '');
    await downloadFile(meta.url, path.join(outDir, cleanRel));
  }
  return `assets/${path.relative(PUB, path.join(outDir, gltfFileName)).replace(/\\/g, '/')}`;
}

async function main() {
  console.log('=== Fetching HDRIs ===');
  for (const [outName, slugs] of HDRIS) {
    let ok = false;
    for (const slug of slugs) {
      try {
        const data = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
        const url = data.hdri?.['2k']?.hdr?.url || data.hdri?.['1k']?.hdr?.url;
        if (!url) continue;
        const info = await downloadFile(url, path.join(PUB, 'hdri', outName), 10000);
        console.log(`  [HDRI] ${outName} <- ${slug} (${Math.round(info.size / 1024)} KB)`);
        manifest.hdris[outName] = `assets/hdri/${outName}`;
        ok = true;
        break;
      } catch (e) {
        console.warn(`  [HDRI try failed] ${slug}: ${e.message}`);
      }
    }
    if (!ok) manifest.failed.push(`hdri:${outName}`);
  }

  console.log('=== Fetching PBR Textures (1K JPG: diff, nor_gl, rough, ao) ===');
  await runPool(
    TEXTURES.map(([localName, slug]) => async () => {
      try {
        const data = await fetchJson(`https://api.polyhaven.com/files/${slug}`);
        const dir = path.join(PUB, 'textures', localName);
        const maps = {
          diff: data.Diffuse?.['1k']?.jpg?.url,
          nor: data.nor_gl?.['1k']?.jpg?.url,
          rough: data.Rough?.['1k']?.jpg?.url,
          ao: data.AO?.['1k']?.jpg?.url,
        };
        const out = {};
        for (const [k, url] of Object.entries(maps)) {
          if (!url) continue;
          const file = `${k}.jpg`;
          await downloadFile(url, path.join(dir, file), 2000);
          out[k] = `assets/textures/${localName}/${file}`;
        }
        manifest.textures[localName] = out;
        console.log(`  [TEX] ${localName} <- ${slug} (${Object.keys(out).join(', ')})`);
      } catch (e) {
        console.warn(`  [TEX FAILED] ${localName}: ${e.message}`);
        manifest.failed.push(`tex:${localName}:${e.message}`);
      }
    }),
    5
  );

  console.log('=== Fetching Poly Haven Photo-Scanned 3D Props (1K GLTF) ===');
  await runPool(
    PROPS.map((slug) => async () => {
      try {
        const rel = await downloadPolyHavenGltf(slug, path.join(PUB, 'models', 'props', slug));
        manifest.props[slug] = rel;
        console.log(`  [PROP] ${slug} -> ${rel}`);
      } catch (e) {
        console.warn(`  [PROP FAILED] ${slug}: ${e.message}`);
        manifest.failed.push(`prop:${slug}:${e.message}`);
      }
    }),
    5
  );

  console.log('=== Fetching Photo-Scanned Bolt-Action Rifle 7.62 (Poly Haven) ===');
  try {
    const rel = await downloadPolyHavenGltf(
      'bolt_action_rifle_7_62',
      path.join(PUB, 'models', 'weapons', 'bolt_action_rifle_7_62')
    );
    manifest.weapons['bolt_action_rifle_7_62'] = rel;
    console.log(`  [WEAPON PH] bolt_action_rifle_7_62 -> ${rel}`);
  } catch (e) {
    console.warn(`  [WEAPON PH FAILED] bolt_action_rifle_7_62: ${e.message}`);
    manifest.failed.push(`weapon:bolt_action_rifle_7_62:${e.message}`);
  }

  console.log('=== Fetching Open-Source CC0 Weapon GLBs ===');
  await runPool(
    WEAPONS.map(([name, url]) => async () => {
      try {
        const info = await downloadFile(url, path.join(PUB, 'models', 'weapons', name), 1000);
        manifest.weapons[name.replace('.glb', '')] = `assets/models/weapons/${name}`;
        console.log(`  [WEAPON] ${name} (${Math.round(info.size / 1024)} KB)`);
      } catch (e) {
        console.warn(`  [WEAPON FAILED] ${name}: ${e.message}`);
        manifest.failed.push(`weapon:${name}:${e.message}`);
      }
    }),
    6
  );

  console.log('=== Fetching Rigged Characters ===');
  for (const [name, url] of CHARACTERS) {
    try {
      const info = await downloadFile(url, path.join(PUB, 'models', 'characters', name), 10000);
      manifest.characters[name.replace('.glb', '')] = `assets/models/characters/${name}`;
      console.log(`  [CHAR] ${name} (${Math.round(info.size / 1024)} KB)`);
    } catch (e) {
      console.warn(`  [CHAR FAILED] ${name}: ${e.message}`);
      manifest.failed.push(`char:${name}:${e.message}`);
    }
  }

  console.log('=== Fetching Real CC0 Firearm WAV SFX ===');
  await runPool(
    SFX.map(([name, url]) => async () => {
      try {
        const info = await downloadFile(url, path.join(PUB, 'sfx', name), 1000);
        manifest.sfx[name.replace('.wav', '')] = `assets/sfx/${name}`;
        console.log(`  [SFX] ${name} (${Math.round(info.size / 1024)} KB)`);
      } catch (e) {
        console.warn(`  [SFX FAILED] ${name}: ${e.message}`);
        manifest.failed.push(`sfx:${name}:${e.message}`);
      }
    }),
    5
  );

  await ensureDir(PUB);
  await fs.promises.writeFile(path.join(PUB, 'manifest.json'), JSON.stringify(manifest, null, 2));
  console.log('\n=== DONE ===');
  console.log(`HDRIs: ${Object.keys(manifest.hdris).length}/${HDRIS.length}`);
  console.log(`Textures: ${Object.keys(manifest.textures).length}/${TEXTURES.length}`);
  console.log(`Props: ${Object.keys(manifest.props).length}/${PROPS.length}`);
  console.log(`Weapons: ${Object.keys(manifest.weapons).length}/${WEAPONS.length + 1}`);
  console.log(`Characters: ${Object.keys(manifest.characters).length}/${CHARACTERS.length}`);
  console.log(`SFX: ${Object.keys(manifest.sfx).length}/${SFX.length}`);
  console.log(`Failures: ${manifest.failed.length}`, manifest.failed);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
