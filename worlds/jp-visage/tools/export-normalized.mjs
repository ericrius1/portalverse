// Run from repository root:
// node --import tsx worlds/jp-visage/tools/export-normalized.mjs /tmp/head.json
import { readFile, writeFile } from 'node:fs/promises';
import { loadSplitHead } from '../headGeometry.ts';
globalThis.ProgressEvent ??= class { constructor(type, props) { Object.assign(this, props); this.type = type; } };
const source = await readFile(new URL('../assets/female_human_head_game.glb', import.meta.url));
const head = await loadSplitHead('data:model/gltf-binary;base64,' + source.toString('base64'));
const parts = { eyeCenters: [head.leftEyeCenter.toArray(), head.rightEyeCenter.toArray()], eyeRadius: head.eyeRadius };
for (const name of ['skin', 'eyes']) {
  const g = head[name];
  parts[name] = { positions: Array.from(g.attributes.position.array), normals: Array.from(g.attributes.normal.array), indices: Array.from(g.index.array) };
}
await writeFile(process.argv[2], JSON.stringify(parts));
