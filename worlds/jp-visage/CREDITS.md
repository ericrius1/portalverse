# Credits & Asset Provenance

- **`assets/female_human_head_game.glb`**: Uncompressed glTF binary (1,019,424 bytes; SHA-256 `8e54537ad6b380b72861edc07cfefa3ab0866ae16a1724dd2900aca4fc7ad04a`), supplied directly by JP Whitaker from `/Users/jpw/Downloads/female_human_head_game.glb`.
  - Embedded metadata identifies the exporter as Khronos glTF Blender I/O v5.0.21 and the mesh node as `uploads_files_2958480_female+head`.
  - No creator name, source URL, or license was embedded in or supplied alongside the file; original authorship and third-party redistribution rights remain unverified.
  - The offline mesh preparation uses `headGeometry.ts` to split the single primitive into skin and eyeballs, trim the buried shoulders, and locate both eye sockets.
- The reference illustration that guided the stone/obsidian/crimson palette and monumental scale is not redistributed with this room.
- All procedural cobblestone/stone/reflection textures (`textures.ts`), fractured rubble and ruined monolith geometries (`headGeometry.ts`), deterministic corridor layout (`layout.ts`), and WebGPU TSL shaders (`index.ts`) were written specifically for `worlds/jp-visage`.

- The playable room loads `assets/head-near.glb`, `head-medium.glb`, and `head-far.glb`. Blender unwraps the near skin before decimating so the same features line up at every distance. Skin and eye triangle counts are 33,087 and 3,940 near, 9,263 and 1,182 at medium distance, and 2,480 and 472 far away. The source's authorship and license uncertainty also applies to these meshes.
- The four stone designs in `worlds/jp-visage/assets/` come from the original procedural avenue. A and B are the west and east heads at the prayer circle. C is the west head near the entrance, and D is the east head near the exit. The source seeds, crack angles, and densities come from those placements. Each bank cycles through the four designs in a fixed order, so walking through a gate or changing camera distance preserves each statue’s face.
- Mobile packs the four 1K squares into a pair of 2048 × 2048 atlases. Desktop draws each design with its own pair of 2K maps, filtered from 4K. Color maps store sRGB stone color. Lossless detail maps store tangent-space normal X/Y in red and green and tear coverage in blue. The room shades the eyes, wet streaks, and moonlight live.

## Regenerating the stone

From the repo root, run the geometry steps when the source mesh or its UVs change.

```sh
node --import tsx worlds/jp-visage/tools/export-normalized.mjs /tmp/visage-head.json
blender --background --factory-startup --python-exit-code 1 --python worlds/jp-visage/tools/prepare-lods.py -- /tmp/visage-head.json worlds/jp-visage/assets
```

Start the Vite dev server. On its local origin, run this in a WebGPU browser console to download the PNGs.

```js
const { bakeStone, bakeDesktopStone } = await import('/worlds/jp-visage/tools/bake-stone.ts');
function save(layers, nameFor) {
  for (const [i, layer] of ['color', 'detail'].entries()) {
    const link = document.createElement('a');
    link.download = nameFor(layer) + '.png';
    link.href = layers[i].toDataURL('image/png');
    link.click();
  }
}
save(await bakeStone(), layer => 'limestone-' + layer);
for (const variant of [0, 1, 2, 3]) {
  save(await bakeDesktopStone(variant), layer => 'limestone-2k-' + layer + variant);
}
```

Encode the downloaded images from the repo root.

```sh
cwebp -q 94 -m 6 ~/Downloads/limestone-color.png -o worlds/jp-visage/assets/limestone-color.webp
cwebp -lossless -m 6 ~/Downloads/limestone-detail.png -o worlds/jp-visage/assets/limestone-detail.webp
for variant in 0 1 2 3; do
  cwebp -q 95 -sharp_yuv -m 6 ~/Downloads/limestone-2k-color${variant}.png -o worlds/jp-visage/assets/limestone-2k-color${variant}.webp
  cwebp -lossless -m 6 ~/Downloads/limestone-2k-detail${variant}.png -o worlds/jp-visage/assets/limestone-2k-detail${variant}.webp
done
```
