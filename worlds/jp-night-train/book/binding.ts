import * as THREE from 'three/webgpu';
import { color, dot, float, max, mix, mx_noise_float, normalMap, reflectVector, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import bindingUrl from './binding.jpg?url';
import maskUrl from './binding-foil.png?url';
import leafUrl from './gold-leaf-normal.png?url';

export type TableMaterial = (albedo: THREE.Node<'vec3'>, foil: THREE.Node<'float'>) => THREE.MeshBasicNodeMaterial;

export function makeBinding(boardAspect: number, spineFraction: number, tableMaterial: TableMaterial) {
  const grainSize = uniform(1);
  const loader = new THREE.TextureLoader();
  const photo = loader.load(bindingUrl);
  photo.colorSpace = THREE.SRGBColorSpace;
  const mask = loader.load(maskUrl);
  const leaf = loader.load(leafUrl);
  leaf.wrapS = leaf.wrapT = THREE.RepeatWrapping;
  for (const map of [photo, mask, leaf]) map.anisotropy = 4;

  const foilUV = uv().sub(0.5).mul(vec2(boardAspect / (1165 / 1811), 1)).add(0.5);
  const stamp = texture(mask, foilUV).r;
  const foilNormal = texture(leaf, uv().mul(5)).rgb;

  function binding(part: 'front' | 'back' | 'spine') {
    const stamped = part === 'front';
    const surfaceUV = part === 'spine' ? vec2(uv().x.mul(spineFraction), uv().y) : uv();
    // Two full, untiled cuts of the same hide. Each covers 456 × 608 source
    // pixels at the same scale, clear of the original gold artwork.
    const cropY = stamped ? 92 : 676;
    const crop = (coords: THREE.Node<'vec2'>) => coords.mul(vec2(456, 608)).add(vec2(1040, cropY)).div(vec2(1601, 2000));
    // Keep the dye and wear fixed on the boards. Only rescale the fine leather detail.
    const dyeColor = texture(photo, crop(surfaceUV)).level(float(3)).rgb;
    const mirrored = surfaceUV.div(grainSize).mod(2).sub(1).abs().oneMinus();
    const grainUV = crop(mirrored);
    const grain = texture(photo, grainUV).g;
    const detail = grain.sub(texture(photo, grainUV).level(float(3)).g);
    const base = dyeColor.add(detail).max(0);
    const grainX = texture(photo, grainUV.add(vec2(1 / 1601, 0))).g.sub(grain);
    const grainY = texture(photo, grainUV.add(vec2(0, 1 / 2000))).g.sub(grain);
    const grainNormal = vec3(grainX.mul(2.4).add(0.5), grainY.mul(2.4).add(0.5), 1);
    const foil = stamped ? stamp : float(0);
    const mat = new THREE.MeshStandardNodeMaterial();
    const dye = mix(base, color('#52695e'), 0.16);
    const cloud = mx_noise_float(vec3(surfaceUV.mul(vec2(4.4, 6.2)), stamped ? 2.1 : 8.6));
    const grime = smoothstep(0.10, 0.66, cloud);
    const leather = dye.mul(mix(vec3(1), vec3(0.96, 0.86, 0.81), grime));
    const board = part === 'spine' ? leather.mul(0.86) : leather;
    mat.colorNode = mix(board, color('#e8c36a'), foil);
    mat.metalnessNode = foil.mul(0.92);
    mat.roughnessNode = mix(float(0.82), float(0.32), foil);
    mat.normalNode = normalMap(mix(grainNormal, foilNormal, foil));
    // Broad reflections of the carriage window and overhead lamp provide the
    // foil with a soft environment alongside the room's actual moving lights.
    const window = smoothstep(0.58, 0.95, reflectVector.x.abs());
    const lamp = max(0, dot(reflectVector, vec3(-0.3, 0.92, 0.25).normalize())).pow(12);
    const reflection = vec3(0.85, 0.97, 1.15).mul(window).add(vec3(2.8, 2.1, 1.35).mul(lamp)).add(0.19);
    mat.envNode = vec3(0.30).add(reflection.mul(foil));
    return { held: mat, table: tableMaterial(mat.colorNode, foil) };
  }
  const front = binding('front'), plain = binding('back'), spine = binding('spine');
  return {
    front, plain, spine, grainSize,
    dispose() {
      for (const resource of [front.held, front.table, plain.held, plain.table, spine.held, spine.table, photo, mask, leaf]) resource.dispose();
    },
  };
}
