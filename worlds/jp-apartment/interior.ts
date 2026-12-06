import * as THREE from 'three/webgpu';
import { seededRandom } from '@portalverse/core/rooms/kit';
import { Studio, type Finish } from './studio';
import { CEILING as H, DOOR_HEIGHT, DOOR_WIDTH, ROOM_END_Z as Z, HALF_WIDTH as W, DOG_BED, WATER_BOWL, FOOD_BOWL, BOWL_RADIUS } from './navigation';
import type { Finishes } from './finishes';

const cream = '#dfd2b9',
  oak = '#aa7853',
  walnut = '#674633',
  ink = '#323c34',
  deep = '#344a41',
  clay = '#b75e42';
const Q = Math.PI / 2;
const bottle: [number, number][] = [
  [0, 0],
  [0.27, 0],
  [0.43, 0.1],
  [0.5, 0.35],
  [0.44, 0.54],
  [0.21, 0.7],
  [0.18, 0.94],
  [0.18, 1],
  [0.12, 1],
  [0.12, 0.83],
];
const bowl: [number, number][] = [
  [0, 0],
  [0.12, 0],
  [0.27, 0],
  [0.45, 0.54],
  [0.5, 0.93],
  [0.49, 1],
  [0.45, 0.96],
  [0.41, 0.63],
  [0.2, 0.17],
  [0, 0.17],
];
const shade: [number, number][] = [
  [0.14, -0.5],
  [0.28, -0.46],
  [0.42, -0.34],
  [0.49, -0.17],
  [0.5, 0],
  [0.49, 0.17],
  [0.42, 0.34],
  [0.28, 0.46],
  [0.14, 0.5],
];

