/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import { cameraPosition, positionWorld, texture, vec2, vec3 } from 'three/tsl';
import { Studio, loadTogether } from './studio';

const urls = import.meta.glob<string>('./assets/finishes/*.webp', { query: '?url', import: 'default', eager: true });
export async function makeFinishes(s: Studio) {
  const loader = new THREE.TextureLoader();
  const entries = await loadTogether(
    Object.entries(urls).map(async ([path, url]) => {
      const map = s.texture(await loader.loadAsync(url));
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      return [path.split('/').pop()!.replace('.webp', ''), map] as const;
    }),
  );
  const maps = Object.fromEntries(entries);
  const mapped = (key: string, repeatX = 1, repeatY = 1, roughness = 0.84) => {
    const map = maps[key];
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(repeatX, repeatY);
    return s.material(new THREE.MeshStandardMaterial({ map, roughness }));
  };
  const floor = mapped('oak', 3.9, 4.8, 0.61);
  const walnut = mapped('walnut', 1, 1, 0.55);
  const tile = mapped('celadon', 2.75, 1, 0.25);
  const bathMap = s.texture(maps.celadon.clone());
  bathMap.repeat.set(3.4, 3.1);
  const bathTile = s.material(new THREE.MeshStandardMaterial({ map: bathMap, roughness: 0.41 }));
  const ridgeline = mapped('ridgeline'),
    poster = mapped('side-a'),
    rug = mapped('kilim');
  function canvasMap(w: number, h: number, paint: (c: CanvasRenderingContext2D) => void) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    paint(canvas.getContext('2d')!);
    const map = s.texture(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }
  // Printed mulberry paper with bamboo rings and warmer light showing through at the belly.
  const paperMap = canvasMap(128, 512, (c) => {
    const wash = c.createLinearGradient(0, 0, 0, 512);
    wash.addColorStop(0, '#bda27f');
    wash.addColorStop(0.17, '#f4d9ad');
    wash.addColorStop(0.49, '#fff0cf');
    wash.addColorStop(0.79, '#f1d7ac');
    wash.addColorStop(1, '#bda587');
    c.fillStyle = wash;
    c.fillRect(0, 0, 128, 512);
    for (let y = 1; y < 512; y += 16) {
      c.fillStyle = 'rgba(103,67,40,.38)';
      c.fillRect(0, y, 128, 2);
      c.fillStyle = 'rgba(255,251,216,.68)';
      c.fillRect(0, y + 2, 128, 2);
    }
    for (let x = 0; x < 128; x += 32) {
      c.fillStyle = 'rgba(116,83,58,.15)';
      c.fillRect(x, 0, 1, 512);
    }
  });
  const shade = s.material(new THREE.MeshBasicMaterial({ map: paperMap, color: new THREE.Color(1.2, 1.07, 0.94) }));
  const glow = s.material(new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.29, 0.62) }));
  const brass = s.material(new THREE.MeshStandardMaterial({ color: '#b39864', roughness: 0.38, metalness: 0.6 }));
  // A wide-angle reflection probe captured at the vanity. Reproject it for
  // each eye and portal camera without rendering a second room every frame.
  const reflection = positionWorld.sub(cameraPosition).reflect(vec3(0, 0, 1));
  const probeUv = reflection.xy.div(reflection.z.max(0.001)).mul(vec2(-0.207107, 0.207107)).add(0.5).clamp(0.001, 0.999);
  const mirror = s.material(new THREE.MeshBasicNodeMaterial({ toneMapped: false }));
  mirror.colorNode = texture(maps.vanity, probeUv).rgb.mul(vec3(0.89, 0.95, 0.93));
  const skyline = maps['makiki-dusk'];
  skyline.wrapS = THREE.MirroredRepeatWrapping;
  skyline.repeat.x = 2;
  skyline.offset.x = 0.17;
  const sky = s.material(new THREE.MeshBasicMaterial({ map: skyline, side: THREE.BackSide, fog: false, toneMapped: false }));
  const wall = s.material(new THREE.MeshStandardMaterial({ color: '#e4d7bf', roughness: 0.95 }));
  return {
    floorLight: maps['floor-light'],
    floor,
    walnut,
    tile,
    bathTile,
    ridgeline,
    poster,
    rug,
    shade,
    glow,
    brass,
    mirror,
    sky,
    wall,
  };
}
export type Finishes = Awaited<ReturnType<typeof makeFinishes>>;
