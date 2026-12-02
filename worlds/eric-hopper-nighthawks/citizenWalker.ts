import * as THREE from 'three/webgpu';
import { pickCitizenDay, type CitizenDay } from './citizenDays';

/**
 * Idle "day in the life" camera: walks one citizen's continuous route at walking pace through the
 * interconnected streets, buildings, bridges and tunnels, looking ahead along the way (and glancing at
 * each beat's point of interest). When a day ends the next citizen's day begins where this one stopped,
 * so the tour never cuts.
 */

const WALK_SPEED = 1.9; // m/s
const EYE_HEIGHT = 1.62;
const LOOK_AHEAD = 6.0; // metres along the path
const BLEND_IN_SECONDS = 2.2;

export interface CitizenWalker {
  readonly day: CitizenDay;
  /** Index into `day.beats` of the beat most recently passed (-1 before the first). */
  readonly beatIndex: number;
  /** Advance and write the camera pose. `lookYaw`/`lookPitch` are the viewer's own look offsets. */
  step: (dt: number, camera: THREE.PerspectiveCamera, lookYaw: number, lookPitch: number) => void;
}

interface PreparedDay {
  day: CitizenDay;
  pts: THREE.Vector3[];
  cum: number[];
  total: number;
}

function prepare(day: CitizenDay): PreparedDay {
  const pts = day.path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { day, pts, cum, total: cum[cum.length - 1] ?? 0 };
}

function pointAt(p: PreparedDay, s: number, out: THREE.Vector3): number {
  const d = THREE.MathUtils.clamp(s, 0, p.total);
  let lo = 0;
  let hi = p.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.cum[mid] <= d) lo = mid;
    else hi = mid;
  }
  const seg = p.cum[hi] - p.cum[lo];
  const t = seg > 1e-6 ? (d - p.cum[lo]) / seg : 0;
  out.lerpVectors(p.pts[lo], p.pts[hi], t);
  return lo;
}

export function createCitizenWalker(
  seed: number,
  from: [number, number, number],
  startCamera: THREE.PerspectiveCamera,
): CitizenWalker {
  let daySeed = seed;
  let cur = prepare(pickCitizenDay(daySeed, from));
  let s = 0;
  let beatIndex = -1;
  let blend = 0;
  const startPos = startCamera.position.clone();
  const startQuat = startCamera.quaternion.clone();

  const feet = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const smoothLook = new THREE.Vector3();
  let hasSmoothLook = false;
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const poi = new THREE.Vector3();
  const tmpCam = new THREE.PerspectiveCamera();
  let stepPhase = 0;

  const nextDay = () => {
    const end = cur.pts[cur.pts.length - 1];
    daySeed += 7919;
    const next = prepare(pickCitizenDay(daySeed, [end.x, end.y, end.z]));
    if (next.total < 1) return;
    cur = next;
    s = 0;
    beatIndex = -1;
  };

  return {
    get day() {
      return cur.day;
    },
    get beatIndex() {
      return beatIndex;
    },
    step(dt, camera, lookYaw, lookPitch) {
      if (cur.total < 1) return;
      s += WALK_SPEED * dt;
      if (s >= cur.total) nextDay();
      stepPhase += dt * WALK_SPEED * 1.9;

      const idx = pointAt(cur, s, feet);
      pointAt(cur, s + LOOK_AHEAD, ahead);
      while (beatIndex + 1 < cur.day.beats.length && cur.day.beats[beatIndex + 1].index <= idx) beatIndex++;

      eye.copy(feet);
      eye.y += EYE_HEIGHT + Math.sin(stepPhase * Math.PI) * 0.025;
      look.copy(ahead);
      look.y += EYE_HEIGHT - 0.1;

      // Glance toward the current beat's point of interest while near it.
      const beat = beatIndex >= 0 ? cur.day.beats[beatIndex] : null;
      if (beat?.look) {
        const near = Math.max(0, 1 - Math.abs(idx - beat.index) / 18);
        if (near > 0) {
          poi.set(beat.look[0], beat.look[1], beat.look[2]);
          look.lerp(poi, near * 0.55);
        }
      }

      // Viewer look-around offsets.
      if (Math.abs(lookYaw) > 1e-3 || Math.abs(lookPitch) > 1e-3) {
        fwd.subVectors(look, eye).normalize();
        right.crossVectors(fwd, up).normalize();
        fwd.applyAxisAngle(up, lookYaw).applyAxisAngle(right, lookPitch);
        look.copy(eye).addScaledVector(fwd, 8);
      }

      if (!hasSmoothLook) {
        smoothLook.copy(look);
        hasSmoothLook = true;
      } else {
        smoothLook.lerp(look, 1 - Math.exp(-dt * 3.2));
      }

      tmpCam.position.copy(eye);
      tmpCam.lookAt(smoothLook);

      // Ease in from wherever the player's camera was, so starting the tour is seamless too.
      blend = Math.min(1, blend + dt / BLEND_IN_SECONDS);
      const k = blend * blend * (3 - 2 * blend);
      camera.position.lerpVectors(startPos, tmpCam.position, k);
      camera.quaternion.slerpQuaternions(startQuat, tmpCam.quaternion, k);
    },
  };
}
