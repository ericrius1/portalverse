import * as THREE from 'three/webgpu';
import { portalShapeCatalog } from './portalShapeVariants';
import type { PortalShapeField } from './portalShapeVariants/types';
import type { SpiralSettings } from './portalShapeVariants/spiral/settings';
import type { PortalExperimentSettings } from './portalShapeVariants/experimentSettings';

/** Half-width of the square field grid, in local portal units: no shape reaches past its corners. */
export const PORTAL_SHAPE_EXTENT = 4.8;
const CELLS = 112, SIDE = CELLS + 1, EXTENT = PORTAL_SHAPE_EXTENT, STEP = EXTENT * 2 / CELLS;
const CAPACITY = 8192;
type Capsule = { ax: number; ay: number; bx: number; by: number; radius: number; minX?: number; maxX?: number; minY?: number; maxY?: number };
export const smoothPortalUnion = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * .25;
};
const inside = (point: THREE.Vector2, polygon: THREE.Vector2[]) => {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) && point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
};

/** Smooth-union contours, triangulated once per animation pose. No overlapping
 * portal faces or interior rims: all islands use one destination-window material. */
export class PortalMetaballs {
  readonly geometry = new THREE.BufferGeometry();
  readonly rimGeometry = new THREE.BufferGeometry();
  readonly contours: THREE.Vector2[][] = [];
  private readonly values = new Float32Array(SIDE * SIDE);
  private readonly angles = new Float32Array(SIDE * SIDE);
  private readonly distances = new Float32Array(SIDE * SIDE);
  private readonly radii = new Float32Array(513);
  private readonly positions = new Float32Array(CAPACITY * 3);
  private readonly uv = new Float32Array(CAPACITY * 2);
  private readonly indices = new Uint16Array(CAPACITY * 6);
  private readonly rimPositions = new Float32Array(CAPACITY * 6);
  private readonly rimIndices = new Uint16Array(CAPACITY * 6);
  private capsules: Capsule[] = [];
  private blend = .25;
  private variantId = '';
  private variantField?: PortalShapeField;
  private refineContours = false;