function lantern(s: Studio, f: Finishes, x: number, z: number, y: number, w: number, h: number) {
  const top = y + h / 2;
  s.cyl(x, (H + top) / 2, z, 0.014, H - top, 0.014, ink);
  s.cyl(x, H - 0.028, z, 0.13, 0.055, 0.13, ink);
  s.lathe(shade, x, y, z, w, h, w, f.shade);
  s.cyl(x, top + 0.008, z, w * 0.28, 0.025, w * 0.28, ink);
  s.cyl(x, y - h / 2, z, w * 0.28, 0.018, w * 0.28, '#ae8e68');
}
function framed(s: Studio, x: number, y: number, z: number, w: number, h: number, art: Finish, facing = 0) {
  const nx = Math.sin(facing),
    nz = Math.cos(facing);
  s.box(x, y, z, w + 0.055, h + 0.055, 0.064, walnut, facing);
  s.surface(x + nx * 0.034, y, z + nz * 0.034, w, h, art, facing);
}
function mug(s: Studio, x: number, y: number, z: number, color: string) {
  s.pickup('mug', () => {
    s.cyl(x, y + 0.052, z, 0.105, 0.104, 0.105, color);
    s.cyl(x, y + 0.106, z, 0.087, 0.004, 0.087, '#563c2c');
    s.sphere(x + 0.06, y + 0.057, z, 0.056, 0.064, 0.027, color);
  });
}
function books(s: Studio, x: number, y: number, z: number, n: number, yaw = 0) {
  const colors = ['#405858', '#b17455', '#e4d7ae', '#55484b', '#c49460'];
  for (let i = 0; i < n; i++) {
    const a = yaw + Math.sin(i * 3) * 0.13,
      xx = x + Math.sin(i) * 0.018,
      zz = z + Math.cos(i) * 0.013,
      yy = y + i * 0.037;
    s.pickup('book', () => {
      s.box(xx, yy + 0.018, zz, 0.32, 0.035, 0.225, colors[i % 5], a);
      s.box(xx, yy + 0.019, zz + 0.001, 0.314, 0.021, 0.222, '#d9cba9', a);
    });
  }
}
function vase(s: Studio, x: number, y: number, z: number, h: number, color: string, stems = false) {
  const group = s.pickup('vase', () => {
    s.lathe(bottle, x, y, z, h * 0.66, h, h * 0.66, color);
    if (!stems) return;
    for (let i = 0; i < 5; i++) {
      const angle = i * 2.35,
        xx = x + Math.cos(angle) * h * 0.11,
        zz = z + Math.sin(angle) * h * 0.11;
      const hh = h * (0.57 + 0.24 * Math.cos(i * 3));
      s.cyl(xx, y + h + hh / 2 - 0.05, zz, 0.009, hh, 0.009, '#626741', 0, angle, Math.sin(i) * 0.18);
      s.sphere(xx + Math.sin(i) * 0.025, y + h + hh * 0.82, zz, 0.049, hh * 0.35, 0.035, '#b19a68');
    }
  });
  // Dried stems follow the vase but do not make an invisible solid above its rim.
  for (const part of group.children.slice(1)) part.userData.apartmentCollision = false;
}
function windowWall(s: Studio, f: Finishes, side: number, begin: number, end: number) {
  const x = side * W,
    z = (begin + end) / 2,
    d = end - begin;
  const overSink = side > 0 && end < 0;
  const sill = overSink ? 1.19 : 0.64,
    head = overSink ? 2.38 : 2.73;
  s.box(x, sill / 2, z, 0.18, sill, d, f.wall);
  s.box(x, (head + H) / 2, z, 0.18, H - head, d, f.wall);
  s.box(x - side * 0.073, sill + 0.024, z, 0.37, 0.062, d + 0.04, f.walnut);
  s.box(x, head - 0.025, z, 0.105, 0.05, d, ink);
  s.box(x, sill + 0.065, z, 0.105, 0.065, d, ink);
  const bays = Math.ceil(d / 1.45);
  for (let i = 0; i <= bays; i++) s.box(x, (head + sill) / 2, begin + (d * i) / bays, 0.085, head - sill, 0.045, ink);
  if (!overSink) s.box(x, 2.33, z, 0.065, 0.035, d, ink);
  // Slatted blinds are drawn up, leaving the city in view.
  for (let i = 0; i < 4; i++) s.box(x - side * 0.072, head - 0.045 - i * 0.052, z, 0.112, 0.019, d - 0.06, '#b89773');
  s.box(x - side * 0.08, (head + sill) / 2, begin + 0.12, 0.012, head - sill - 0.09, 0.012, '#956e52');
}
export function shell(s: Studio, f: Finishes) {
  s.surface(0, 0, 0, W * 2 + 0.04, Z * 2 + 0.26, f.floor, 0, -Q);
  // Plaster ceiling skin; the exposed services and structural slab sit above it.
  s.box(0, H + 0.0275, 0, W * 2 + 0.2, 0.055, Z * 2 - 0.14, '#e6ddcb');
  for (const side of [-1, 1]) {
    const runs =
      side < 0
        ? [
            [-5.98, -2.14],
            [0.87, 5.92],
          ]
        : [
            [-2.9, -2.16],
            [2.53, 5.78],
          ];
    let prev = -Z;
    for (const [a, b] of [...runs, [Z, Z]]) {
      if (a > prev) s.box(side * W, H / 2, (a + prev) / 2, 0.18, H, a - prev, f.wall);
      if (b > a) windowWall(s, f, side, a, b);
      prev = b;
    }
    s.nav.add(side * W, H / 2, 0, 0.18, H, 2 * Z + 0.22).blocksToys = false;
    s.box(side * (W - 0.095), 0.058, 0, 0.055, 0.116, 2 * Z, oak);
    // Preserve the inside wall faces while recessing every cut end cap behind
    // the siding, including the small vertical edges above the door header.
    const endWallZ = side * (Z - 0.0725);
    for (const sign of [-1, 1]) {
      const width = W - DOOR_WIDTH / 2;
      s.solid(sign * (DOOR_WIDTH / 2 + width / 2), H / 2, endWallZ, width, H, 0.025, f.wall);
      s.box(sign * (DOOR_WIDTH / 2 + width / 2), 0.06, side * (Z - 0.095), width, 0.12, 0.04, oak);
      s.box(sign * (DOOR_WIDTH / 2 + 0.047), DOOR_HEIGHT / 2, side * (Z - 0.12), 0.095, DOOR_HEIGHT, 0.11, f.walnut);
      s.box(sign * (DOOR_WIDTH / 2 + 0.008), DOOR_HEIGHT / 2, side * (Z - 0.12), 0.012, DOOR_HEIGHT, 0.016, f.brass);
    }
    s.solid(0, (H + DOOR_HEIGHT) / 2, endWallZ, DOOR_WIDTH, H - DOOR_HEIGHT, 0.025, f.wall);
    s.box(0, DOOR_HEIGHT + 0.048, side * (Z - 0.12), DOOR_WIDTH + 0.18, 0.096, 0.11, f.walnut);
    s.box(0, 0.009, side * (Z - 0.012), DOOR_WIDTH, 0.018, 0.23, f.brass);
    // The wall doors are ordinary closed joinery. The live portals stand in
    // front of them, so arriving visitors look straight into the furnished room.
    s.solid(0, DOOR_HEIGHT / 2, side * (Z - 0.07), DOOR_WIDTH - 0.018, DOOR_HEIGHT - 0.018, 0.08, deep);
    for (const leaf of [-1, 1]) {
      const x = leaf * DOOR_WIDTH / 4;
      for (const face of [-1, 1]) {
        const z = side * (Z - 0.07) + face * 0.047;
        for (const y of [0.64, 1.73]) {
          s.box(x, y, z, DOOR_WIDTH / 2 - 0.14, 0.94, 0.016, '#42594d');
          s.box(x, y, z + face * 0.009, DOOR_WIDTH / 2 - 0.19, 0.89, 0.009, '#384f43');
        }
        s.box(leaf * 0.095, 1.04, z + face * 0.014, 0.034, 0.19, 0.025, f.brass);
        s.box(leaf * 0.15, 1.07, z + face * 0.052, 0.14, 0.024, 0.025, f.brass);
      }
    }
    s.box(0, DOOR_HEIGHT / 2, side * (Z - 0.116), 0.014, DOOR_HEIGHT - 0.03, 0.01, ink);
  }
  // A full-height record wall doubles as the bedroom's enclosure.
  s.solid(-3.1, H / 2, 0.14, 4.2, H, 0.16, deep);
  s.solid(-1.07, H / 2, -0.67, 0.14, H, 1.46, f.wall);
  s.solid(-1.07, H / 2, -4.925, 0.14, H, 3.61, f.wall);
  s.box(-1.07, (H + 2.4) / 2, -2.26, 0.14, H - 2.4, 1.72, f.wall);
  for (const z of [-3.12, -1.4]) s.box(-1.07, 1.2, z, 0.18, 2.4, 0.06, f.walnut);
  s.box(-1.07, 2.41, -2.26, 0.18, 0.07, 1.8, f.walnut);
  // Bath enters off the back hall. The writing nook is on its sunny side.
  s.solid(3.14, H / 2, -3.17, 4.12, H, 0.14, f.wall);
  s.solid(1.08, H / 2, -3.57, 0.14, H, 0.88, f.wall);
  s.solid(1.08, H / 2, -6.045, 0.14, H, 1.37, f.wall);
  s.box(1.08, (H + 2.35) / 2, -4.69, 0.14, H - 2.35, 1.35, f.wall);
  for (const z of [-5.36, -4.01]) s.box(1.08, 1.175, z, 0.18, 2.35, 0.06, walnut);
  s.box(1.08, 2.36, -4.69, 0.18, 0.066, 1.4, walnut);
  // Sliding doors sit open against the partitions. The bedroom has translucent
  // linen panels, and the bath has a solid timber leaf with a recessed pull.
  s.solid(-1.155, 1.18, -3.54, 0.058, 2.34, 1.42, f.walnut);
  for (const x of [-1.19, -1.122]) {
    for (const y of [0.65, 1.73]) s.box(x, y, -3.54, 0.012, 0.99, 1.24, '#c6bb9e');
    s.box(x, 1.08, -2.91, 0.022, 0.14, 0.043, ink);
  }
  s.box(-1.16, 2.41, -2.92, 0.096, 0.035, 3.06, ink);
  s.solid(1.16, 1.14, -5.76, 0.055, 2.27, 1.27, f.walnut);
  for (const x of [1.126, 1.194]) s.box(x, 1.06, -5.2, 0.022, 0.16, 0.044, ink);
  s.box(1.16, 2.35, -5.19, 0.09, 0.034, 2.51, ink);
  // Trim and reveals make the ends of the partitions legible from either direction.
  for (const [x, z, w, d] of [
    [-3.1, 0.245, 4.2, 0.04],
    [-3.1, 0.034, 4.2, 0.04],
    [3.14, -3.071, 4.12, 0.04],
    [-0.98, -4.925, 0.035, 3.61],
    [-0.98, -0.67, 0.035, 1.46],
    [0.99, -6.045, 0.035, 1.37],
    [0.99, -3.57, 0.035, 0.88],
  ])
    s.box(x, 0.06, z, w, 0.12, d, oak);
  // Crown at the glazing conceals a continuous warm light along the pelmet.
  for (const side of [-1, 1]) {
    s.box(side * (W - 0.11), H - 0.065, 0, 0.22, 0.13, 2 * Z, '#d3c5ab');
    s.box(side * (W - 0.205), H - 0.137, 0, 0.024, 0.019, 2 * Z - 0.12, f.glow);
  }
  for (const z of [-5.9, -1.7, 4.5]) {
    s.cyl(0.05, H - 0.013, z, 0.12, 0.023, 0.12, '#977d5f');
    s.cyl(0.05, H - 0.028, z, 0.085, 0.01, 0.085, f.glow);
  }
}

