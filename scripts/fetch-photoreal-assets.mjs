import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'public/assets');
const MANIFEST_PATH = path.join(ROOT, 'manifest.json');
const GH_BASE = 'https://raw.githubusercontent.com/cktang88/3d-fps/main/public/assets';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

async function downloadFile(url, dest, minBytes = 256) {
  ensureDir(path.dirname(dest));
  if (fs.existsSync(dest) && fs.statSync(dest).size >= minBytes) {
    return { ok: true, skipped: true, size: fs.statSync(dest).size };
  }
  const res = await fetch(url, { headers: { 'User-Agent': 'bodycam-blackout-asset-fetcher/2.0' } });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < minBytes) {
    throw new Error(`File too small (${buf.length}B) for ${url}`);
  }
  fs.writeFileSync(dest, buf);
  return { ok: true, skipped: false, size: buf.length };
}

async function fetchPolyHavenGltf(slug, outDir, resPref = ['1k', '2k']) {
  const apiRes = await fetch(`https://api.polyhaven.com/files/${slug}`, {
    headers: { 'User-Agent': 'bodycam-blackout-asset-fetcher/2.0' },
  });
  if (!apiRes.ok) throw new Error(`PolyHaven API ${apiRes.status} for ${slug}`);
  const data = await apiRes.json();
  const gltfSet = data.gltf;
  if (!gltfSet) throw new Error(`No gltf for ${slug}`);
  let picked = null;
  for (const r of resPref) {
    if (gltfSet[r]?.gltf) {
      picked = gltfSet[r].gltf;
      break;
    }
  }
  if (!picked) {
    const firstKey = Object.keys(gltfSet)[0];
    picked = gltfSet[firstKey]?.gltf;
  }
  if (!picked?.url) throw new Error(`Missing gltf url for ${slug}`);

  const mainName = path.basename(picked.url);
  const mainDest = path.join(outDir, mainName);
  await downloadFile(picked.url, mainDest, 512);
  if (picked.include) {
    const entries = Object.entries(picked.include);
    await Promise.all(
      entries.map(([rel, info]) => downloadFile(info.url, path.join(outDir, rel), 128))
    );
  }
  return path.relative(path.resolve(process.cwd(), 'public'), mainDest).replace(/\\/g, '/');
}

async function runPool(items, concurrency, workerFn) {
  let idx = 0;
  const failed = [];
  const workers = Array.from({ length: concurrency }, async () => {
    while (idx < items.length) {
      const i = idx++;
      const item = items[i];
      try {
        await workerFn(item);
      } catch (err) {
        console.error(`FAIL [${item.label}]:`, err.message);
        failed.push({ label: item.label, error: err.message });
      }
    }
  });
  await Promise.all(workers);
  return failed;
}

