import * as THREE from 'three/webgpu';
import { color, float, fract, instanceIndex, pow, time } from 'three/tsl';
import { SIDEWALK_Y, SUB_1_Y, stationHeight } from './terrain';

/**
 * Glowing chevrons painted on the ground that lead the way to the subway: from the street corners and
 * the portal avenue to each IND stair entrance, down the stairs, and across the concourse to the train.
 * A pulse of light runs along every route toward the trains (pure TSL, no per-frame CPU work), and green
 * globe lamps mark each entrance like the real 1940s IND kiosks.
 */

type P = [number, number];

/** Each route is an XZ polyline walked from start to end; heights follow the walkable surface. */
const ROUTES: ReadonlyArray<{ start: number; points: P[] }> = [
  // Entrance portal (south) up Greenwich Ave to the SW IND stair, then down and along to the platform.
  { start: SIDEWALK_Y, points: [[0, 30], [-1.5, 18], [-3.6, 10], [-5.2, 7.2]] },
  { start: SIDEWALK_Y, points: [[-5.4, 7.2], [-13.4, 7.2]] },
  { start: SUB_1_Y, points: [[-13.6, 7.2], [-12, 0], [-6, -10], [-1, -15.6]] },
  // Exit portal (north) down the avenue to the NE IND stair, down, and to the platform.
  { start: SIDEWALK_Y, points: [[0, -30], [2.2, -26], [5.2, -22.9]] },
  { start: SIDEWALK_Y, points: [[5.4, -22.9], [13.4, -22.9]] },
  { start: SUB_1_Y, points: [[13.6, -22.9], [9, -20.8], [3, -16.4]] },
  // From the 14th St crossing on both sides.
  { start: SIDEWALK_Y, points: [[-24, 6.4], [-14, 5.4], [-6.4, 5.4], [-5.6, 6.4]] },
  { start: SIDEWALK_Y, points: [[24, -6.4], [14, -7], [7, -12], [6.4, -21]] },
];

const SPACING = 1.7;

/** Green "SUBWAY" globes on posts at each stair entrance (x, z, ground y). */
const GLOBES: ReadonlyArray<[number, number, number]> = [
  [-5.3, 5.5, SIDEWALK_Y],
  [-5.3, 8.9, SIDEWALK_Y],
  [5.3, -24.7, SIDEWALK_Y],
  [5.3, -21.1, SIDEWALK_Y],
];

interface ArrowPlacement {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

function sampleRoutes(): ArrowPlacement[] {
  const out: ArrowPlacement[] = [];
  for (const route of ROUTES) {
    let y = route.start;
    let carry = SPACING * 0.5;
    for (let i = 0; i < route.points.length - 1; i++) {
      const [ax, az] = route.points[i];
      const [bx, bz] = route.points[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(-(bz - az), bx - ax);
      for (let d = carry; d < len; d += SPACING) {
        const x = ax + ((bx - ax) * d) / len;
        const z = az + ((bz - az) * d) / len;
        const h = stationHeight(x, z, y);
        if (Number.isFinite(h) && Math.abs(h - y) < 1.6) y = h;
        out.push({ x, y, z, yaw });
      }
      carry = SPACING - ((len - carry) % SPACING);
    }
  }
  return out;
}

/** Chevron shape pointing along +X, lying flat (Y up), ~0.9 m long. */
function chevronGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0.45, 0);
  s.lineTo(-0.15, 0.5);
  s.lineTo(-0.45, 0.5);
  s.lineTo(0.12, 0);
  s.lineTo(-0.45, -0.5);
  s.lineTo(-0.15, -0.5);
  s.closePath();
  const geo = new THREE.ShapeGeometry(s);
  geo.rotateX(-Math.PI / 2);
  return geo;
}

export interface SubwayWayfinding {
  root: THREE.Group;
  dispose: () => void;
}

export function buildSubwayWayfinding(): SubwayWayfinding {
  const root = new THREE.Group();
  root.name = 'hopper-subway-wayfinding';
  const placements = sampleRoutes();

  const geo = chevronGeometry();
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  // A bright pulse travels along each route (instances are laid out in walking order).
  const wave = fract(time.mul(0.55).sub(float(instanceIndex).mul(0.045)));
  const glow = pow(wave, float(6)).mul(1.6).add(0.32);
  mat.colorNode = color('#ffd46b').mul(glow);
  mat.opacityNode = glow.mul(0.8).min(0.95);
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;

  const arrows = new THREE.InstancedMesh(geo, mat, Math.max(1, placements.length));
  arrows.name = 'hopper-subway-arrows';
  const dummy = new THREE.Object3D();
  placements.forEach((p, i) => {
    dummy.position.set(p.x, p.y + 0.03, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.updateMatrix();
    arrows.setMatrixAt(i, dummy.matrix);
  });
  arrows.instanceMatrix.needsUpdate = true;
  arrows.computeBoundingSphere();
  root.add(arrows);

  // Green IND entrance globes on short iron posts.
  const postGeo = new THREE.CylinderGeometry(0.06, 0.09, 2.6, 8);
  postGeo.translate(0, 1.3, 0);
  const globeGeo = new THREE.SphereGeometry(0.26, 16, 12);
  globeGeo.translate(0, 2.85, 0);
  const postMat = new THREE.MeshStandardNodeMaterial({ color: '#1e2c2a', roughness: 0.5, metalness: 0.6 });
  const globeMat = new THREE.MeshStandardNodeMaterial({
    color: '#bff5cf',
    emissive: '#3fd27a',
    emissiveIntensity: 2.4,
    roughness: 0.2,
  });
  const posts = new THREE.InstancedMesh(postGeo, postMat, GLOBES.length);
  const globes = new THREE.InstancedMesh(globeGeo, globeMat, GLOBES.length);
  GLOBES.forEach(([x, z, y], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    posts.setMatrixAt(i, dummy.matrix);
    globes.setMatrixAt(i, dummy.matrix);
  });
  posts.instanceMatrix.needsUpdate = true;
  globes.instanceMatrix.needsUpdate = true;
  root.add(posts, globes);

  return {
    root,
    dispose() {
      geo.dispose();
      mat.dispose();
      postGeo.dispose();
      globeGeo.dispose();
      postMat.dispose();
      globeMat.dispose();
    },
  };
}