export function listeningRoom(s: Studio, f: Finishes) {
  const random = seededRandom(1974);
  s.surface(-3.0, 0.012, 3.54, 3.66, 4.27, f.rug, 0, -Q);
  // Two fields of fluted walnut bookend a green alcove.
  for (const x0 of [-5.11, -1.81]) {
    s.box(x0 + 0.36, H / 2, 0.267, 0.77, H, 0.08, '#4c352a');
    for (let i = 0; i < 10; i++) s.box(x0 + i * 0.078, H / 2, 0.328, 0.043, H, 0.058, f.walnut);
  }
  framed(s, -3.12, 1.97, 0.268, 1.47, 1.74, f.poster);
  // Hi-fi console, open-front LP storage and a brushed-aluminium receiver.
  const cx = -3.1,
    cz = 0.72,
    w = 2.53;
  s.nav.add(cx, 0.35, cz, w, 0.7, 0.62).blocksToys = false;
  s.contact(cx, cz, w * 1.15, 1.09);
  for (const dx of [-1.0, 1.0]) for (const dz of [-0.18, 0.18]) s.cyl(cx + dx, 0.1, cz + dz, 0.063, 0.2, 0.063, walnut);
  for (const y of [0.21, 0.68]) s.solid(cx, y, cz, w, 0.067, 0.58, f.walnut);
  for (const dx of [-1.226, -0.45, 0.4, 1.226]) s.solid(cx + dx, 0.44, cz, 0.054, 0.45, 0.55, f.walnut);
  s.solid(cx, 0.43, 0.453, w, 0.43, 0.035, '#443629');
  const jackets = ['#996e53', '#d59b72', '#dbcaa0', '#4d6159', '#a7503d', '#536f70', '#d9b872', '#403c37'];
  for (const x of [-4.25, -2.61]) {
    for (let i = 0; i < 16; i++) {
      const h = 0.315 + random() * 0.073,
        d = 0.295 + random() * 0.022;
      s.pickup('record', () => {
        s.box(x + i * 0.037, 0.248 + h / 2, 0.885, 0.03, h, d, jackets[Math.floor(random() * jackets.length)]);
        s.box(x + i * 0.037, 0.28 + random() * 0.08, 0.887 + d / 2, 0.021, 0.009, 0.006, cream);
      });
    }
  }
  s.box(-3.13, 0.351, 0.795, 0.75, 0.195, 0.38, '#a49e8b');
  s.box(-3.13, 0.357, 0.992, 0.71, 0.154, 0.018, '#bdb8a3');
  s.box(-3.15, 0.378, 1.002, 0.35, 0.062, 0.008, '#33483c');
  for (let i = 0; i < 16; i++) s.box(-3.3 + i * 0.021, 0.378, 1.01, 0.004, 0.018, 0.004, '#d6b76b');
  for (const x of [-3.43, -2.84]) s.cyl(x, 0.348, 1.013, 0.065, 0.029, 0.065, f.brass, Q);
  // The record and its label turn independently of the plinth and tonearm.
  s.box(-3.68, 0.752, 0.752, 0.65, 0.068, 0.38, f.walnut);
  s.cyl(-3.77, 0.797, 0.755, 0.329, 0.021, 0.329, '#212421');
  const record = new THREE.Group();
  record.position.set(-3.77, 0.808, 0.755);
  for (const [r, color, y] of [
    [0.075, '#c46e47', 0.002],
    [0.017, '#e2b16d', 0.004],
  ] as const) {
    const mesh = new THREE.Mesh(
      s.geometry(new THREE.CylinderGeometry(r / 2, r / 2, 0.005, 32)),
      s.material(new THREE.MeshStandardMaterial({ color })),
    );
    mesh.position.y = y;
    record.add(mesh);
  }
  const dot = new THREE.Mesh(
    s.geometry(new THREE.BoxGeometry(0.006, 0.003, 0.019)),
    s.material(new THREE.MeshBasicMaterial({ color: '#ead5b0' })),
  );
  dot.position.set(0, 0.006, 0.023);
  record.add(dot);
  s.root.add(record);
  s.cyl(-3.448, 0.811, 0.666, 0.047, 0.067, 0.047, '#9e9c8b');
  s.box(-3.5, 0.843, 0.752, 0.014, 0.014, 0.206, f.brass, -0.5);
  s.box(-3.552, 0.836, 0.843, 0.028, 0.026, 0.055, ink, -0.5);
  books(s, -2.4, 0.714, 0.76, 3, -0.12);
  vase(s, -2.03, 0.714, 0.69, 0.29, '#aa7254', true);
  for (const x of [-4.77, -1.49]) {
    s.nav.add(x, 0.51, 0.72, 0.43, 1.02, 0.43);
    s.contact(x, 0.72, 0.66, 0.66);
    s.box(x, 0.555, 0.72, 0.43, 0.86, 0.43, f.walnut);
    s.box(x, 0.551, 0.944, 0.39, 0.81, 0.025, '#333932');
    s.box(x, 0.096, 0.72, 0.32, 0.17, 0.31, ink);
    for (const [y, r] of [
      [0.43, 0.28],
      [0.764, 0.13],
    ]) {
      s.cyl(x, y, 0.966, r + 0.035, 0.018, r + 0.035, '#a39172', Q);
      s.cyl(x, y, 0.979, r, 0.02, r, '#222926', Q);
      s.cyl(x, y, 0.994, r * 0.75, 0.012, r * 0.75, '#525447', Q);
      s.sphere(x, y, 1.005, r * 0.38, r * 0.38, 0.045, '#272d27');
    }
  }
  s.model('sofa', -3.14, 0, 5.72, [2.79, 0.96, 1.06], Math.PI);
  // Loose woven throw cushions on the sofa are sewn in textiles.ts so they
  // share the room's flax linen weave and sit grounded against the backrest.
  s.model('armchair', -4.48, 0, 2.86, [0.95, 0.81, 0.96], 1.24);
  s.cyl(-3.01, 0.4, 3.62, 1.18, 0.086, 0.74, f.walnut);
  for (const [dx, dz] of [
    [-0.38, 0.16],
    [0.35, 0.16],
    [0.02, -0.2],
  ])
    s.cyl(-3.01 + dx, 0.197, 3.62 + dz, 0.064, 0.39, 0.064, walnut);
  s.nav.add(-3.01, 0.22, 3.62, 1.16, 0.44, 0.71);
  s.contact(-3.01, 3.62, 1.55, 1.0);
  books(s, -3.25, 0.444, 3.65, 2, 0.13);
  mug(s, -2.77, 0.444, 3.62, '#a65b3d');
  s.model('monstera', -4.72, 0, 4.46, [0.81, 0.99, 0.79], 0.6);
  s.model('leafy-plant', -1.46, 0, 1.6, [0.69, 0.78, 0.69], 2.6);
  // The Shiba's low oval cushion has a piped edge and a familiar ball.
  const bolster: [number, number][] = [
    [0, 0],
    [0.4, 0.04],
    [0.48, 0.14],
    [0.5, 0.47],
    [0.485, 0.83],
    [0.45, 1],
    [0.415, 0.95],
    [0.39, 0.72],
    [0.38, 0.42],
    [0.28, 0.37],
    [0, 0.34],
  ];
  s.lathe(bolster, DOG_BED.x, 0.012, DOG_BED.z, 0.96, 0.16, 0.8, '#7e8d75');
  s.sphere(DOG_BED.x, 0.061, DOG_BED.z, 0.735, 0.038, 0.61, '#aeb297');
  for (let i = 0; i < 42; i++) {
    const angle = (i * Math.PI) / 21;
    s.box(
      DOG_BED.x + Math.sin(angle) * 0.436,
      0.169,
      DOG_BED.z + Math.cos(angle) * 0.358,
      0.018,
      0.003,
      0.005,
      '#b6ba9f',
      angle,
    );
  }
  // Feeding station on the hallway face of the short wall beside the speaker.
  s.box(WATER_BOWL.x, 0.009, (WATER_BOWL.z + FOOD_BOWL.z) / 2, 0.32, 0.017, 0.66, '#b09a7b');
  const waterBowl = s.pickup('bowl', () => s.lathe(bowl, WATER_BOWL.x, 0.02, WATER_BOWL.z,
    2 * BOWL_RADIUS, 0.09, 2 * BOWL_RADIUS, '#708271'));
  waterBowl.name = 'Water bowl'; waterBowl.userData.waterBowl = true;
  const foodBowl = s.pickup('bowl', () => s.lathe(bowl, FOOD_BOWL.x, 0.02, FOOD_BOWL.z,
    2 * BOWL_RADIUS, 0.09, 2 * BOWL_RADIUS, '#708271'));
  foodBowl.name = 'Food bowl';
  s.contact(DOG_BED.x, DOG_BED.z, 1.16, 0.95);
  lantern(s, f, -3.53, 3.1, 2.53, 0.91, 0.53);
  s.light(-3.53, 2.3, 3.1, '#ffd6a5', 12, 6);
  // Picture light, with a pass of light washing the print and LPs.
  s.box(-3.12, 2.99, 0.455, 1.1, 0.042, 0.13, f.brass);
  s.box(-3.12, 2.959, 0.48, 1.02, 0.015, 0.07, f.glow);
  s.light(-3.12, 2.76, 1.01, '#ffdcab', 3.9, 3.45);
  return record;
}

