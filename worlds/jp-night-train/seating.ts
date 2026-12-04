import * as THREE from 'three/webgpu';
import type { PlayerView, WorldContext } from '@portalverse/core/types';
import { BAYS, BENCH, BODY, CAR_LEN, CAR_PITCH, TABLE, bayCentre, carLocal } from './layout';
import { BOOK_BAY, makeTableBook } from './book/model';
import type { TableMaterial } from './book/binding';
import { subscribeTrainControls } from './controls';
import { openReader } from './book/reader';

const REACH = 2;
const SEAT_SETTLE_SECONDS = 0.9;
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

export function mountWindowSeats(ctx: WorldContext, cars: readonly THREE.Group[], inside: () => boolean, tableMaterial: TableMaterial) {
  const book = makeTableBook(cars[1], tableMaterial);
  ctx.onDispose(book.dispose);
  ctx.onDispose(subscribeTrainControls(({ spineReliefMm, grainSize }) => book.setBinding(spineReliefMm, grainSize)));
  const canvas = ctx.renderer.domElement;
  const cursor = new THREE.Vector2();
  const aim = new THREE.Vector2();
  const raycaster = new THREE.Raycaster();
  const carRay = new THREE.Ray();
  const inverse = new THREE.Matrix4();
  const feet = new THREE.Vector3(), hit = new THREE.Vector3();
  const localEye = new THREE.Vector3();
  const head = new THREE.Euler(0, 0, 0, 'YXZ');
  let settling: { eye: THREE.Vector3; rotation: THREE.Quaternion; elapsed: number; onArrival?: () => void } | undefined;
  let hovered = false;
  let carIndex = 0;
  let release: ((easeSeconds?: number) => void) | undefined;
  let releaseInspection: ((easeSeconds?: number) => void) | undefined;
  let atBookTable = false;
  let closeReader: (() => void) | undefined;
  let centerYaw = 0;
  let prompt: HTMLDivElement | undefined;
  let promptAction: 'book' | 'stand' | null = null;

  function aimFromPointer(camera: THREE.PerspectiveCamera) {
    if (document.pointerLockElement === canvas) {
      aim.set(0, 0);
    } else {
      if (!hovered) return false;
      const bounds = canvas.getBoundingClientRect();
      aim.set((cursor.x - bounds.left) / bounds.width * 2 - 1, 1 - (cursor.y - bounds.top) / bounds.height * 2);
    }
    camera.updateMatrixWorld();
    raycaster.setFromCamera(aim, camera);
    return true;
  }

  function onBook() {
    const player = ctx.player;
    if (!atBookTable || !release || !player?.inputEnabled || !aimFromPointer(player.camera)) return false;
    return !!book.hitCover(raycaster);
  }

  function raycastFurniture(player: PlayerView) {
    const car = carLocal(player.position.z).car;
    carIndex = car + 1;
    const group = cars[carIndex];
    group.updateWorldMatrix(true, false);
    inverse.copy(group.matrixWorld).invert();
    carRay.copy(raycaster.ray).applyMatrix4(inverse);
    feet.copy(player.position).applyMatrix4(inverse);
    return pickWindowSeat(carRay, feet, hit);
  }

  function pick() {
    const player = ctx.player;
    if (!player?.inputEnabled || !player.grounded || !inside() || !aimFromPointer(player.camera)) return null;
    const seat = raycastFurniture(player);
    if (carIndex === 1) {
      const cover = book.hitCover(raycaster);
      if (cover && Math.hypot(player.position.x - cover.point.x, player.position.z - cover.point.z) <= REACH) {
        const obstruction = seat && carRay.intersectBox(seat.box, hit);
        if (!obstruction || carRay.origin.distanceTo(obstruction) >= cover.distance) return 'book';
      }
    }
    return seat;
  }

  function captureView(camera: THREE.PerspectiveCamera) {
    const car = cars[carIndex];
    return {
      eye: car.worldToLocal(camera.position.clone()),
      rotation: car.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(camera.quaternion),
      elapsed: 0,
    };
  }

  function updateHeldCamera(camera: THREE.PerspectiveCamera, dt: number) {
    const group = cars[carIndex];
    camera.position.copy(localEye);
    camera.quaternion.setFromEuler(head);
    const move = settling;
    if (move) {
      move.elapsed += dt;
      const t = THREE.MathUtils.smootherstep(move.elapsed, 0, SEAT_SETTLE_SECONDS);
      camera.position.lerpVectors(move.eye, localEye, t);
      camera.quaternion.slerp(move.rotation, 1 - t);
      if (t === 1) settling = undefined;
    }
    group.localToWorld(camera.position);
    camera.quaternion.premultiply(group.quaternion);
    camera.updateMatrixWorld();
    if (move && !settling) move.onArrival?.();
  }

  ctx.onUpdate((dt) => {
    if (!prompt) return;
    const player = ctx.player;
    if (!inside()) { releaseInspection?.(); release?.(); }
    if ((release || releaseInspection) && player) updateHeldCamera(player.camera, dt);
    if (player) book.update(dt, player.camera);
    if (closeReader) {
      prompt.classList.add('hidden');
      return;
    }
    const target = release ? null : pick();
    const visible = !!player?.inputEnabled && !!(release || target);
    const bookPrompt = visible && release ? onBook() : false;
    promptAction = visible && release ? (bookPrompt ? 'book' : 'stand') : null;
    prompt.classList.toggle('hidden', !visible);
    prompt.style.pointerEvents = promptAction ? 'auto' : 'none';
    const message = target === 'book' ? 'Press E to examine The Bottle Imp' : bookPrompt ? 'Press E or tap to pick up The Bottle Imp' : release ? 'Press E to stand up' : 'Press E to sit down';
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
    const events = new AbortController();
    const { signal } = events;
    const capture = { capture: true, signal };
    const actFromPrompt = (e: Event) => {
      const player = ctx.player;
      if (!release || closeReader || !inside() || !player?.inputEnabled) return;
      e.preventDefault();
      e.stopPropagation();
      if (promptAction === 'book') showBook(player);
      else if (promptAction === 'stand') release(SEAT_SETTLE_SECONDS);
    };
    prompt.addEventListener('click', actFromPrompt);
    const isSceneTarget = (target: EventTarget | null) =>
      target === canvas || (target instanceof HTMLElement && target.id === 'mobile-look-zone');
    const move = (e: PointerEvent) => {
      if (e.target === prompt) return;
      hovered = isSceneTarget(e.target);
      cursor.set(e.clientX, e.clientY);
    };
    const leave = () => { hovered = false; };
    const sit = (player: PlayerView, side: number, bayZ: number, bench: number) => {
      settling = captureView(player.camera);
      atBookTable = carIndex === 1 && side === 1 && bayZ === BOOK_BAY;
      const f = bench || (feet.z >= bayZ ? 1 : -1);
      // Bias the arc toward the facing bench. One end looks into the saloon, the other along the glass.
      const forward = f > 0 ? 0 : Math.PI;
      centerYaw = forward - side * f * Math.PI / 6;
      head.set(0, forward - side * f * Math.PI * 0.40, 0);
      localEye.set(side * (BODY.halfW - 0.22), SEATED_EYE, bayZ + f * (BENCH.front + 0.09));
      release = player.holdPosition([localEye.x, 0, localEye.z + (carIndex - 1) * CAR_PITCH], forward, (dyaw, dpitch) => {
        head.y = THREE.MathUtils.clamp(head.y + dyaw, centerYaw - Math.PI / 2, centerYaw + Math.PI / 2);
        head.x = THREE.MathUtils.clamp(head.x + dpitch, -1.40, 1.25);
      }, () => { settling = undefined; closeReader?.(); release = undefined; atBookTable = false; });
    };
    const endInspectionHold = (easeSeconds = 0) => {
      const end = releaseInspection;
      releaseInspection = undefined;
      end?.(easeSeconds);
    };
    const showBook = (player: PlayerView, takeSeat?: () => void) => {
      closeReader = openReader(book, canvas, event => {
        move(event);
        const player = ctx.player;
        return player && aimFromPointer(player.camera) ? book.heldBookHit(raycaster, event.pointerType === 'touch') : null;
      }, () => {
        closeReader = undefined;
        endInspectionHold(SEAT_SETTLE_SECONDS);
      }, onArrival => {
        // Capture the rendered view before changing holds, which restores the standing camera.
        const view = captureView(player.camera);
        takeSeat?.();
        const forward = localEye.z > BOOK_BAY ? 0 : Math.PI;
        centerYaw = forward;
        head.set(0, forward, 0);
        settling = { ...view, onArrival };
        updateHeldCamera(player.camera, 0);
      }, !!takeSeat, (dx, dy) => {
        head.y = THREE.MathUtils.clamp(head.y - dx * .0055, centerYaw - Math.PI / 2, centerYaw + Math.PI / 2);
        head.x = THREE.MathUtils.clamp(head.x - dy * .0045, -1.40, 1.25);
      });
    };
    const examine = (player: PlayerView) => {
      const view = captureView(player.camera);
      const nearestBench = feet.z >= BOOK_BAY ? 1 : -1;
      localEye.copy(view.eye);
      head.setFromQuaternion(view.rotation, 'YXZ');
      releaseInspection = player.holdPosition(player.position.toArray(), head.y, (dyaw, dpitch) => {
        head.y += dyaw;
        head.x = THREE.MathUtils.clamp(head.x + dpitch, -1.40, 1.25);
      }, () => {
        if (releaseInspection) { releaseInspection = undefined; closeReader?.(); }
      });
      showBook(player, () => {
        endInspectionHold();
        sit(player, 1, BOOK_BAY, nearestBench);
      });
    };
    const read = (e: PointerEvent) => {
      if (e.button !== 0 || e.pointerType === 'touch' || closeReader || !inside()) return;
      move(e);
      const player = ctx.player;
      if (!player || !onBook()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      showBook(player);
    };
    const key = (e: KeyboardEvent) => {
      if (closeReader || e.code !== 'KeyE' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest('input,textarea,select'))) return;
      const player = ctx.player;
      if (!player?.inputEnabled || !inside()) return;
      const target = release ? null : pick();
      if (!release && !target) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (release && onBook()) {
        showBook(player);
      } else if (release) {
        release(SEAT_SETTLE_SECONDS);
      } else if (target === 'book') {
        examine(player);
      } else if (target) {
        sit(player, target.side, target.bayZ, target.bench);
      }
    };
    // Mobile's look pad covers the canvas. Let it handle drags and consume a
    // short stationary touch as the equivalent of E on the tapped furniture.
    let tap: { id: number; x: number; y: number } | undefined;
    const touchDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch' || closeReader || !inside() || !isSceneTarget(e.target)) return;
      move(e);
      if (hovered && e.isPrimary) tap = { id: e.pointerId, x: e.clientX, y: e.clientY };
    };
    const touchMove = (e: PointerEvent) => {
      if (tap?.id === e.pointerId && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 6) tap = undefined;
    };
    const touchUp = (e: PointerEvent) => {
      if (tap?.id !== e.pointerId) return;
      touchMove(e);
      if (!tap) return;
      tap = undefined;
      move(e);
      const player = ctx.player;
      if (closeReader || !inside() || !player?.inputEnabled) return;
      if (release) {
        if (onBook()) showBook(player);
        else if (aimFromPointer(player.camera) && raycastFurniture(player)) release(SEAT_SETTLE_SECONDS);
      } else {
        const target = pick();
        if (target === 'book') examine(player);
        else if (target) sit(player, target.side, target.bayZ, target.bench);
      }
    };
    const cancelTap = () => { tap = undefined; };
    window.addEventListener('pointerdown', touchDown, capture);
    window.addEventListener('pointermove', touchMove, capture);
    window.addEventListener('pointerup', touchUp, capture);
    window.addEventListener('pointercancel', cancelTap, { signal });
    canvas.addEventListener('pointerdown', read, capture);
    window.addEventListener('pointermove', move, { signal });
    canvas.addEventListener('pointerleave', leave, { signal });
    document.addEventListener('pointerlockchange', leave, { signal });
    window.addEventListener('blur', leave, { signal });
    window.addEventListener('keydown', key, capture);
    return () => {
      events.abort();
      endInspectionHold(0);
      closeReader?.();
      closeReader = undefined;
      book.reset();
      release?.();
      release = undefined;
      atBookTable = false;
      settling = undefined;
      prompt?.remove();
      prompt = undefined;
      promptAction = null;
      hovered = false;
    };
  });
}
