/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import {
  dot,
  float,
  materialColor,
  max,
  mix,
  normalWorld,
  positionWorld,
  smoothstep,
  texture,
  texture3D,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Studio } from './studio';
import { CEILING, ROOM_END_Z, HALF_WIDTH, DOG_BED } from './navigation';
import fieldUrl from './assets/finishes/room-light.lightfield?url';

/** Six cosine-weighted hemispheres baked against the fitted room. The two alpha
 *  channels store visibility of the low sun and of the practical lights. Sample
 *  the field from the air side of each face so thin joinery doesn't self-shadow. */
export async function lightField(s: Studio, floor: THREE.Texture) {
  const response = await fetch(fieldUrl);
  if (!response.ok || !response.body) throw new Error('Could not load the apartment light field');
  const raw = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const w = 92,
    h = 28,
    d = 116,
    count = w * h * d;
  if (raw.length !== count * 8) throw new Error('Incomplete apartment light field');
  // Lossless horizontal prediction keeps the six visibility planes small in transit.
  for (let i = 1; i < count; i++) {
    if (i % w === 0) continue;
    for (let c = 0; c < 8; c++) raw[i * 8 + c] += raw[(i - 1) * 8 + c];
  }
  const maps = [0, 4].map((offset) => {
    const bytes = new Uint8Array(count * 4);
    for (let i = 0; i < count; i++) for (let c = 0; c < 4; c++) bytes[i * 4 + c] = raw[i * 8 + offset + c];
    const map = s.texture(new THREE.Data3DTexture(bytes, w, h, d));
    map.format = THREE.RGBAFormat;
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  });
  floor.colorSpace = THREE.NoColorSpace;
  floor.flipY = false;
  floor.needsUpdate = true;
  const p = positionWorld.add(normalWorld.mul(0.085));
  const uvw = p.add(vec3(HALF_WIDTH, 0, ROOM_END_Z)).div(vec3(2 * HALF_WIDTH, CEILING, 2 * ROOM_END_Z));
  const pos = texture3D(maps[0], uvw),
    neg = texture3D(maps[1], uvw);
  const positive = max(normalWorld, 0),
    negative = max(normalWorld.negate(), 0);
  const ambient = dot(pos.rgb, positive.mul(positive)).add(dot(neg.rgb, negative.mul(negative)));
  // A finer receiver on the floor preserves chair legs, blinds and the rug's contact shadows.
  const floorUv = positionWorld.xz.add(vec2(HALF_WIDTH, ROOM_END_Z)).div(vec2(2 * HALF_WIDTH, 2 * ROOM_END_Z));
  // The original static toy was included in the floor bake. Fill just its small
  // shadow with adjacent clear floor lighting now that the ball can move.
  const toySpot = positionWorld.xz.sub(vec2(DOG_BED.x + 0.43, DOG_BED.z + 0.41)).length();
  const toyMask = float(1).sub(smoothstep(0.09, 0.22, toySpot));
  const ground = mix(texture(floor, floorUv), texture(floor, floorUv.add(vec2(0.03, 0))), toyMask);
  const onFloor = float(1)
    .sub(smoothstep(0.03, 0.08, positionWorld.y))
    .mul(smoothstep(0.7, 0.92, normalWorld.y));
  const occlusion = mix(ambient, ground.r, onFloor);
  const sun = mix(pos.a, ground.g, onFloor).mul(max(dot(normalWorld, vec3(-0.893, 0.318, -0.318)), 0));
  const lamps = mix(neg.a, ground.b, onFloor);
  const bounce = occlusion.pow(1.35).mul(0.89).add(0.11).mul(lamps.mul(0.48).add(0.52));
  const irradiance = vec3(0.9, 0.94, 1.0)
    .mul(bounce)
    .add(vec3(1.68, 0.95, 0.43).mul(sun));
  const shaded = new Map<THREE.Material, THREE.Material>();
  s.root.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const m = o.material;
    if (!(m instanceof THREE.MeshStandardMaterial) || m.transparent || m.metalness > 0.85) return;
    let baked = shaded.get(m);
    if (!baked) {
      const mat = s.material(
        new THREE.MeshStandardNodeMaterial({
          color: m.color,
          map: m.map,
          roughness: m.roughness,
          metalness: m.metalness,
          envMapIntensity: m.envMapIntensity,
          side: m.side,
          normalMap: m.normalMap,
          vertexColors: m.vertexColors,
        }),
      );
      mat.colorNode = materialColor.mul(vec4(irradiance, 1));
      baked = mat;
      shaded.set(m, baked);
    }
    o.material = baked;
  });
}