async function main() {
  const existing = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'))
    : { hdris: {}, textures: {}, props: {}, weapons: {}, characters: {}, sfx: {} };

  const manifest = {
    ...existing,
    fpWeapons: existing.fpWeapons || {},
    hqWeapons: existing.hqWeapons || {},
    optics: existing.optics || '',
    decalAtlas: existing.decalAtlas || {},
    vfxFlipbooks: existing.vfxFlipbooks || {},
    texturesHq: existing.texturesHq || {},
    armsTextures: existing.armsTextures || {},
    failed: [],
  };

  const tasks = [];

  // 1. High-Poly FP Weapon + Gloved Arms Rigs
  const fpFiles = [
    'm4a1', 'ak47', 'scarl', 'mp5a5', 'shotgun', 'awm', 'm1911', 'p226', 'vss', 'm24',
  ];
  for (const id of fpFiles) {
    const dest = path.join(ROOT, 'models/fp', `${id}.glb`);
    tasks.push({
      label: `fp:${id}`,
      run: async () => {
        const r = await downloadFile(`${GH_BASE}/models/fp/${id}.glb`, dest, 10000);
        manifest.fpWeapons[id] = `assets/models/fp/${id}.glb`;
        console.log(`  ok fp/${id}.glb (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }
  for (const af of ['arms_basecolor.webp', 'arms_normal.webp']) {
    const dest = path.join(ROOT, 'models/fp', af);
    tasks.push({
      label: `fp_tex:${af}`,
      run: async () => {
        await downloadFile(`${GH_BASE}/models/fp/${af}`, dest, 5000);
        manifest.armsTextures[af.replace('.webp', '')] = `assets/models/fp/${af}`;
      },
    });
  }

  // 2. High-Poly Real 3D Optics
  tasks.push({
    label: 'optics',
    run: async () => {
      const dest = path.join(ROOT, 'models/weapons/optics.glb');
      const r = await downloadFile(`${GH_BASE}/models/weapons/optics.glb`, dest, 10000);
      manifest.optics = 'assets/models/weapons/optics.glb';
      console.log(`  ok optics.glb (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
    },
  });

  // 3. High-Poly World / Workbench Weapons
  const hqFiles = ['m4a1', 'ak47', 'scarl', 'mp5a5', 'shotgun', 'awm', 'm1911', 'p226'];
  for (const id of hqFiles) {
    const dest = path.join(ROOT, 'models/weapons_hq', `${id}.glb`);
    tasks.push({
      label: `hq:${id}`,
      run: async () => {
        const r = await downloadFile(`${GH_BASE}/models/weapons/${id}.glb`, dest, 10000);
        manifest.hqWeapons[id] = `assets/models/weapons_hq/${id}.glb`;
        console.log(`  ok weapons_hq/${id}.glb (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }

  // 4. Real Modern Tactical Military Soldiers
  for (const [key, srcName, dstName] of [
    ['soldier_mil', 'soldier.glb', 'soldier_mil.glb'],
    ['soldier_tac', 'soldier_tac.glb', 'soldier_tac.glb'],
  ]) {
    const dest = path.join(ROOT, 'models/characters', dstName);
    tasks.push({
      label: `char:${key}`,
      run: async () => {
        const r = await downloadFile(`${GH_BASE}/models/characters/${srcName}`, dest, 50000);
        manifest.characters[key] = `assets/models/characters/${dstName}`;
        console.log(`  ok characters/${dstName} (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }

  // 5. Vehicles & Setpieces (Destroyed Ford Crown Vic + Black Hawk UH-60)
  for (const [slug, rel] of [
    ['burnt_car', 'ambience/models/burnt_car/burnt_car.glb'],
    ['uh60', 'ambience/models/uh60/uh60.glb'],
  ]) {
    const dest = path.join(ROOT, 'models/props', `${slug}.glb`);
    tasks.push({
      label: `veh:${slug}`,
      run: async () => {
        const r = await downloadFile(`${GH_BASE}/${rel}`, dest, 50000);
        manifest.props[slug] = `assets/models/props/${slug}.glb`;
        console.log(`  ok props/${slug}.glb (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }

  // 6. Industrial GLB Props from cktang88/3d-fps (Poly Haven optimized WebP GLBs)
  const ghProps = [
    'bay_shutter', 'rollershutter_door', 'exterior_aircon_unit', 'barrel_stove',
    'old_tyre', 'rusted_wheel_rim_01', 'propane_tank', 'cardboard_box_01',
    'metal_trash_can', 'WetFloorSign_01', 'water_manhole_cover', 'security_light',
    'hanging_industrial_lamp', 'utility_box_01', 'utility_box_02', 'street_lamp_02',
    'Barrel_02', 'wooden_crate_02',
  ];
  for (const slug of ghProps) {
    const dest = path.join(ROOT, 'models/props', `${slug}.glb`);
    tasks.push({
      label: `ghprop:${slug}`,
      run: async () => {
        const r = await downloadFile(`${GH_BASE}/models/props/${slug}/${slug}.glb`, dest, 10000);
        manifest.props[slug] = `assets/models/props/${slug}.glb`;
        console.log(`  ok props/${slug}.glb (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }

  // 7. 2K PBR Textures (ambientCG + Poly Haven WebP sets)
  const hqTextures = [
    'Asphalt031', 'Bricks097', 'Concrete034', 'Concrete047A', 'Concrete048',
    'Facade018A', 'Facade020A', 'Ground110', 'Leaking003', 'MetalWalkway013',
    'Plaster003', 'OfficeCeiling006', 'corrugated_iron', 'rusty_painted_metal',
  ];
  for (const name of hqTextures) {
    const hasAlpha = name === 'Leaking003' || name === 'MetalWalkway013';
    const colorFile = hasAlpha ? 'ColorA.webp' : 'Color.webp';
    const dir = path.join(ROOT, 'textures_hq', name);
    tasks.push({
      label: `texhq:${name}`,
      run: async () => {
        await Promise.all([
          downloadFile(`${GH_BASE}/textures/${name}/${colorFile}`, path.join(dir, colorFile), 1000),
          downloadFile(`${GH_BASE}/textures/${name}/NormalGL.webp`, path.join(dir, 'NormalGL.webp'), 1000),
          downloadFile(`${GH_BASE}/textures/${name}/Roughness.webp`, path.join(dir, 'Roughness.webp'), 1000),
        ]);
        manifest.texturesHq[name] = {
          diff: `assets/textures_hq/${name}/${colorFile}`,
          nor: `assets/textures_hq/${name}/NormalGL.webp`,
          rough: `assets/textures_hq/${name}/Roughness.webp`,
        };
        console.log(`  ok textures_hq/${name}`);
      },
    });
  }

  // 8. DecalAtlas (Leaking, Graffiti, Asphalt Damage, Tire Tracks, Stencils)
  for (const f of ['ColorA.webp', 'NormalGL.webp', 'Roughness.webp']) {
    const dest = path.join(ROOT, 'textures_hq/DecalAtlas', f);
    tasks.push({
      label: `decal:${f}`,
      run: async () => {
        await downloadFile(`${GH_BASE}/textures/DecalAtlas/${f}`, dest, 5000);
        const key = f.startsWith('Color') ? 'diff' : f.startsWith('Normal') ? 'nor' : 'rough';
        manifest.decalAtlas[key] = `assets/textures_hq/DecalAtlas/${f}`;
      },
    });
  }

  // 9. VFX Flipbooks (Unity Labs CC0)
  for (const [key, fname] of [
    ['explosion', 'explosion01_5x5.webp'],
    ['flame', 'flame03_16x4.webp'],
    ['smoke', 'wispysmoke02_8x8.webp'],
  ]) {
    const dest = path.join(ROOT, 'vfx', fname);
    tasks.push({
      label: `vfx:${key}`,
      run: async () => {
        await downloadFile(`${GH_BASE}/ambience/vfx/${fname}`, dest, 5000);
        manifest.vfxFlipbooks[key] = `assets/vfx/${fname}`;
      },
    });
  }

  // 10. Poly Haven Foliage, Trees, Rubble, Architecture (1k gltf for fast local bundling while staying photo-scanned!)
  const phModels = [
    'fir_tree_01', 'pine_tree_01', 'tree_small_02',
    'shrub_01', 'shrub_02', 'fern_02',
    'grass_medium_01', 'grass_medium_02', 'weed_plant_02',
    'rock_moss_set_01', 'boulder_01',
    'modular_fire_escape', 'modular_airduct_rectangular_01',
    'overhead_crane', 'old_gas_mask',
  ];
  for (const slug of phModels) {
    tasks.push({
      label: `ph:${slug}`,
      run: async () => {
        const rel = await fetchPolyHavenGltf(slug, path.join(ROOT, 'models/props', slug), ['1k', '2k']);
        manifest.props[slug] = rel;
        console.log(`  ok polyhaven/${slug} -> ${rel}`);
      },
    });
  }

  // 11. Poly Haven 2K HDRIs (bright overcast Unrecord/Bodycam sky + gritty burnt warehouse!)
  const phHdris = [
    ['overcast', 'kloofendal_overcast_puresky', 'overcast.hdr'],
    ['burnt_warehouse', 'burnt_warehouse', 'burnt_warehouse.hdr'],
  ];
  for (const [key, slug, filename] of phHdris) {
    tasks.push({
      label: `hdri:${slug}`,
      run: async () => {
        const url = `https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/${slug}_2k.hdr`;
        const dest = path.join(ROOT, 'hdri', filename);
        const r = await downloadFile(url, dest, 100000);
        manifest.hdris[filename] = `assets/hdri/${filename}`;
        console.log(`  ok hdri/${filename} (${Math.round(r.size / 1024)}KB${r.skipped ? ' cached' : ''})`);
      },
    });
  }

  console.log(`Fetching ${tasks.length} photoreal asset entries (concurrency 6)...`);
  const failed = await runPool(tasks, 6, (t) => t.run());
  manifest.failed = failed;
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));

  console.log(`\nDONE! Failed: ${failed.length}`);
  if (failed.length > 0) {
    console.log(failed);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
