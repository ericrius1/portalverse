import * as THREE from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import { BAYS, BENCH, BODY, CAR_LEN, CAR_PITCH, TABLE, bayCentre, carLocal } from './layout';

const REACH = 2;
const SEATED_EYE = BENCH.seat + 0.78;

interface SeatTarget {
  bayZ: number;
  side: number;
  bench: number; // sign of the bench's z offset, or zero for its shared table
  box: THREE.Box3;
}

// Use separate cushions, backs and tabletops so pointing into the air above a seat doesn't select it.
const furniture: SeatTarget[] = [];
for (let k = 0; k < BAYS; k++) {
  const bayZ = bayCentre(k);
  for (const side of [-1, 1]) {
    const part = (bench: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
      const a = new THREE.Vector3(side * x0, y0, bayZ + z0);
      const b = new THREE.Vector3(side * x1, y1, bayZ + z1);
      furniture.push({ bayZ, side, bench, box: new THREE.Box3().setFromPoints([a, b]) });
    };
    part(0, TABLE.x0 - 0.012, TABLE.x1, TABLE.top - 0.035, TABLE.top, -TABLE.halfD, TABLE.halfD);
    const legX = (TABLE.x0 + TABLE.x1) / 2 + 0.05;
    part(0, legX - 0.04, legX + 0.04, 0, TABLE.top, -0.04, 0.04);
    for (const f of [-1, 1]) {
      part(f, BENCH.x0, BENCH.x1, 0, BENCH.seat, f * BENCH.front, f * BENCH.back);
      part(f, BENCH.x0, BENCH.x0 + 0.09, BENCH.seat, 0.73, f * 0.47, f * 1.06);
      part(f, BENCH.x0, BENCH.x1, BENCH.seat, BENCH.top + 0.05, f * 0.91, f * BENCH.back);
    }
  }
}

/** Both the camera ray and the player's feet are in the moving carriage's local coordinates. */
export function pickWindowSeat(ray: THREE.Ray, feet: THREE.Vector3, hit: THREE.Vector3) {
  if (Math.abs(ray.origin.x) > BODY.halfW || Math.abs(ray.origin.z) > CAR_LEN / 2) return null;
  let nearest: SeatTarget | null = null;
  let distance = Infinity;
  for (const target of furniture) {
    if (!ray.intersectBox(target.box, hit)) continue;
    const d = ray.origin.distanceToSquared(hit);
    if (d >= distance) continue;
    distance = d;
    nearest = Math.hypot(feet.x - hit.x, feet.z - hit.z) <= REACH ? target : null;
  }
  return nearest;
}

export function mountWindowSeats(ctx: WorldContext, cars: readonly THREE.Group[], inside: () => boolean) {
  const canvas = ctx.renderer.domElement;
  const cursor = new THREE.Vector2();
  const aim = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const inverse = new THREE.Matrix4();
  const feet = new THREE.Vector3(), hit = new THREE.Vector3();
  const localEye = new THREE.Vector3();
  const head = new THREE.Euler(0, 0, 0, 'YXZ');
  let hovered = false;
  let carIndex = 0;
  let release: (() => void) | undefined;
  let centerYaw = 0;
  let prompt: HTMLDivElement | undefined;

  function pick() {
    const player = ctx.player;
    if (!player?.inputEnabled || !player.grounded || !inside()) return null;
    if (document.pointerLockElement === canvas) {
      aim.set(0, 0);
    } else {
      if (!hovered) return null;
      const bounds = canvas.getBoundingClientRect();
      aim.set((cursor.x - bounds.left) / bounds.width * 2 - 1, 1 - (cursor.y - bounds.top) / bounds.height * 2);
    }
    const car = carLocal(player.position.z).car;
    carIndex = car + 1;
    const group = cars[carIndex];
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    player.camera.updateMatrixWorld();
    raycaster.setFromCamera(aim, player.camera);
    return pickWindowSeat(raycaster.ray.applyMatrix4(inverse), feet.copy(player.position).applyMatrix4(inverse), hit);
  }

  ctx.onUpdate(() => {
    if (!prompt) return;
    const player = ctx.player;
    if (!inside()) release?.();
    if (release && player) {
      const group = cars[carIndex];
      group.localToWorld(player.camera.position.copy(localEye));
      player.camera.quaternion.setFromEuler(head).premultiply(group.quaternion);
      player.camera.updateMatrixWorld();
    }
    const visible = !!player?.inputEnabled && !!(release || pick());
    prompt.classList.toggle('hidden', !visible);
    const message = release ? 'Press E to stand up' : 'Press E to sit down';
    if (visible && prompt.textContent !== message) prompt.textContent = message;
  });

  ctx.onActivate(() => {
    if (typeof document === 'undefined') return;
    prompt = document.createElement('div');
    prompt.className = 'portal-prompt glass hidden';
    prompt.style.pointerEvents = 'none';
    prompt.style.bottom = '112px';
    prompt.setAttribute('role', 'status');
    document.body.append(prompt);
    const move = (e: PointerEvent) => {
      hovered = e.target === canvas;
      cursor.set(e.clientX, e.clientY);
    };
    const leave = () => { hovered = false; };
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select'))) return;
      const player = ctx.player;
      if (!player?.inputEnabled || !inside()) return;
      const target = release ? null : pick();
      if (!release && !target) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (release) {
        release();
      } else if (target) {
        const { side, bayZ } = target;
        const f = target.bench || (feet.z >= bayZ ? 1 : -1);
        // Bias the arc toward the facing bench. One end looks into the saloon, the other along the glass.
        const forward = f > 0 ? 0 : Math.PI;
        centerYaw = forward - side * f * Math.PI / 6;
        head.set(0, forward - side * f * Math.PI * 0.40, 0);
        localEye.set(side * (BODY.halfW - 0.22), SEATED_EYE, bayZ + f * (BENCH.front + 0.09));
        release = player.holdPosition([localEye.x, 0, localEye.z + (carIndex - 1) * CAR_PITCH], forward, (dyaw, dpitch) => {
          head.y = THREE.MathUtils.clamp(head.y + dyaw, centerYaw - Math.PI / 2, centerYaw + Math.PI / 2);
          head.x = THREE.MathUtils.clamp(head.x + dpitch, -1.40, 1.25);
        }, () => { release = undefined; });
      }
    };
    window.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', leave);
    document.addEventListener('pointerlockchange', leave);
    window.addEventListener('blur', leave);
    window.addEventListener('keydown', key, true);
    return () => {
      release?.();
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('blur', leave);
      canvas.removeEventListener('pointerleave', leave);
      document.removeEventListener('pointerlockchange', leave);
      prompt?.remove();
      prompt = undefined;
      hovered = false;
    };
  });
}
