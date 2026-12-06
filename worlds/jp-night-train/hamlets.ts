import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, interleavedGradientNoise, normalWorld, positionWorld, screenCoordinate, uniform, uv, varying } from 'three/tsl';
import { trainShader } from './shaderCompat';
import type { TrainControlsState } from './controls';
import { GROUND_Y } from './layout';
import { cottagePaint } from './cottagePaint';
import type { NodeCall } from './shaders';

const RANGE = 300;
const MIN_SPACING = 100;
const MAX_HOUSES = 9;
const CELL_RADIUS = 1 + Math.ceil(RANGE / MIN_SPACING);
// Each cell can contain a cluster on both banks of the railway.
const CAPACITY = (CELL_RADIUS * 2 + 1) * 2 * MAX_HOUSES;

interface Cottage {
  station: number;
  lateral: number;
  angle: number;
  width: number;
  height: number;
  depth: number;
  floors: number;
  seed: number;
}

function hamletRandom(cell: number, side: number) {
  let state = Math.imul(cell + 1337, 0x85ebca6b) ^ Math.imul(side, 0xc2b2ae35);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Track stations are in metres. Streaming the next cell preserves every house in overlapping cells. */
export function hamletHouses(centerCell: number, settings: Readonly<TrainControlsState>): Cottage[] {
  const houses: Cottage[] = [];
  for (let cell = centerCell - CELL_RADIUS; cell <= centerCell + CELL_RADIUS; cell++) {
    for (const side of [-1, 1]) {
      const random = hamletRandom(cell, side);
      const station = (cell + .16 + .68 * random()) * settings.hamletSpacing;
      const band = random() > .52 ? .62 : 0;
      const spread = settings.hamletDistanceMax - settings.hamletDistanceMin;
      const clusterDepth = band + .14 * random();
      const count = settings.hamletSizeMin + Math.floor(random() * (1 + settings.hamletSizeMax - settings.hamletSizeMin));
      for (let i = 0; i < count; i++) {
        // Two staggered rows leave gardens between buildings even at maximum density.
        const row = i % 2;
        const along = (i - (count - 1) / 2) * 10 + random() * 1.8;
        const across = clusterDepth + row * .16 + random() * .08;
        const floors = random() < .42 ? 2 : 1;
        const angle = THREE.MathUtils.lerp(settings.hamletAngleMin, settings.hamletAngleMax, random());
        houses.push({
          station: station + along,
          lateral: side * (settings.hamletDistanceMin + spread * across),
          angle: -side * Math.PI / 2 + angle * Math.PI / 180,
          width: 6.8 + random() * 2.7, depth: 4.8 + random() * 1.5,
          height: floors === 2 ? 5.8 + random() * .8 : 3 + random() * .6,
          floors, seed: random(),
        });
      }
    }
  }
  return houses;
}

const roofShapes = ['gable', 'hip', 'saltbox'] as const;

function cottageShell(roof: typeof roofShapes[number]) {
  const positions: number[] = [], coords: number[] = [], surfaces: number[] = [], indices: number[] = [];
  type Point = [number, number, number];
  function face(kind: number, ...corners: Point[]) {
    const base = positions.length / 3;
    for (const [x, y, z] of corners) {
      // The long rear slope of a saltbox meets a lower back wall.
      const drop = roof === 'saltbox' && z <= -.5 && y > 0 ? .20 : 0;
      positions.push(x, y - drop, z);
      surfaces.push(kind);
    }
    if (corners.length === 4) {
      coords.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    } else {
      coords.push(0, 0, 1, 0, .5, 1);
      indices.push(base, base + 1, base + 2);
    }
  }
  function walls(x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, chimney = false) {
    face(chimney ? 4 : 0, [x0,bottom,z1], [x1,bottom,z1], [x1,top,z1], [x0,top,z1]);
    face(chimney ? 4 : 0, [x1,bottom,z0], [x0,bottom,z0], [x0,top,z0], [x1,top,z0]);
    face(chimney ? 4 : 1, [x1,bottom,z1], [x1,bottom,z0], [x1,top,z0], [x1,top,z1]);
    face(chimney ? 4 : 1, [x0,bottom,z0], [x0,bottom,z1], [x0,top,z1], [x0,top,z0]);
  }
  walls(-.5, .5, -.5, .5, 0, 1);
  const hipped = roof === 'hip';
  const ridgeEnd = hipped ? .27 : .54;
  const ridgeZ = roof === 'saltbox' ? .20 : 0;
  const peak = roof === 'saltbox' ? 1.52 : 1.43;
  const end = hipped ? .54 : .5;
  const eave = hipped ? .97 : 1;
  face(hipped ? 3 : 2, [end,eave,end], [end,eave,-end], [hipped ? ridgeEnd : end,peak,ridgeZ]);
  face(hipped ? 3 : 2, [-end,eave,-end], [-end,eave,end], [hipped ? -ridgeEnd : -end,peak,ridgeZ]);
  face(3, [-.54,.97,.54], [.54,.97,.54], [ridgeEnd,peak,ridgeZ], [-ridgeEnd,peak,ridgeZ]);
  face(3, [.54,.97,-.54], [-.54,.97,-.54], [-ridgeEnd,peak,ridgeZ], [ridgeEnd,peak,ridgeZ]);
  walls(.23, .32, -.16, -.04, 1.0, 1.64, true);
  face(4, [.23,1.64,-.04], [.32,1.64,-.04], [.32,1.64,-.16], [.23,1.64,-.16]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  geo.setAttribute('houseSurface', new THREE.Float32BufferAttribute(surfaces, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

// Each window is a flat patch on the opaque facade. Intersect the sightline with a
// recessed box; its back wall, floor, ceiling and side walls shift behind fixed muntins.
export const COTTAGE_COLOR = /* wgsl */ `
fn nt_cottage(st: vec2f, normal: vec3f, toEye: vec3f, kind: f32, data: vec2f, windowsAndDepth: vec4f, windowBrightness: vec2f, style: f32, mist: f32, finishes: vec4f) -> vec3f {
  let seed = data.x;
  let columns = windowsAndDepth.x + floor(fract(seed * 47.91) * (windowsAndDepth.y - windowsAndDepth.x + 1.));
  let depth = mix(windowsAndDepth.z, windowsAndDepth.w, fract(seed * 63.17));
  let bays = select(columns, max(1., round(columns * .55)), kind > .5);
  let groundFloor = st.y * data.y < 1.;
  let doorBay = kind < .5 && groundFloor;
  // Reserve the center of each long ground-floor wall for an entrance.
  let divisions = select(bays, bays + 1., doorBay);
  let grid = vec2f(st.x * divisions, st.y * data.y);
  let entrance = doorBay && floor(grid.x) == floor(bays * .5);
  let pane = (fract(grid) - vec2f(.5, .54)) / vec2f(.54, .53) + .5;
  let wallFootprint = fwidth(st.y);
  let aa = clamp(fwidth(pane), vec2f(.012), vec2f(.20));
  let ink = vec3f(.0034,.0044,.0068);
  let light = .68 + .32 * dot(normal, normalize(vec3f(-.6,.7,.38)));
  var col = light * nt_finish(seed, finishes.xy, false);
  if (kind < 1.5) {
    let siding = cos(st.y * data.y * 105.) * (1. - smoothstep(.003, .015, wallFootprint));
    col *= 1. + .08 * siding;
  }
  if (kind > 2.5) {
    let slate = select(nt_finish(seed, finishes.zw, true), vec3f(.024,.017,.014), kind > 3.5);
    col = slate * (.64 + .48 * max(0., dot(normal, normalize(vec3f(-.45,.8,.27)))));
    if (kind < 3.5) {
      let eave = 1. - smoothstep(0., .045, st.y);
      col += vec3f(.014,.015,.019) * eave;
    }
  } else if (kind < 1.5 && columns > .5 && !entrance) {
    let reveal = min(pane, 1. - pane);
    let coverage = smoothstep(-aa, aa, reveal);
    let mask = coverage.x * coverage.y;
    if (mask > .001) {
      let eye = normalize(toEye);
      let tangent = vec3f(normal.z, 0., -normal.x);
      let ray = vec3f(-dot(eye, tangent), -eye.y, max(.001, dot(eye, normal)));
      // Box extends half a pane beyond the aperture to leave a visible sill/reveal.
      let edge = select(vec2f(-.32,-.26), vec2f(1.32,1.26), ray.xy >= vec2f(0.));
      let wallTime = abs(edge - pane) / max(vec2f(.00001), abs(ray.xy));
      let travel = min(min(wallTime.x, wallTime.y), depth / ray.z);
      let hit = vec3f(pane, 0.) + ray * travel;
      let id = fract(sin(dot(floor(grid),vec2f(23.32,78.23)) + seed * 91.1) * 4197.);
      let lamp = mix(vec3f(.39,.18,.062), vec3f(.53,.34,.17), fract(id * 13.7));
      let back = hit.z >= depth - .0001;
      let side = abs(hit.x - edge.x) < .001;
      // A slightly darker picture frame and wainscot on the far wall give the eye a depth cue.
      let picture = max(abs(hit.x - (.48 + .3 * id)) * 3.9, abs(hit.y - .69) * 6.);
      let panel = select(1., .56, picture < 1. || hit.y < .28);
      let illumination = .64 + .54 * exp(-2.4 * distance(hit.xy, vec2f(.4 + .25 * id,.89)));
      var room = select(select(.26, .53, side), panel, back) * lamp * (.64 + .36 * id) * illumination;
      // A table and shaded lamp sit halfway to the back wall, sliding across it as the train passes.
      let furnitureTime = .52 * depth / ray.z;
      let furniture = pane + ray.xy * furnitureTime;
      let dx = abs(furniture.x - (.25 + .44 * id));
      let table = dx < .24 && furniture.y < .24 && furniture.y > .17;
      let lampStem = dx < .016 && furniture.y > .22 && furniture.y < .45;
      let lampShade = dx < (.59 - furniture.y) * .47 && furniture.y > .40 && furniture.y < .54;
      if (furnitureTime < travel && id > .25) {
        room = select(room, lamp * .18, table || lampStem);
        room = select(room, lamp * 1.32, lampShade);
      }
      let selection = select(style, 1. + floor(fract(seed * 17.) * 3.), style < .5);
      let sash = 1. - smoothstep(.027 - aa.y*.4, .027 + aa.y*.4, abs(pane.y-.56));
      let upright = 1. - smoothstep(.027 - aa.x*.4, .027 + aa.x*.4, abs(pane.x-.5));
      let bars = select(select(0., sash, selection > 1.5), max(sash, upright), selection > 2.5);
      let brightness = mix(windowBrightness.x, windowBrightness.y, fract(id * 53.27 + seed * 23.61));
      let glass = mix(ink, room, select(0., brightness * (1. - .83 * bars), id >= .18));
      col = mix(col, glass, mask);
    }
  }
  if (entrance) {
    let dx = abs(fract(grid.x) - .5) / divisions;
    let y = grid.y;
    if (dx < .078 && y < .83) { col *= 1.45; }
    if (dx < .066 && y < .78) {
      col = ink;
      if (y > .58 && y < .73 && dx < .052) { col = vec3f(.12,.075,.038); }
    }
  }
  return mix(col, vec3f(.0035,.006,.0135), smoothstep(48., 285., length(toEye)) * (.30 + .50 * mist));
}`;
const cottageColor = trainShader(COTTAGE_COLOR, [cottagePaint]) as unknown as NodeCall;

export function createHamlets() {
  const material = new THREE.MeshBasicNodeMaterial();
  const windowsAndDepth = uniform(new THREE.Vector4());
  const windowBrightness = uniform(new THREE.Vector2());
  const style = uniform(0), mist = uniform(0);
  const finishes = uniform(new THREE.Vector4());
  const houseData = varying(attribute('cottageData', 'vec3'));
  material.colorNode = cottageColor({
    st: uv(), normal: normalWorld, toEye: cameraPosition.sub(positionWorld), kind: attribute('houseSurface', 'float'),
    data: houseData.xy, windowsAndDepth, windowBrightness, style, mist, finishes,
  });
  material.opacityNode = houseData.z;
  material.alphaTestNode = interleavedGradientNoise(screenCoordinate.xy);

  const group = new THREE.Group();
  group.name = 'Trackside hamlets';
  const batches = roofShapes.map(roof => {
    const geometry = cottageShell(roof);
    const styles = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 3), 3);
    styles.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('cottageData', styles);
    const mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    mesh.name = roof;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return { mesh, styles };
  });
  const pose = new THREE.Object3D();
  let lastCell = NaN, settings: Readonly<TrainControlsState> | undefined;
  let cottages: Cottage[] = [];
  return {
    group,
    update(travel: number, curvature: number, anchorZ: number, next: Readonly<TrainControlsState>) {
      group.visible = next.hamletEnabled;
      if (!group.visible) return;
      const cell = Math.floor((anchorZ - travel) / next.hamletSpacing);
      if (cell !== lastCell || !settings || next.hamletSpacing !== settings.hamletSpacing
        || next.hamletSizeMin !== settings.hamletSizeMin || next.hamletSizeMax !== settings.hamletSizeMax
        || next.hamletDistanceMin !== settings.hamletDistanceMin || next.hamletDistanceMax !== settings.hamletDistanceMax
        || next.hamletAngleMin !== settings.hamletAngleMin || next.hamletAngleMax !== settings.hamletAngleMax) {
        cottages = hamletHouses(cell, next);
        lastCell = cell;
      }
      if (next !== settings) {
        settings = next;
        windowsAndDepth.value.set(next.hamletWindowsMin, next.hamletWindowsMax, next.hamletDepthMin, next.hamletDepthMax);
        windowBrightness.value.set(next.hamletWindowBrightnessMin / 100, next.hamletWindowBrightnessMax / 100);
        style.value = next.hamletWindowStyle;
        mist.value = next.terrainMist;
        finishes.value.set(next.hamletPaintMin, next.hamletPaintMax, next.hamletRoofMin, next.hamletRoofMax).multiplyScalar(.01);
      }
      for (const { mesh } of batches) mesh.count = 0;
      for (const house of cottages) {
        const s = house.station + travel - anchorZ;
        if (Math.abs(s) > RANGE + 24) continue;
        const theta = -curvature * s;
        const sin = Math.sin(theta), cos = Math.cos(theta);
        const curved = Math.abs(curvature) > .0001;
        const x = curved ? -2 * Math.sin(theta * .5) ** 2 / curvature : -.5 * curvature * s * s;
        const z = curved ? -sin / curvature : s;
        pose.position.set(x + cos * house.lateral, GROUND_Y, anchorZ + z - sin * house.lateral);
        pose.rotation.y = theta + house.angle;
        pose.scale.set(house.width, house.height, house.depth);
        pose.updateMatrix();
        const roof = next.hamletRoofStyle || 1 + Math.floor(((house.seed * 37.73) % 1) * roofShapes.length);
        const { mesh, styles } = batches[roof - 1];
        const count = mesh.count++;
        mesh.setMatrixAt(count, pose.matrix);
        styles.setXYZ(count, house.seed, house.floors, 1 - THREE.MathUtils.smoothstep(Math.abs(s), RANGE - 45, RANGE));
      }
      for (const { mesh, styles } of batches) {
        if (mesh.count === 0) continue;
        mesh.instanceMatrix.needsUpdate = true;
        styles.needsUpdate = true;
      }
    },
    dispose() {
      group.removeFromParent();
      for (const { mesh } of batches) {
        mesh.dispose();
        mesh.geometry.dispose();
      }
      material.dispose();
    },
  };
}
