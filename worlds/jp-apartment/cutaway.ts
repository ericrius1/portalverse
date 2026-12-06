import * as THREE from 'three/webgpu';
import { seededRandom } from '@portalverse/core/rooms/kit';
import type { Finishes } from './finishes';
import { CEILING, GATE_Z, HALF_WIDTH } from './navigation';
import { Studio } from './studio';

const SLAB_BOTTOM = CEILING + 0.055 + 0.18;
const SLAB_THICKNESS = 0.24 + 6 * 0.0254;
const FLOOR = SLAB_BOTTOM + SLAB_THICKNESS + 0.06 + 0.025;
const HEIGHT = 2.84;
const EDGE = GATE_Z - 0.025;
const PIPE_EDGE = EDGE - 0.0254; // Recess the open ends by one inch on both sides.
const UPSTAIRS_LIGHT = 0.42;
const Q = Math.PI / 2;

/** An architectural section, not an accessible extra room. Geometry and models
 * share the apartment's resource owner; no extra downloads or collision floors. */
export function apartmentCutaway(s: Studio, f: Finishes) {
  const random = seededRandom(405);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#aaa79e'; c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 18000; i++) {
    const value = Math.floor(110 + random() * 90);
    c.fillStyle = `rgba(${value},${value},${value},${0.12 + random() * 0.35})`;
    c.beginPath(); c.ellipse(random() * 512, random() * 512, 0.4 + random() * 2.2, 0.4 + random() * 1.5, random() * 3, 0, Math.PI * 2); c.fill();
  }
  const map = s.texture(new THREE.CanvasTexture(canvas));
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(12, 0.35);
  const concrete = s.material(new THREE.MeshStandardMaterial({ map, bumpMap: map, bumpScale: 0.012, roughness: 1 }));
  const slabConcrete = s.material(concrete.clone()); slabConcrete.color.set('#a9adaf');
  const wallMap = s.texture(map.clone()); wallMap.repeat.set(0.3, 4.6);
  const wallCore = s.material(new THREE.MeshStandardMaterial({ map: wallMap, roughness: 1 }));
  const plaster = s.material(new THREE.MeshStandardMaterial({ color: '#e7ddc9', roughness: 0.94 }));
  const metal = s.material(new THREE.MeshStandardMaterial({ color: '#a6aaab', roughness: 0.48, metalness: 0.72, side: THREE.DoubleSide }));
  const copper = s.material(new THREE.MeshStandardMaterial({ color: '#ac7050', roughness: 0.48, metalness: 0.62, side: THREE.DoubleSide }));
  const timber = s.material(f.walnut.clone()); timber.color.set('#c3a684');
  const floor = s.material(f.floor.clone()); floor.color.set('#e2d3b4');
  const blue = '#506c78', darkBlue = '#344f5a', ochre = '#c19a57', cream = '#e5d9c2';

  // The real slab ends just inside each clipping plane, retaining its end face.
  const layer = (bottom: number, height: number, material: string | THREE.Material) =>
    s.box(0, bottom + height / 2, 0, HALF_WIDTH * 2 + 0.16, height, EDGE * 2, material);
  // The original ceiling already supplies the horizontal plaster skin. Only
  // cap its exposed ends; a second coplanar underside would shimmer indoors.
  for (const end of [-1, 1]) s.surface(0, CEILING + 0.0275, end * EDGE, HALF_WIDTH * 2 + 0.16, 0.055, plaster, end > 0 ? 0 : Math.PI);
  layer(SLAB_BOTTOM, SLAB_THICKNESS, slabConcrete);
  layer(SLAB_BOTTOM + SLAB_THICKNESS, 0.06, '#b6aa94');
  layer(FLOOR - 0.025, 0.025, timber);

  // Recessed darkness makes the service void read as space, with hollow copper
  // water pipes and galvanized conduits visibly sawn open at both cut faces.
  const pipeY = CEILING + 0.145;
  for (const end of [-1, 1]) {
    s.box(0, pipeY, end * (EDGE - 0.15), HALF_WIDTH * 2, 0.178, 0.016, '#42413b');
    for (const x of [-4.8, -2.1, 0, 2.1, 4.8]) {
      s.box(x, pipeY, end * (EDGE - 0.06), 0.025, 0.173, 0.15, metal);
      s.box(x, CEILING + 0.065, end * (EDGE - 0.06), 0.12, 0.018, 0.15, metal);
    }
  }
  for (const [x, radius, material] of [[-3.5, 0.048, copper], [-3.32, 0.036, copper], [-0.62, 0.055, copper], [-0.42, 0.03, metal], [0.5, 0.044, metal], [2.67, 0.044, metal], [2.83, 0.028, metal], [4.3, 0.03, metal]] as const) {
    const tube = new THREE.Mesh(s.geometry(new THREE.CylinderGeometry(radius, radius, PIPE_EDGE * 2, 20, 1, true)), material);
    tube.position.set(x, pipeY, 0); tube.rotation.x = Q; s.root.add(tube);
    const ringGeometry = s.geometry(new THREE.TorusGeometry(radius - 0.004, 0.006, 8, 24));
    for (const end of [-1, 1]) {
      const ring = new THREE.Mesh(ringGeometry, material);
      ring.position.set(x, pipeY, end * PIPE_EDGE); s.root.add(ring);
      s.cyl(x, pipeY, end * (PIPE_EDGE - 0.035), radius * 1.65, 0.009, radius * 1.65, '#242928', Q);
    }
  }
  for (const end of [-1, 1]) {
    // Gypsum skins and an aggregate core cap the hallway's clipped wall boxes.
    // The return is a few centimetres deep, so it reads from oblique views too.
    for (const x of end < 0 ? [-1.07, 1.08, -HALF_WIDTH, HALF_WIDTH] : [-HALF_WIDTH, HALF_WIDTH]) {
      const width = Math.abs(x) < 2 ? 0.18 : 0.22;
      s.box(x, CEILING / 2, end * (EDGE - 0.012), width, CEILING, 0.055, wallCore);
      // Seal right at the section plane so the old wall skins cannot protrude
      // a few millimetres in front of the new exposed core.
      s.surface(x, CEILING / 2, end * (GATE_Z - 0.002), width, CEILING, wallCore, end > 0 ? 0 : Math.PI);
      for (const sign of [-1, 1]) s.box(x + sign * (width / 2 + 0.01), CEILING / 2, end * (EDGE - 0.009), 0.02, CEILING, 0.061, plaster);
      s.box(x, 0.06, end * (EDGE + 0.006), width + 0.04, 0.12, 0.024, timber);
    }
    // The bathroom sliding leaf and its rail are also sliced by the rear portal.
    if (end < 0) {
      s.box(1.16, 1.14, -EDGE + 0.008, 0.058, 2.27, 0.035, '#a1825e');
      s.surface(1.16, 1.14, -GATE_Z + 0.0015, 0.058, 2.27, '#a1825e', Math.PI);
      s.box(1.16, 2.35, -EDGE + 0.008, 0.092, 0.035, 0.035, '#494b45');
    }
    // Keep the concrete floor return strictly below the oak floor (y = 0) so its
    // horizontal top face never z-fights indoors, and cap the outward cut face.
    s.box(0, -0.096, end * (EDGE - 0.012), HALF_WIDTH * 2, 0.168, 0.055, concrete);
    s.surface(0, -0.0915, end * (GATE_Z - 0.002), HALF_WIDTH * 2, 0.179, concrete, end > 0 ? 0 : Math.PI);
  }

  // Finish the cut faces before batching the upstairs scene. Its lights are off;
  // clone its materials below to keep the occupied flat and exposed slab unchanged.
  s.flush();
  const upperStart = s.root.children.length;
  const unlitShade = s.material(new THREE.MeshStandardMaterial({ color: '#c6bdab', map: f.shade.map, roughness: 0.9 }));
  s.surface(0, FLOOR + 0.001, 0, HALF_WIDTH * 2, EDGE * 2, floor, 0, -Q);

  // Upstairs has the same proportions and window rhythm, in ink blue and ochre.
  // Both ends stay open as a cutaway; real side walls and a roof enclose its depth.
  for (const side of [-1, 1]) {
    const x = side * HALF_WIDTH;
    s.box(x, FLOOR + 0.36, 0, 0.2, 0.72, EDGE * 2, plaster);
    s.box(x, FLOOR + HEIGHT - 0.17, 0, 0.2, 0.34, EDGE * 2, plaster);
    s.box(x - side * 0.06, FLOOR + 0.74, 0, 0.29, 0.06, EDGE * 2, timber);
    s.box(x - side * 0.07, FLOOR + 0.06, 0, 0.07, 0.12, EDGE * 2, timber);
    for (const z of [-EDGE + 0.1, -3.85, -1.85, 0.15, 2.15, 4.15, EDGE - 0.1]) {
      s.box(x, FLOOR + HEIGHT / 2, z, 0.21, HEIGHT, 0.14, '#404d4e');
    }
    s.box(x, FLOOR + 2.18, 0, 0.09, 0.045, EDGE * 2, '#404d4e');
  }
  s.box(0, FLOOR + HEIGHT + 0.055, 0, HALF_WIDTH * 2 + 0.2, 0.11, EDGE * 2, plaster);
  // A bedroom wall, with an open central passage and a library on the other side.
  s.box(-3.08, FLOOR + HEIGHT / 2, 0.1, 4.24, HEIGHT, 0.2, blue);
  s.box(-1.03, FLOOR + HEIGHT / 2, -1.35, 0.2, HEIGHT, 2.9, plaster);
  s.box(3.16, FLOOR + HEIGHT / 2, -1.3, 4.08, HEIGHT, 0.2, plaster);
  for (const z of [0.21, -0.01]) s.box(-3.08, FLOOR + 0.065, z, 4.24, 0.13, 0.04, timber);
  s.box(3.16, FLOOR + 0.06, -1.18, 4.08, 0.12, 0.04, timber);

  s.variant('upper-sofa', 'sofa', { DarkRed: darkBlue, Red: blue });
  s.variant('upper-chair', 'armchair', { Couch_BeigeDark: '#a88243', Couch_Beige: ochre, DarkRed: '#a88243', Red: ochre });
  s.variant('upper-bed', 'bed', { DarkRed: '#a37f47', Red: '#c1a16a' });
  s.surface(-3.0, FLOOR + 0.012, 3.1, 3.65, 3.8, '#b3b5a5', 0, -Q);
  for (const x of [-4.7, -4.6, -1.4, -1.3]) s.box(x, FLOOR + 0.017, 3.1, 0.035, 0.006, 3.65, darkBlue);
  s.model('upper-sofa', -2.25, FLOOR, 4.25, [2.45, 0.91, 0.94], Q, false);
  s.model('upper-chair', 0.25, FLOOR, 4.8, [0.88, 0.79, 0.89], -2.3, false);
  s.contact(-2.25, 4.25, 1.6, 3.1, FLOOR + 0.025);
  s.contact(0.25, 4.8, 1.05, 1.05, FLOOR + 0.025);
  s.cyl(-2.8, FLOOR + 0.4, 3.25, 1.05, 0.075, 1.05, timber);
  for (const [x, z] of [[-3.13, 3], [-2.47, 3], [-2.8, 3.62]]) s.cyl(x, FLOOR + 0.19, z, 0.05, 0.38, 0.05, '#6d5139');
  s.box(-2.9, FLOOR + 0.46, 3.25, 0.35, 0.04, 0.26, ochre, 0.13);
  s.model('monstera', -4.62, FLOOR, 1.16, [0.76, 1.05, 0.76], 0.3, false);
  // Low record cabinet and a new geometric print, kept deliberately sparse.
  s.box(-3.12, FLOOR + 0.39, 0.58, 2.56, 0.58, 0.64, timber);
  for (const x of [-3.94, -3.12, -2.3]) s.box(x, FLOOR + 0.39, 0.912, 0.8, 0.49, 0.025, '#b7a083');
  const artCanvas = document.createElement('canvas'); artCanvas.width = 384; artCanvas.height = 512;
  const a = artCanvas.getContext('2d')!;
  a.fillStyle = '#ede3cd'; a.fillRect(0, 0, 384, 512);
  a.fillStyle = '#bc9252'; a.beginPath(); a.arc(128, 165, 80, 0, Math.PI * 2); a.fill();
  a.fillStyle = '#465f6b'; a.fillRect(176, 160, 133, 279);
  for (let i = 0; i < 10; i++) { a.strokeStyle = '#e4d5b7'; a.lineWidth = 3; a.beginPath(); a.arc(196, 330, 32 + i * 13, Math.PI, Math.PI * 2); a.stroke(); }
  const artMap = s.texture(new THREE.CanvasTexture(artCanvas)); artMap.colorSpace = THREE.SRGBColorSpace;
  const art = s.material(new THREE.MeshStandardMaterial({ map: artMap, roughness: 0.9 }));
  s.box(-3.12, FLOOR + 1.85, 0.231, 1.25, 1.69, 0.06, timber);
  s.surface(-3.12, FLOOR + 1.85, 0.265, 1.18, 1.62, art);

  // A small fitted kitchen and breakfast table share the sunny side.
  for (let i = 0; i < 4; i++) {
    const z = 0.1 + i * 0.77;
    s.box(4.78, FLOOR + 0.44, z, 0.72, 0.86, 0.75, darkBlue);
    s.box(4.405, FLOOR + 0.47, z, 0.035, 0.72, 0.71, blue);
    s.box(4.38, FLOOR + 0.74, z, 0.03, 0.022, 0.24, f.brass);
    s.box(4.75, FLOOR + 0.91, z, 0.82, 0.07, 0.77, cream);
  }
  s.model('kitchen-sink', 4.78, FLOOR, 3.2, [0.74, 1.08, 0.69], -Q, false);
  s.model('fridge', 4.72, FLOOR, -0.83, [0.7, 1.89, 0.72], -Q, false);
  for (const y of [1.5, 2.1]) s.box(4.91, FLOOR + y, 1.06, 0.42, 0.05, 2.85, timber);
  for (const z of [0.28, 0.47, 1.9]) s.cyl(4.85, FLOOR + 1.63, z, 0.13, 0.2, 0.13, ochre);
  s.model('table', 2.58, FLOOR, 4.38, [1.19, 0.76, 1.19], 0, false);
  s.model('chair', 2.58, FLOOR, 3.57, [0.45, 0.89, 0.47], 0, false);
  s.model('chair', 3.38, FLOOR, 4.46, [0.45, 0.89, 0.47], -Q, false);
  s.model('fern', 2.58, FLOOR + 0.77, 4.38, [0.3, 0.33, 0.3], 0, false);

  // The rear cutaway opens across a bedroom and a modest writing studio.
  s.surface(-3.09, FLOOR + 0.012, -4.15, 3.5, 3.1, '#c9b68f', 0, -Q);
  s.model('upper-bed', -2.25, FLOOR, -4.6, [1.98, 0.86, 2.35], Math.PI, false);
  s.contact(-2.25, -4.6, 2.5, 2.9, FLOOR + 0.025);
  s.box(-2.25, FLOOR + 0.66, -3.33, 2.72, 1.3, 0.13, timber);
  for (const x of [-3.63, -0.87]) {
    s.model('bedside', x, FLOOR, -3.56, [0.5, 0.47, 0.47], Math.PI, false);
    s.cyl(x, FLOOR + 0.63, -3.56, 0.09, 0.31, 0.09, f.brass);
    s.sphere(x, FLOOR + 0.89, -3.56, 0.34, 0.33, 0.34, unlitShade);
  }
  s.box(3.13, FLOOR + 0.78, -2.0, 2.66, 0.075, 0.78, timber);
  for (const x of [1.98, 4.28]) for (const z of [-2.3, -1.7]) s.box(x, FLOOR + 0.38, z, 0.06, 0.76, 0.06, '#68503d');
  s.model('chair', 3.1, FLOOR, -2.85, [0.46, 0.9, 0.48], 0, false);
  s.model('task-light', 4.07, FLOOR + 0.82, -1.99, [0.24, 0.49, 0.34], 2.4, false);
  s.box(2.81, FLOOR + 0.825, -2.0, 0.43, 0.02, 0.31, cream, -0.13);
  for (const y of [1.37, 2.02]) s.box(3.16, FLOOR + y, -1.44, 2.8, 0.05, 0.28, timber);
  for (let i = 0; i < 18; i++) s.box(2.0 + i * 0.057, FLOOR + 1.53, -1.46, 0.045, 0.26 + random() * 0.06, 0.17, [blue, ochre, cream, '#725b4b'][i % 4]);
  s.model('leafy-plant', 4.57, FLOOR, -4.65, [0.8, 1.17, 0.75], 0.4, false);
  const print = s.material(f.ridgeline.clone()); print.color.set('#b4c6c4');
  s.box(3.1, FLOOR + 2.35, -1.425, 1.21, 0.68, 0.05, timber);
  s.surface(3.1, FLOOR + 2.35, -1.455, 1.14, 0.61, print, Math.PI);

  for (const [x, z] of [[-2.8, 3.1], [2.58, 4.38], [-3.1, -4], [3.1, -3.4]]) {
    s.cyl(x, FLOOR + 2.6, z, 0.012, 0.49, 0.012, '#51483d');
    s.sphere(x, FLOOR + 2.22, z, 0.56, 0.38, 0.56, unlitShade);
  }
  s.flush();
  const dimmed = new Map<THREE.MeshStandardMaterial, THREE.MeshStandardMaterial>();
  for (const mesh of s.root.children.slice(upperStart)) {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.MeshStandardMaterial) || mesh.material.transparent) continue;
    const source = mesh.material;
    let material = dimmed.get(source);
    if (!material) {
      material = s.material(source.clone());
      material.color.multiplyScalar(UPSTAIRS_LIGHT);
      material.emissive.set(0);
      material.envMapIntensity *= UPSTAIRS_LIGHT;
      dimmed.set(source, material);
    }
    mesh.material = material;
  }
}