export function kitchen(s: Studio, f: Finishes) {
  // The fitted run reads left to right: counter, range, sink, three counters,
  // then the refrigerator. Keep the hood, upper cabinets and dressing aligned.
  const x = 4.8;
  s.surface(5.087, 1.45, 0.125, 3.13, 1.09, f.tile, -Q);
  const units = [
    [-2.53, 0.82],
    [-0.27, 0.84],
    [0.56, 0.82],
    [1.33, 0.72],
  ];
  for (const [z, d] of units) {
    s.solid(x, 0.47, z, 0.69, 0.8, d - 0.012, '#6f8170');
    s.box(x - 0.325, 0.45, z, 0.066, 0.7, d - 0.053, '#879582');
    s.box(x - 0.364, 0.745, z, 0.035, 0.028, 0.24, f.brass);
    s.solid(x, 0.9, z, 0.78, 0.065, d + 0.004, '#ddd2b7');
    s.box(x - 0.01, 0.054, z, 0.57, 0.104, d - 0.01, ink);
  }
  const range = s.model('range', 4.71, 0, -1.78, [0.68, 0.923, 0.67], -Q);
  const rangeCollider = s.nav.collisionBoxes.at(-1)!;
  const sink = s.model('kitchen-sink', 4.78, 0, -1.065, [0.75, 1.1, 0.69], -Q);
  const sinkCollider = s.nav.collisionBoxes.at(-1)!;
  for (const z of [-0.83, 0.11, 1.05]) {
    s.solid(4.96, 2.37, z, 0.43, 0.72, 0.931, '#b99770');
    s.box(4.731, 2.37, z, 0.036, 0.677, 0.894, f.walnut);
    s.box(4.705, 2.066, z, 0.018, 0.016, 0.22, f.brass);
  }
  s.box(4.84, 1.987, 0.11, 0.38, 0.045, 2.83, walnut);
  s.box(4.775, 1.96, 0.11, 0.04, 0.014, 2.74, f.glow);
  s.light(4.27, 1.69, 0.11, '#ffe5b5', 3.8, 3.65);
  s.solid(4.89, 1.81, -1.78, 0.53, 0.12, 0.76, '#a39d87');
  s.box(4.99, 2.43, -1.78, 0.26, 1.15, 0.35, '#a39d87');
  books(s, 4.8, 0.934, 1.33, 2, 0.95);
  s.pickup('pot', () => s.model('fern', 4.83, 0.935, 0.86, [0.24, 0.25, 0.22], 0.6, false));
  for (const z of [-2.75, -2.53, -2.31]) vase(s, 4.95, 0.935, z, 0.21, '#e1c69e');
  s.pickup('bowl', () => s.lathe(bowl, 4.7, 0.934, -0.15, 0.32, 0.11, 0.32, '#814e38'));
  for (const [dx, dz] of [
    [0, 0],
    [0.059, 0.035],
    [-0.059, 0.02],
  ])
    s.pickup('fruit', () => s.sphere(4.7 + dx, 1.036, -0.15 + dz, 0.092, 0.089, 0.09, '#dfa052'));
  // The little breakfast table sits at the window, under a two-height lantern cluster.
  s.model('table', 3.12, 0, 4.22, [1.37, 0.76, 1.37]);
  for (const [dx, dz, yaw] of [
    [0, -0.87, Math.PI],
    [0.85, 0.23, Q],
    [0, 0.9, 0],
  ]) {
    // Chairs face local +Z, so aim the seats inward.
    s.model('chair', 3.12 + dx, 0, 4.22 + dz, [0.46, 0.89, 0.47], yaw + Math.PI);
  }
  s.pickup('plate', () => s.model('plate', 3.1, 0.764, 3.83, [0.249, 0.021, 0.249], 0.2, false));
  s.pickup('plate', () => s.model('plate', 3.13, 0.764, 4.61, [0.249, 0.021, 0.249], -0.18, false));
  mug(s, 3.39, 0.766, 4.57, '#657f71');
  vase(s, 2.99, 0.766, 4.21, 0.274, '#ad674a', true);
  lantern(s, f, 3.08, 4.25, 2.12, 0.61, 0.39);
  lantern(s, f, 3.68, 4.48, 2.47, 0.36, 0.45);
  s.light(3.1, 1.91, 4.25, '#ffdbb1', 7.4, 5);
  // Two-tone oak shoe bench with slats, a catch-all and hooks by the front door.
  s.solid(2.71, 0.305, 6.48, 2.3, 0.045, 0.44, f.walnut);
  for (const dx of [-0.96, 0.96]) s.box(2.71 + dx, 0.15, 6.48, 0.063, 0.3, 0.34, walnut);
  for (let i = 0; i < 8; i++) s.box(1.79 + i * 0.26, 0.15, 6.48, 0.16, 0.035, 0.35, oak);
  s.box(2.62, 1.68, 6.665, 1.94, 0.105, 0.075, f.walnut);
  for (const xx of [1.87, 2.24, 2.62, 3.0, 3.37]) s.cyl(xx, 1.68, 6.591, 0.041, 0.14, 0.041, f.brass, Q);
  // The canvas tote and its loop handles are sewn in textiles.ts.
  s.pickup('bowl', () => s.lathe(bowl, 3.46, 0.33, 6.47, 0.25, 0.055, 0.25, '#c39367'));
  s.model('leafy-plant', 4.56, 0, 6.13, [0.73, 1.13, 0.72], 0.6);
  return { sink, sinkCollider, range, rangeCollider };
}

