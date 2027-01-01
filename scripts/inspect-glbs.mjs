import fs from 'node:fs';
import path from 'node:path';

function parseGlbJson(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) return null; // 'glTF'
  const jsonLen = buf.readUInt32LE(12);
  const jsonStr = buf.subarray(20, 20 + jsonLen).toString('utf8');
  return JSON.parse(jsonStr);
}

function summarizeGltf(label, json) {
  if (!json) {
    console.log(`${label}: invalid`);
    return;
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const m of json.meshes || []) {
    for (const p of m.primitives || []) {
      const posIdx = p.attributes?.POSITION;
      if (posIdx === undefined) continue;
      const acc = json.accessors?.[posIdx];
      if (!acc?.min || !acc?.max) continue;
      for (let i = 0; i < 3; i++) {
        if (acc.min[i] < min[i]) min[i] = acc.min[i];
        if (acc.max[i] > max[i]) max[i] = acc.max[i];
      }
    }
  }
  const size = min[0] === Infinity ? [0, 0, 0] : [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const fmt = (arr) => arr.map((v) => v.toFixed(3)).join(',');
  const anims = (json.animations || []).map((a) => a.name);
  const nodes = (json.nodes || []).length;
  const meshes = (json.meshes || []).length;
  console.log(`${label}: meshes=${meshes} nodes=${nodes} size=[${fmt(size)}] min=[${fmt(min)}] max=[${fmt(max)}] anims=${JSON.stringify(anims)}`);
}

const weaponsDir = path.join(process.cwd(), 'public/assets/models/weapons');
console.log('=== WEAPONS ===');
for (const entry of fs.readdirSync(weaponsDir)) {
  const full = path.join(weaponsDir, entry);
  if (entry.endsWith('.glb')) {
    summarizeGltf(entry, parseGlbJson(full));
  } else if (fs.statSync(full).isDirectory()) {
    const gltf = fs.readdirSync(full).find((f) => f.endsWith('.gltf'));
    if (gltf) summarizeGltf(entry, JSON.parse(fs.readFileSync(path.join(full, gltf), 'utf8')));
  }
}

console.log('\n=== CHARACTERS ===');
const charsDir = path.join(process.cwd(), 'public/assets/models/characters');
for (const entry of fs.readdirSync(charsDir)) {
  if (entry.endsWith('.glb')) {
    summarizeGltf(entry, parseGlbJson(path.join(charsDir, entry)));
  }
}

console.log('\n=== PROPS ===');
const propsDir = path.join(process.cwd(), 'public/assets/models/props');
for (const entry of fs.readdirSync(propsDir).sort()) {
  const full = path.join(propsDir, entry);
  if (!fs.statSync(full).isDirectory()) continue;
  const gltf = fs.readdirSync(full).find((f) => f.endsWith('.gltf'));
  if (gltf) summarizeGltf(entry, JSON.parse(fs.readFileSync(path.join(full, gltf), 'utf8')));
}
