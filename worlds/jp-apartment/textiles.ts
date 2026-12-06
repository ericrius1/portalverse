import * as THREE from 'three/webgpu';
import { seededRandom } from '@portalverse/core/rooms/kit';
import { Studio } from './studio';

type ClothPoint = [number, number, number];

/** Sew a gridded surface across a short profile. Colour is part of the weave,
 *  so the stripes follow the folds over the edge of the furniture. */
export function textiles(s: Studio) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!,
    pixels = c.createImageData(128, 128),
    random = seededRandom(720);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const i = 4 * (y * 128 + x);
      const v = 228 + 7 * Math.sin((x * Math.PI) / 2) + 8 * Math.cos((y * Math.PI) / 2) + random() * 12;
      pixels.data[i] = v;
      pixels.data[i + 1] = v;
      pixels.data[i + 2] = v;
      pixels.data[i + 3] = 255;
    }
  c.putImageData(pixels, 0, 0);
  const weave = s.texture(new THREE.CanvasTexture(canvas));
  weave.colorSpace = THREE.SRGBColorSpace;
  weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
  weave.repeat.set(7, 4);
  weave.anisotropy = 4;
  const linen = s.material(
    new THREE.MeshStandardMaterial({ map: weave, roughness: 0.98, vertexColors: true, side: THREE.DoubleSide }),
  );
  function sew(
    name: string,
    columns: number,
    rows: number,
    point: (u: number, v: number) => ClothPoint,
    color: (u: number, v: number) => string,
  ) {
    const positions: number[] = [],
      colors: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    for (let j = 0; j <= rows; j++)
      for (let i = 0; i <= columns; i++) {
        const u = i / columns,
          v = j / rows;
        positions.push(...point(u, v));
        uv.push(u, v);
        const dye = new THREE.Color(color(u, v));
        colors.push(dye.r, dye.g, dye.b);
        if (i && j) {
          const n = j * (columns + 1) + i;
          indices.push(n - columns - 2, n - 1, n, n - columns - 2, n, n - columns - 1);
        }
      }
    const g = s.geometry(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeVertexNormals();
    const cloth = new THREE.Mesh(g, linen);
    cloth.name = name;
    s.root.add(cloth);
    return cloth;
  }
  const striped = (t: number, base: string, band: string) => {
    const edge = Math.min(t, 1 - t);
    return (edge > 0.075 && edge < 0.115) || (edge > 0.16 && edge < 0.175) ? band : base;
  };
  // A soft, open canvas tote. Both continuous webbing loops pass over the
  // middle brass peg; the stitched body has depth, a bottom and folded gussets.
  const tote = new THREE.Group(); tote.name = 'Canvas tote on peg'; s.root.add(tote);
  const totePoint = (u: number, v: number, side: number): ClothPoint => {
    const q = u * 2 - 1;
    const halfWidth = .19 + .018 * Math.sin(Math.PI * v) - .014 * v;
    const fold = Math.sin(u * Math.PI * 6 + v * 2) * .006 * Math.sin(Math.PI * u);
    const depth = .029 + .028 * Math.sin(Math.PI * v);
    return [2.62 + q * halfWidth, 1.455 - v * .46 - .012 * Math.sin(Math.PI * u),
      6.563 + side * (depth + fold)];
  };
  const canvasDye = (u: number, v: number) =>
    Math.min(u, 1 - u) < .025 || v < .045 || v > .96 ? '#b7a68b' : '#d2c1a2';
  for (const side of [-1, 1]) {
    tote.add(sew(side < 0 ? 'Tote front' : 'Tote back', 36, 40,
      (u, v) => totePoint(u, v, side), canvasDye));
    tote.add(sew('Folded tote side gusset', 12, 40, (u, v) => {
      const front = totePoint(side < 0 ? 0 : 1, v, -1), back = totePoint(side < 0 ? 0 : 1, v, 1);
      return [front[0] - side * .009 * Math.sin(Math.PI * u) * Math.sin(Math.PI * v),
        front[1], THREE.MathUtils.lerp(front[2], back[2], u)];
    }, () => '#bdad91'));
    tote.add(sew('Continuous canvas handle', 64, 4, (u, v) => {
      const angle = u * Math.PI;
      const x = .122 * Math.cos(angle), y = .268 * Math.sin(angle);
      // Ribbon width follows the arch normal, so it stays webbing, not a rod.
      const nx = .268 * Math.cos(angle), ny = .122 * Math.sin(angle), n = Math.hypot(nx, ny);
      const width = (v - .5) * .025;
      return [2.62 + x + width * nx / n, 1.448 + y + width * ny / n,
        6.563 + side * (.03 - .012 * Math.sin(angle))];
    }, (_, v) => v < .12 || v > .88 ? '#af9c7f' : '#c7b596'));
  }
  tote.add(sew('Closed tote bottom', 32, 8, (u, v) => {
    const front = totePoint(u, 1, -1), back = totePoint(u, 1, 1);
    return [front[0], front[1] - .006 * Math.sin(Math.PI * v), THREE.MathUtils.lerp(front[2], back[2], v)];
  }, () => '#bdad91'));
  tote.add(sew('Tote stitched front pocket', 20, 18, (u, v) => {
    const p = totePoint(.25 + u * .5, .3 + v * .36, -1);
    p[2] -= .003 + .004 * Math.sin(Math.PI * u);
    return p;
  }, (u, v) => Math.min(u, 1 - u) < .06 || v > .93 ? '#9d9d80' : '#a7ac8d'));

  // The blanket crosses the bed and falls over both sides. The extra pleats at
  // the selvage give the ends a little weight.
  sew(
    'Indigo bed runner',
    108,
    40,
    (u, v) => {
      const q = u * 2 - 1,
        edge = Math.abs(q),
        over = Math.max(0, (edge - 0.87) / 0.13);
      const x = -3.13 + Math.sign(q) * (Math.min(edge / 0.87, 1) * 0.965 + Math.sin(over * 1.48) * 0.064);
      const fold = 0.011 * Math.cos(q * 23 + v * 2) + 0.009 * Math.sin(v * 18 + q * 3);
      return [x, 0.544 - over * over * 0.215 + fold, -4.7 + (v - 0.5) * 0.54 + 0.018 * Math.cos(q * 7)];
    },
    (_, v) => striped(v, '#637978', '#d1c5a2'),
  );
  // Measured against the fitted sofa GLB: go over the cushion crowns, down
  // their FRONT faces, across the seat, then around its lip. The former straight
  // profile cut through the back cushions and the ripples sank into the seat.
  const throwDrape = new THREE.CatmullRomCurve3([
    [6.265, .64], [6.255, .78], [6.13, .928], [6.02, .94],
    [5.945, .945], [5.897, .904], [5.86, .825], [5.811, .67],
    [5.795, .51], [5.755, .444], [5.64, .436], [5.47, .43],
    [5.34, .422], [5.285, .407], [5.243, .37], [5.233, .27],
  ].map(([z, y]) => new THREE.Vector3(0, y, z)), false, 'centripetal');
  sew(
    'Folded sofa throw',
    64,
    96,
    (u, v) => {
      const p = throwDrape.getPointAt(v), tangent = throwDrape.getTangentAt(v);
      // Raise folds along the cloth normal, never through the upholstery.
      const fold = .005 + .008 * (.5 + .5 * Math.sin(17 * u + 2 * v));
      return [
        -3.62 + (u - 0.5) * 0.57 + 0.016 * Math.sin(v * 5),
        p.y - tangent.z * fold,
        p.z + tangent.y * fold,
      ];
    },
    (u) => striped(u, '#e3d5b7', '#715c4d'),
  );
  // Soft woven linen throw cushions resting on the sofa seat against the back
  // cushions, with a softly rounded rectangular silhouette and piped welt seam.
  type CushionSpec = {
    name: string;
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    thickness: number;
    yaw: number;
    lean: number;
    roll: number;
    color: string;
    piping: string;
    seed: number;
  };
  function addCushion(spec: CushionSpec) {
    const cols = 32,
      rows = 28;
    const p = 4.6,
      nyMin = -1 + (1 - 0.86) * 0.42;
    const silhouette = (u: number, v: number): ClothPoint => {
      const au = Math.abs(u),
        av = Math.abs(v),
        m = Math.max(au, av);
      const lp = m > 0 ? Math.pow(Math.pow(au, p) + Math.pow(av, p), 1 / p) : 1;
      const radial = m > 0 ? m / lp : 1;
      const settle = Math.max(0, -v);
      let nx = u * radial * (1 + 0.045 * settle * settle);
      let ny = v * radial - 0.028 * (1 - u * u) * (1 - u * u) * Math.max(0, v) * Math.max(0, v);
      const flatBottom = Math.max(0, -ny - 0.86);
      ny += flatBottom * 0.42;
      const lx = nx * spec.width * 0.5;
      const ly = ((ny - nyMin) / (1 - nyMin)) * spec.height;
      const curveZ = -0.011 * u * u - 0.008 * settle * settle;
      return [lx, ly, curveZ];
    };
    const positions: number[] = [],
      colors: number[] = [],
      uv: number[] = [],
      indices: number[] = [];
    const baseDye = new THREE.Color(spec.color),
      pipingDye = new THREE.Color(spec.piping);
    for (const side of [1, -1] as const) {
      const base = positions.length / 3;
      const backScale = side < 0 ? 0.9 : 1;
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= cols; i++) {
          const u = (i / cols) * 2 - 1,
            v = (j / rows) * 2 - 1;
          const [lx, ly, curveZ] = silhouette(u, v);
          const edge = Math.max(0, (1 - u * u) * (1 - v * v));
          const dome = Math.pow(edge, 0.44);
          const gravity = 1 + 0.15 * Math.exp(-(((v + 0.28) / 0.52) ** 2)) - 0.12 * Math.max(0, v);
          const crease =
            (Math.sin(u * v * 9 + spec.seed) * 0.004 * u * u * v * v +
              Math.sin(u * 4.3 + v * 2.1 + spec.seed) * 0.003 +
              Math.cos(v * 5.1 - u * 1.8 + spec.seed * 1.5) * 0.0022) *
            dome;
          const lz = curveZ + side * (spec.thickness * 0.5 * dome * gravity * backScale + crease);
          positions.push(lx, ly, lz);
          uv.push((u * 0.5 + 0.5) * 0.65, (v * 0.5 + 0.5) * 1.1);
          const shade =
            (1 - 0.055 * (1 - dome)) *
            (1 - 0.04 * Math.max(0, (-v - 0.55) / 0.45)) *
            (1 + 0.018 * Math.sin(u * 13 + spec.seed) * Math.cos(v * 11 - spec.seed));
          colors.push(baseDye.r * shade, baseDye.g * shade, baseDye.b * shade);
          if (i && j) {
            const a = base + (j - 1) * (cols + 1) + (i - 1),
              b = a + 1,
              c = base + j * (cols + 1) + i,
              d = c - 1;
            if (side > 0) indices.push(a, b, c, a, c, d);
            else indices.push(a, c, b, a, d, c);
          }
        }
    }
    // Continuous piped welt cord tracing the outer sewn seam.
    const edgeSteps = 24;
    const loop: { pt: THREE.Vector3; v: number }[] = [];
    const sampleEdge = (u0: number, v0: number, u1: number, v1: number) => {
      for (let k = 0; k < edgeSteps; k++) {
        const t = k / edgeSteps;
        const u = THREE.MathUtils.lerp(u0, u1, t),
          v = THREE.MathUtils.lerp(v0, v1, t);
        const [lx, ly, lz] = silhouette(u, v);
        loop.push({ pt: new THREE.Vector3(lx, ly, lz), v });
      }
    };
    sampleEdge(-1, -1, 1, -1);
    sampleEdge(1, -1, 1, 1);
    sampleEdge(1, 1, -1, 1);
    sampleEdge(-1, 1, -1, -1);
    const pipeBase = positions.length / 3,
      pipeSegs = 8,
      pipeRadius = 0.0052,
      count = loop.length;
    const tangent = new THREE.Vector3(),
      outward = new THREE.Vector3(),
      binormal = new THREE.Vector3(),
      zAxis = new THREE.Vector3(0, 0, 1);
    for (let k = 0; k <= count; k++) {
      const curr = loop[k % count],
        prev = loop[(k - 1 + count) % count],
        next = loop[(k + 1) % count];
      tangent.subVectors(next.pt, prev.pt).normalize();
      outward.crossVectors(tangent, zAxis).normalize();
      binormal.crossVectors(outward, tangent).normalize();
      const shade = 1 - 0.04 * Math.max(0, (-curr.v - 0.5) / 0.5);
      for (let sIdx = 0; sIdx <= pipeSegs; sIdx++) {
        const theta = (sIdx / pipeSegs) * Math.PI * 2;
        const ct = Math.cos(theta) * pipeRadius,
          st = Math.sin(theta) * pipeRadius;
        positions.push(
          curr.pt.x + outward.x * ct + binormal.x * st,
          curr.pt.y + outward.y * ct + binormal.y * st,
          curr.pt.z + outward.z * ct + binormal.z * st,
        );
        uv.push((k / count) * 2.4, (sIdx / pipeSegs) * 0.25);
        colors.push(pipingDye.r * shade, pipingDye.g * shade, pipingDye.b * shade);
        if (k && sIdx) {
          const a = pipeBase + (k - 1) * (pipeSegs + 1) + (sIdx - 1),
            b = pipeBase + k * (pipeSegs + 1) + (sIdx - 1),
            c = b + 1,
            d = a + 1;
          indices.push(a, b, c, a, c, d);
        }
      }
    }
    const g = s.geometry(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(indices);
    g.computeBoundingBox();
    const center = g.boundingBox!.getCenter(new THREE.Vector3());
    g.translate(-center.x, -center.y, -center.z);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, linen);
    mesh.name = `${spec.name} mesh`;
    const group = new THREE.Group();
    group.name = spec.name;
    group.userData.apartmentPickup = 'pillow';
    group.rotation.set(-spec.lean, spec.yaw, spec.roll, 'YXZ');
    const worldOffset = center.clone().applyEuler(group.rotation);
    group.position.set(spec.x + worldOffset.x, spec.y + worldOffset.y, spec.z + worldOffset.z);
    group.add(mesh);
    s.root.add(group);
  }
  addCushion({
    name: 'Oatmeal linen throw cushion',
    x: -4.08,
    y: 0.408,
    z: 5.72,
    width: 0.415,
    height: 0.37,
    thickness: 0.138,
    yaw: Math.PI - 0.14,
    lean: 0.21,
    roll: -0.04,
    color: '#d6b785',
    piping: '#c3a476',
    seed: 1.7,
  });
  addCushion({
    name: 'Sage linen throw cushion',
    x: -2.26,
    y: 0.411,
    z: 5.72,
    width: 0.44,
    height: 0.4,
    thickness: 0.145,
    yaw: Math.PI + 0.14,
    lean: 0.21,
    roll: 0.04,
    color: '#879684',
    piping: '#778574',
    seed: 4.3,
  });
  // Unlined flax curtains stacked at the jambs. Each panel hangs from its own rings.
  for (const [z, span] of [
    [3.395, 5.05],
    [-4.06, 3.84],
  ]) {
    s.cyl(-4.84, 2.827, z, 0.023, span, 0.023, '#927f5c', Math.PI / 2);
    for (const end of [-1, 1]) s.sphere(-4.84, 2.827, z + (end * span) / 2, 0.061, 0.061, 0.061, '#927f5c');
  }
  for (const [z, w, h] of [
    [1.02, 0.32, 2.47],
    [5.73, 0.41, 2.47],
    [-5.8, 0.42, 2.47],
    [-2.36, 0.38, 2.47],
  ]) {
    sew(
      'Pleated flax curtain',
      64,
      24,
      (u, v) => {
        const wave = Math.cos(u * Math.PI * 11 + 0.25 * v);
        return [
          -4.84 + (0.04 + 0.04 * v) * wave,
          2.79 - v * h + 0.012 * Math.cos(u * 20) * v,
          z + (u - 0.5) * w * (1 + 0.28 * v),
        ];
      },
      () => '#d6c6a8',
    );
  }
}
