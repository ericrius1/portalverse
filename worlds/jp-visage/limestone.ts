import * as THREE from 'three/webgpu';
import {
  Fn, clamp, color, dot, faceDirection, float, fract, min, mix, normalMap, normalView,
  positionGeometry, positionView, positionViewDirection, positionWorld, pow, smoothstep,
  texture, uv, vec2, vec3,
} from 'three/tsl';
import { STONE_DESIGNS } from './stoneDesigns';
import type { SplitHeadAssets } from './headGeometry';

type FloatNode = THREE.Node<'float'>;
type Vec3Node = THREE.Node<'vec3'>;

type Resolution = 1024 | 2048;
interface StoneMaps {
  color: THREE.Texture;
  detail: THREE.Texture;
  atlas: boolean;
}

const textures = import.meta.glob<string>('./assets/limestone-*.webp', { eager: true, query: '?url', import: 'default' });

export function loadStoneMaps(resolution: Resolution): Promise<StoneMaps[]> {
  const loader = new THREE.TextureLoader();
  const atlas = resolution === 1024;
  async function load(layer: 'color' | 'detail', index: number) {
    const name = atlas ? layer : `2k-${layer}${index}`;
    const map = await loader.loadAsync(textures[`./assets/limestone-${name}.webp`]);
    map.flipY = false;
    map.anisotropy = 4;
    map.colorSpace = layer === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    return map;
  }
  const count = atlas ? 1 : STONE_DESIGNS.length;
  return Promise.all(Array.from({ length: count }, async (_, index) => {
    const [color, detail] = await Promise.all([load('color', index), load('detail', index)]);
    return { color, detail, atlas };
  }));
}

// Overlapping portal previews and the active room can use the same GPU textures.
const roomMaps = new Map<Resolution, { maps: Promise<StoneMaps[]>; users: number }>();

export function acquireStoneMaps(resolution: Resolution) {
  let entry = roomMaps.get(resolution);
  if (!entry) {
    entry = { maps: loadStoneMaps(resolution), users: 0 };
    roomMaps.set(resolution, entry);
    const pending = entry;
    entry.maps.catch(() => {
      if (roomMaps.get(resolution) === pending) roomMaps.delete(resolution);
    });
  }
  const shared = entry;
  shared.users++;
  let released = false;
  function release() {
    if (released) return;
    released = true;
    if (--shared.users > 0) return;
    if (roomMaps.get(resolution) === shared) roomMaps.delete(resolution);
    shared.maps.then(maps => {
      for (const pair of maps) {
        pair.color.dispose();
        pair.detail.dispose();
      }
    }, () => { /* An interrupted load has no resident maps. */ });
  }
  return { maps: shared.maps, release };
}

export function sampleStone(maps: StoneMaps, seed: FloatNode, design: FloatNode, relief: FloatNode = float(1)) {
  const coords = maps.atlas ? uv().add(vec2(design.mod(2), design.div(2).floor())).mul(0.5) : uv();
  const detail = texture(maps.detail, coords);
  const normal = normalMap(detail, vec2(relief));
  normal.unpackNormalMode = THREE.NormalRGPacking;
  const tint = fract(seed.mul(11.7)).mul(0.10).add(0.95);
  return { color: texture(maps.color, coords).rgb.mul(tint), normal, tears: detail.b };
}

export function finishStone(head: SplitHeadAssets, baseColor: Vec3Node, tears: FloatNode, bloodColor: Vec3Node) {
  const grime = float(1).sub(smoothstep(0, 6.2, positionWorld.y));
  const stained = mix(baseColor, color('#1c212a'), grime.mul(0.66));
  const eyeDistance = min(positionGeometry.distance(vec3(head.leftEyeCenter)), positionGeometry.distance(vec3(head.rightEyeCenter)));
  const socketAO = float(1).sub(smoothstep(head.eyeRadius * 1.05, head.eyeRadius * 2.2, eyeDistance));
  const rim = pow(float(1).sub(clamp(dot(normalView, positionViewDirection), 0, 1)), 3.2);
  return {
    color: mix(stained, bloodColor, tears),
    roughness: mix(float(0.94), float(0.22), tears),
    rim: color('#58768b').mul(rim).mul(0.18).mul(float(1).sub(socketAO.mul(0.8))),
  };
}

/** Perturb the view-space normal by a metric height field using screen-space derivatives. */
export function bumpNormal(height: FloatNode): Vec3Node {
  return Fn(() => {
    const dpdx = positionView.dFdx();
    const dpdy = positionView.dFdy();
    const r1 = dpdy.cross(normalView);
    const r2 = normalView.cross(dpdx);
    const det = dpdx.dot(r1).mul(faceDirection);
    const grad = det.sign().mul(r1.mul(height.dFdx()).add(r2.mul(height.dFdy())));
    return det.abs().add(1e-5).mul(normalView).sub(grad).normalize();
  })() as Vec3Node;
}