  constructor() {
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(new THREE.BufferAttribute(this.indices, 1).setUsage(THREE.DynamicDrawUsage));
    this.rimGeometry.setAttribute('position', new THREE.BufferAttribute(this.rimPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.rimGeometry.setIndex(new THREE.BufferAttribute(this.rimIndices, 1).setUsage(THREE.DynamicDrawUsage));
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const px = x * STEP - EXTENT, py = y * STEP - EXTENT, i = y * SIDE + x;
      this.angles[i] = (Math.atan2(py, px) / (Math.PI * 2) + 1) % 1 * 512;
      this.distances[i] = Math.hypot(px, py);
    }
  }
  private field(x: number, y: number, angle: number, distance: number): number {
    const i = Math.floor(angle), f = angle - i;
    let d = distance - (this.radii[i] * (1 - f) + this.radii[i + 1] * f);
    if (this.variantField) return this.variantField.sample(x, y, d);
    if (d < -this.blend) return d;
    for (const c of this.capsules) {
      // Only zero-crossings matter for the contour. Beyond this expanded box a
      // capsule cannot change one, so avoid nearly all off-shape square roots.
      if (x < c.minX! || x > c.maxX! || y < c.minY! || y > c.maxY!) continue;
      const dx = c.bx - c.ax, dy = c.by - c.ay;
      const h = THREE.MathUtils.clamp(((x - c.ax) * dx + (y - c.ay) * dy) / Math.max(dx * dx + dy * dy, 1e-9), 0, 1);
      const qx = x - c.ax - h * dx, qy = y - c.ay - h * dy;
      d = smoothPortalUnion(d, Math.sqrt(qx * qx + qy * qy) - c.radius, this.blend);
    }
    return d;
  }
  sample(x: number, y: number): number {
    return this.field(x, y, (Math.atan2(y, x) / (Math.PI * 2) + 1) % 1 * 512, Math.hypot(x, y));
  }
  update(seconds: number, phase: number, wobble: number, variation: string, radiusAt: (angle: number) => number, spiral?: SpiralSettings & Partial<PortalExperimentSettings>): void {
    for (let i = 0; i <= 512; i++) this.radii[i] = radiusAt(i / 512 * Math.PI * 2);
    if (this.variantId !== variation) {
      this.variantField?.dispose?.();
      this.variantId = variation;
      this.variantField = portalShapeCatalog.get(variation)?.create();
      this.refineContours = portalShapeCatalog.get(variation)?.refineContours === true;
    }
    this.variantField?.update({ seconds, phase, wobble, radiusAt, spiral, controls: spiral });
    const lava = variation.startsWith('lava-');
    this.blend = lava ? .38 : .20;
    this.capsules = [];
    const blobs = variation === 'blobs' || variation === 'both' || variation === 'lava-blobs' || variation === 'lava-mixed';
    const strips = variation === 'strips' || variation === 'both' || variation === 'lava-ribbons' || variation === 'lava-mixed';
    if (blobs) for (let i = 0; i < (lava ? 5 : 4); i++) {
      const orbit = phase + i * 1.31 - seconds * (.085 + i * .014);
      const pulse = Math.sin(seconds * .30 + i * 1.7);
      const distance = radiusAt(orbit) + (lava ? .36 + .63 * pulse : .65 + .12 * pulse);
      const cx = Math.cos(orbit) * distance, cy = Math.sin(orbit) * distance;
      const r = lava ? .30 + .12 * Math.sin(seconds * .23 + i * 2) : .16 + .025 * (i % 3);
      if (r < .01) continue;
      const stretch = (lava ? .12 : .025) * wobble * Math.sin(seconds * .31 + i);
      this.capsules.push({ ax: cx - Math.cos(orbit + 1) * stretch, ay: cy - Math.sin(orbit + 1) * stretch,
        bx: cx + Math.cos(orbit + 1) * stretch, by: cy + Math.sin(orbit + 1) * stretch, radius: r });
    }
    if (strips) for (let i = 0; i < 3; i++) {
      const orbit = phase + i * 2.09 + seconds * (.12 + i * .018);
      const sweep = (lava ? 1.05 : .62) + i * .13;
      const offset = lava ? .33 + .55 * Math.sin(seconds * .24 + i * 2) : .40 + i * .11;
      const segments = 5;
      const point = (u: number) => {
        const angle = orbit + (u - .5) * sweep;
        const distance = radiusAt(angle) + offset + (lava ? .14 * wobble * Math.sin(u * 5 + seconds * .4 + i) : 0);
        return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance };
      };
      for (let j = 0; j < segments; j++) {
        const a = point(j / segments), b = point((j + 1) / segments);
        const taper = Math.sin(Math.PI * (j + .5) / segments);
        const r = (lava ? .16 : .07) * taper;
        if (r > .025) this.capsules.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y, radius: r });
      }
    }
    for (const c of this.capsules) {
      const margin = c.radius + this.blend;
      c.minX = Math.min(c.ax, c.bx) - margin; c.maxX = Math.max(c.ax, c.bx) + margin;
      c.minY = Math.min(c.ay, c.by) - margin; c.maxY = Math.max(c.ay, c.by) + margin;
    }
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) {
      const i = y * SIDE + x;
      const value = this.field(x * STEP - EXTENT, y * STEP - EXTENT, this.angles[i], this.distances[i]);
      this.values[i] = Math.abs(value) < 1e-7 ? 1e-7 : value;
    }
    this.triangulate();
  }
  private triangulate(): void {
    const points: THREE.Vector2[] = [], links: number[][] = [], edges = new Map<number, number>();
    const edge = (a: number, b: number) => {
      const key = Math.min(a, b) * this.values.length + Math.max(a, b);
      const cached = edges.get(key); if (cached !== undefined) return cached;
      let t = this.values[a] / (this.values[a] - this.values[b]);
      const ax = a % SIDE, ay = Math.floor(a / SIDE), bx = b % SIDE, by = Math.floor(b / SIDE);
      if (this.refineContours) {
        let lo = 0, hi = 1, va = this.values[a], vb = this.values[b];
        // Two bounded secant steps reduce linear-grid interpolation wobble at
        // tight turns. The bracket stays on the original topological grid edge.
        for (let j = 0; j < 2; j++) {
          const value = this.sample((ax + (bx - ax) * t) * STEP - EXTENT, (ay + (by - ay) * t) * STEP - EXTENT);
          if (Math.abs(value) < 1e-6) break;
          if ((value < 0) === (va < 0)) { lo = t; va = value; } else { hi = t; vb = value; }
          t = lo + (hi - lo) * va / (va - vb);
        }
      }
      const index = points.length;
      points.push(new THREE.Vector2((ax + (bx - ax) * t) * STEP - EXTENT, (ay + (by - ay) * t) * STEP - EXTENT));
      links.push([]); edges.set(key, index); return index;
    };
    const triangle = (a: number, b: number, c: number) => {
      const ab = (this.values[a] < 0) !== (this.values[b] < 0);
      const bc = (this.values[b] < 0) !== (this.values[c] < 0);
      const ca = (this.values[c] < 0) !== (this.values[a] < 0);
      if (!ab && !bc && !ca) return;
      const p = ab ? edge(a, b) : edge(b, c), q = ca ? edge(c, a) : edge(b, c);
      links[p].push(q); links[q].push(p);
    };
    for (let y = 0; y < CELLS; y++) for (let x = 0; x < CELLS; x++) {
      const a = y * SIDE + x, b = a + 1, c = a + SIDE, d = c + 1;
      triangle(a, b, d); triangle(a, d, c);
    }
    this.contours.length = 0;
    const seen = new Uint8Array(points.length);
    for (let start = 0; start < points.length; start++) {
      if (seen[start]) continue;
      const loop: THREE.Vector2[] = [];
      let current = start, previous = -1;
      while (!seen[current]) {
        seen[current] = 1; loop.push(points[current]);
        const next = links[current].find(index => index !== previous);
        if (next === undefined) break;
        previous = current; current = next;
      }
      if (current === start && loop.length >= 3) this.contours.push(loop);
    }
    this.contours.sort((a, b) => Math.abs(THREE.ShapeUtils.area(b)) - Math.abs(THREE.ShapeUtils.area(a)));
    const groups: Array<{ outer: THREE.Vector2[]; holes: THREE.Vector2[][] }> = [];
    for (const loop of this.contours) {
      const parent = groups.find(group => inside(loop[0], group.outer) && !group.holes.some(hole => inside(loop[0], hole)));
      if (parent) parent.holes.push(loop); else groups.push({ outer: loop, holes: [] });
    }
    let count = 0, indexCount = 0, rimCount = 0, rimIndexCount = 0;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const group of groups) {
      // Earcut accepts either winding; orient boundaries for the fine rim normals.
      if (THREE.ShapeUtils.isClockWise(group.outer)) group.outer.reverse();
      for (const hole of group.holes) if (!THREE.ShapeUtils.isClockWise(hole)) hole.reverse();
      const faces = THREE.ShapeUtils.triangulateShape(group.outer, group.holes);
      const vertices = [group.outer, ...group.holes].flat();
      if (count + vertices.length > CAPACITY || indexCount + faces.length * 3 > this.indices.length) throw new Error('Portal contour capacity exceeded');
      for (const v of vertices) {
        minX = Math.min(minX, v.x); minY = Math.min(minY, v.y);
        maxX = Math.max(maxX, v.x); maxY = Math.max(maxY, v.y);
        this.positions[count * 3] = v.x; this.positions[count * 3 + 1] = v.y;
        this.uv[count * 2] = .5 + v.x / (EXTENT * 2); this.uv[count * 2 + 1] = .5 + v.y / (EXTENT * 2);
        count++;
      }
      const offset = count - vertices.length;
      for (const face of faces) for (const i of face) this.indices[indexCount++] = offset + i;
    }
    for (const loop of this.contours) {
      const start = rimCount;
      for (let i = 0; i <= loop.length; i++) {
        const a = loop[(i + loop.length - 1) % loop.length], b = loop[i % loop.length], c = loop[(i + 1) % loop.length];
        const dx = c.x - a.x, dy = c.y - a.y, length = Math.max(Math.hypot(dx, dy), 1e-8);
        for (const width of [-.008, .014]) {
          const k = rimCount++ * 3;
          this.rimPositions[k] = b.x + dy / length * width; this.rimPositions[k + 1] = b.y - dx / length * width; this.rimPositions[k + 2] = .002;
        }
        if (i < loop.length) {
          const k = start + i * 2;
          for (const v of [k, k + 1, k + 3, k, k + 3, k + 2]) this.rimIndices[rimIndexCount++] = v;
        }
      }
    }
    // Clear unused vertices so bounds shrink correctly when islands merge/disappear.
    this.positions.fill(0, count * 3); this.rimPositions.fill(0, rimCount * 3);
    this.geometry.setDrawRange(0, indexCount); this.rimGeometry.setDrawRange(0, rimIndexCount);
    this.geometry.attributes.position.needsUpdate = this.geometry.attributes.uv.needsUpdate = true;
    this.geometry.index!.needsUpdate = true; this.rimGeometry.attributes.position.needsUpdate = true; this.rimGeometry.index!.needsUpdate = true;
    // Only drawn vertices matter. Scanning the spare fixed-capacity buffers for
    // bounds several times per frame is costly for three complete galaxy layers.
    this.geometry.boundingBox ??= new THREE.Box3();
    this.geometry.boundingSphere ??= new THREE.Sphere();
    this.geometry.boundingBox.min.set(minX, minY, 0);
    this.geometry.boundingBox.max.set(maxX, maxY, 0);
    this.geometry.boundingBox.getBoundingSphere(this.geometry.boundingSphere);
    this.rimGeometry.boundingSphere ??= new THREE.Sphere();
    this.rimGeometry.boundingSphere.copy(this.geometry.boundingSphere);
    this.rimGeometry.boundingSphere.radius += .02;
  }
  dispose(): void { this.variantField?.dispose?.(); this.variantField = undefined; this.geometry.dispose(); this.rimGeometry.dispose(); }
}