export function privateRooms(s: Studio, f: Finishes) {
  // Bedstead, linen, little pools of light, and an upholstered reading bench.
  s.surface(-3.08, 0.009, -4.64, 3.35, 3.64, '#b5a48c', 0, -Q);
  for (const xx of [-4.62, -4.56, -1.6, -1.54]) s.box(xx, 0.012, -4.64, 0.021, 0.006, 3.54, '#81735f');
  s.box(-3.13, 0.65, -6.63, 3.77, 1.3, 0.15, f.walnut);
  for (let i = 0; i < 38; i++) s.box(-4.9 + i * 0.093, 0.644, -6.542, 0.036, 1.13, 0.024, oak);
  s.model('bed', -3.13, 0, -5.37, [1.98, 0.85, 2.41]);
  framed(s, -3.13, 2.02, -6.68, 2.21, 1.12, f.ridgeline);
  for (const xx of [-4.61, -1.65]) {
    s.model('bedside', xx, 0, -6.16, [0.56, 0.48, 0.51]);
    s.cyl(xx, 0.502, -6.16, 0.21, 0.045, 0.21, '#6b4837');
    s.cyl(xx, 0.596, -6.16, 0.035, 0.17, 0.035, f.brass);
    s.lathe(shade, xx, 0.79, -6.16, 0.35, 0.32, 0.35, f.shade);
    s.light(xx, 0.91, -6.05, '#ffce9e', 2.2, 3.5);
  }
  s.model('leafy-plant', -4.55, 0, -2.8, [0.8, 1.19, 0.73], 2.2);
  s.solid(-3.9, 0.276, -0.24, 2.14, 0.54, 0.63, f.walnut);
  s.solid(-3.9, 0.58, -0.24, 2.16, 0.105, 0.64, '#a79167');
  s.box(-3.9, 0.68, -0.068, 2.16, 0.106, 0.24, '#a79167');
  books(s, -4.7, 0.635, -0.27, 2, 0.05);
  s.solid(-1.85, 1.26, -0.37, 1.35, 2.5, 0.76, f.walnut);
  s.box(-1.85, 1.26, -0.766, 0.018, 2.43, 0.007, walnut);
  for (const x of [-1.97, -1.73]) s.box(x, 1.1, -0.779, 0.019, 0.21, 0.025, f.brass);
  lantern(s, f, -3.1, -2.53, 2.59, 0.6, 0.46);
  s.light(-3.05, 2.34, -2.53, '#ffe5c7', 6.3, 5.2);
  // A little writing desk faces the partition. The work light and shelves
  // leave the centre of the shared room open all the way to the kitchen.
  s.solid(2.65, 0.775, -2.72, 2.14, 0.075, 0.64, f.walnut);
  for (const x of [1.71, 3.59]) for (const z of [-2.94, -2.48]) s.cyl(x, 0.37, z, 0.05, 0.75, 0.05, ink);
  s.model('chair', 2.66, 0, -1.89, [0.48, 0.93, 0.51], Math.PI);
  s.model('task-light', 3.34, 0.815, -2.82, [0.22, 0.49, 0.34], -0.68, false);
  books(s, 1.96, 0.815, -2.75, 3, 0.1);
  s.pickup('book', () => {
    s.box(2.58, 0.824, -2.65, 0.42, 0.016, 0.29, '#ded3b7', -0.09);
    s.box(2.6, 0.833, -2.65, 0.008, 0.005, 0.27, '#665744', -0.09);
  });
  s.pickup('pencil', () => s.box(2.92, 0.827, -2.59, 0.012, 0.012, 0.19, '#a5693b', 0.34));
  for (const y of [1.45, 2.05]) s.solid(2.68, y, -2.95, 2.2, 0.046, 0.3, f.walnut);
  const colors = [ink, clay, oak, '#c4b898', '#657f75', '#a79468'];
  for (let i = 0; i < 14; i++) {
    const h = 0.21 + 0.073 * Math.sin(i * 4.3);
    s.pickup('book', () => {
      s.box(1.75 + i * 0.056, 1.475 + h / 2, -2.925, 0.049, h, 0.18, colors[i % colors.length]);
      s.box(1.75 + i * 0.056, 1.52, -2.83, 0.025, 0.012, 0.008, cream);
    });
  }
  s.pickup('pot', () => s.model('fern', 3.23, 1.475, -2.91, [0.33, 0.28, 0.32], 1.3, false));
  vase(s, 1.93, 2.074, -2.96, 0.3, '#92715a');
  vase(s, 2.18, 2.074, -2.96, 0.19, cream);
  framed(s, 2.78, 2.28, -3.04, 0.48, 0.38, f.ridgeline);
  s.pickup('pot', () => s.model('cactus', 3.45, 2.075, -2.95, [0.12, 0.23, 0.12], 0, false));
  s.light(3.24, 1.32, -2.49, '#ffdfaf', 3.2, 3.4);
  // En suite wet room with small ceramic joints, a fluted glass bath screen
  // and a brass-framed mirror. The mat and bath towels use the same olive linen.
  s.surface(3.13, 0.013, -4.98, 4.04, 3.48, '#b9b3a2', 0, -Q);
  for (let x = 1.23; x < 5.21; x += 0.4) s.box(x, 0.017, -4.98, 0.011, 0.004, 3.48, '#a7a595');
  for (let z = -6.68; z < -3.18; z += 0.4) s.box(3.13, 0.017, z, 4.04, 0.004, 0.011, '#a7a595');
  s.surface(3.13, 1.35, -6.694, 4.03, 2.7, f.bathTile);
  s.surface(5.098, 1.35, -5.06, 3.37, 2.7, f.bathTile, -Q);
  s.model('basin', 2.02, 0, -6.39, [0.84, 0.91, 0.54]);
  s.cyl(2.02, 1.72, -6.635, 0.78, 0.062, 0.78, f.brass, Q);
  s.cyl(2.02, 1.72, -6.598, 0.731, 0.015, 0.731, f.mirror, Q);
  s.model('toilet', 3.22, 0, -6.23, [0.55, 0.88, 0.78]);
  s.model('tub', 4.57, 0, -5.5, [0.91, 0.66, 1.99]);
  s.model('washer', 4.62, 0, -3.72, [0.67, 0.86, 0.7], -Q);
  s.solid(4.78, 1.23, -6.6, 0.47, 0.028, 0.16, f.walnut);
  for (const [i, color] of ['#a98765', '#bd9972', '#6f796c'].entries()) {
    const xx = 4.63 + i * 0.14;
    s.pickup('bottle', () => {
      s.cyl(xx, 1.34, -6.57, 0.069, 0.19, 0.069, color);
      s.cyl(xx, 1.453, -6.57, 0.039, 0.052, 0.039, ink);
    });
  }
  s.model('towels', 3.86, 1.22, -6.6, [0.61, 0.37, 0.1], 0, false);
  s.box(2.3, 0.021, -5.48, 1.22, 0.013, 0.49, '#7b8b77');
  for (const xx of [1.84, 1.89, 2.72, 2.77]) s.box(xx, 0.031, -5.48, 0.017, 0.005, 0.49, '#d8cbb2');
  s.cyl(4.93, 1.56, -6.25, 0.025, 1.56, 0.025, f.brass);
  s.box(4.75, 2.34, -6.25, 0.37, 0.026, 0.026, f.brass);
  s.cyl(4.58, 2.29, -6.25, 0.19, 0.05, 0.19, f.brass);
  s.box(4.11, 0.035, -6.06, 0.03, 0.03, 0.81, f.brass);
  const glass = s.material(
    new THREE.MeshStandardMaterial({
      color: '#c4d6c9',
      transparent: true,
      opacity: 0.21,
      roughness: 0.27,
      metalness: 0.1,
      depthWrite: false,
    }),
  );
  // Floor-mounted screen: the lower edge meets its channel above the tile.
  s.solid(4.11, 1.04125, -6.06, 0.025, 1.9825, 0.81, glass);
  s.box(4.11, 2.045, -6.06, 0.03, 0.025, 0.82, f.brass);
  s.cyl(2.02, 2.4, -6.58, 0.16, 0.075, 0.16, f.glow, Q);
  s.light(2.15, 2.22, -5.96, '#ffe8c8', 5.6, 4.4);
  s.light(4.55, 2.63, -4.48, '#e9ead8', 3.2, 3.5);
}
