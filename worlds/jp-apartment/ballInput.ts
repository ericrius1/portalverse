import { Raycaster, Sphere, Vector2, Vector3, type Ray } from 'three/webgpu';
import type { PlayerView } from '@portalverse/core/types';
import { INTERACTION_REACH, interactionRayReach, playerHand, type ApartmentInteraction } from './interactions';
import { findPlacement, type Placeable } from './placement';
export interface PickupItem extends Placeable {
  readonly kind: string;
  readonly radius: number;
  readonly pickupReach: number;
  readonly position: Vector3;
  readonly velocity: Vector3;
  carrier: 'player' | 'dog' | null;
  available: boolean;
  consumed: boolean;
  lost: boolean;
  pickupDelay: number;
  clearLine(from: Vector3, to: Vector3): boolean;
  hitDistance?(ray: Ray, padding: number): number | undefined;
  takeByPlayer(): void;
  throw(direction: Vector3): void;
  drop(): void;
}

/** Click to pick up or throw; a touch targets its screen position, not the reticle. */
export class BallInput {
  private readonly ray = new Raycaster();
  private readonly sphere = new Sphere();
  private readonly point = new Vector2();
  private readonly hit = new Vector3();
  private readonly forward = new Vector3();
  private readonly selectionPoint = new Vector3();
  private readonly cursor = new Vector2();
  private touchPlacement?: Vector2;
  placeMode = false;

  constructor(
    ball: PickupItem | readonly PickupItem[],
    private readonly canvas: HTMLCanvasElement,
    private readonly player: () => Pick<PlayerView, 'camera' | 'position' | 'inputEnabled'> | null,
    private readonly interactions: readonly ApartmentInteraction[] = [],
  ) { this.toys = Array.isArray(ball) ? ball : [ball as PickupItem]; }

  private readonly toys: readonly PickupItem[];
  get held() { return this.toys.find(toy => toy.carrier === 'player'); }

  placementAt(x?: number, y?: number) {
    const p = this.player(), toy = this.held;
    if (!p?.inputEnabled || !toy) return;
    const centered = document.pointerLockElement === this.canvas || this.placeMode;
    this.ray.setFromCamera(this.point.set(x ?? this.touchPlacement?.x ?? (centered ? 0 : this.cursor.x), y ?? this.touchPlacement?.y ?? (centered ? 0 : this.cursor.y)), p.camera);
    return findPlacement(this.ray.ray, p.position, toy);
  }

  interactionHint(target?: PickupItem) {
    const distance = target ? this.selectionPoint.distanceTo(this.ray.ray.origin) : Infinity;
    const action = this.actionAt(0, 0);
    return action && action.distance < distance ? action.interaction.hint?.() : undefined;
  }

  private actionAt(x: number, y: number) {
    const p = this.player();
    if (!p?.inputEnabled) return undefined;
    this.ray.setFromCamera(this.point.set(x, y), p.camera);
    let nearest: { interaction: ApartmentInteraction; distance: number } | undefined;
    for (const interaction of this.interactions) {
      const distance = interaction.hit(this.ray.ray, interactionRayReach(p.camera.position, p.position));
      if (distance === undefined) continue;
      this.ray.ray.at(distance, this.hit);
      // Chase cameras can be near a fixture while the player is several meters away.
      if (Math.hypot(this.hit.x - p.position.x, this.hit.z - p.position.z) > INTERACTION_REACH) continue;
      if (interaction.reachable?.(p.position, this.hit) === false) continue;
      if (!nearest || distance < nearest.distance) nearest = { interaction, distance };
    }
    return nearest;
  }

  aimed(x = 0, y = 0, touch = false) {
    const p = this.player();
    if (!p?.inputEnabled || this.held) return undefined;
    this.ray.setFromCamera(this.point.set(x, y), p.camera);
    let nearest: PickupItem | undefined, distance = Infinity;
    for (const ball of this.toys) {
      if (!ball.available || ball.consumed || ball.lost || ball.carrier || ball.pickupDelay > 0 || ball.velocity.length() > 2.4 ||
        Math.hypot(p.position.x - ball.position.x, p.position.z - ball.position.z) > ball.pickupReach) continue;
      this.sphere.center.copy(ball.position);
      const depth = ball.position.clone().applyMatrix4(p.camera.matrixWorldInverse).z;
      const pixelRadius = touch ? 22 * 2 * Math.abs(depth) / (p.camera.projectionMatrix.elements[5] * this.canvas.getBoundingClientRect().height) : 0;
      let d: number;
      if (ball.hitDistance) {
        const distance = ball.hitDistance(this.ray.ray, Math.min(.06, pixelRadius));
        if (distance === undefined) continue;
        d = distance * distance; this.ray.ray.at(distance, this.hit);
      } else {
        this.sphere.radius = Math.max(ball.kind === 'ball' ? ball.radius + .025 : .17, pixelRadius);
        if (!this.ray.ray.intersectSphere(this.sphere, this.hit)) continue;
        d = this.hit.distanceToSquared(this.ray.ray.origin);
      }
      const target = ball.hitDistance ? this.hit : ball.position;
      if (!ball.clearLine(this.ray.ray.origin, target) || !ball.clearLine(playerHand(p.position, target), target)) continue;
      if (d < distance) { nearest = ball; distance = d; this.selectionPoint.copy(this.hit); }
    }
    return nearest;
  }

  attach() {
    const abort = new AbortController(), { signal } = abort;
    const sceneTarget = (target: EventTarget | null) => target === this.canvas ||
      (target instanceof HTMLElement && target.id === 'mobile-look-zone');
    const stickTarget = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('#mobile-stick-zone');
    type Press = { id: number; x: number; y: number; time: number; locked: boolean; aimX: number; aimY: number } & (
      { toy: PickupItem; surfaceOffset?: Vector3; action: 'pickup' | 'throw' | 'drop' } |
      { action: 'interact'; interaction: ApartmentInteraction; aimX: number; aimY: number });
    let press: Press | undefined, suppressContextUntil = 0;
    const cancel = () => { press = undefined; this.touchPlacement = undefined; };
    window.addEventListener('pointerdown', event => {
      if (!this.player()?.inputEnabled || press || (event.button !== 0 && event.button !== 2)) return;
      const scene = sceneTarget(event.target), touch = event.pointerType === 'touch';
      // A stationary tap can pick up a ball even in the stick's quadrant.
      // Moving the stick, or tapping it while holding the ball, never throws.
      if (!scene && !(touch && stickTarget(event.target) && !this.held)) return;
      const locked = !touch && document.pointerLockElement === this.canvas;
      const rect = this.canvas.getBoundingClientRect();
      const x = locked ? 0 : (event.clientX - rect.left) / rect.width * 2 - 1;
      const y = locked ? 0 : 1 - (event.clientY - rect.top) / rect.height * 2;
      this.cursor.set(x, y);
      const base = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now(), locked, aimX: x, aimY: y };
      const placing = !!this.held && (event.button === 2 || (touch && this.placeMode));
      const target = !this.held && event.button === 0 ? this.aimed(x, y, touch) : undefined;
      const pickupDistance = target ? this.selectionPoint.distanceTo(this.ray.ray.origin) : Infinity;
      const actionTarget = scene && event.button === 0 && !placing ? this.actionAt(x, y) : undefined;
      // Visible fixtures take priority over throwing; a nearer loose object wins pickup.
      if (actionTarget && actionTarget.distance < pickupDistance) {
        press = { ...base, action: 'interact', interaction: actionTarget.interaction, aimX: x, aimY: y };
        return;
      }
      let action: 'pickup' | 'throw' | 'drop';
      let toy = this.held;
      if (toy) {
        action = placing ? 'drop' : 'throw';
      } else {
        if (event.button !== 0) return;
        toy = target;
        if (!toy) return;
        action = 'pickup';
      }
      press = { ...base, action, toy, surfaceOffset: toy.hitDistance ? this.selectionPoint.clone().sub(toy.position) : undefined };
      if (action === 'drop' && touch) this.touchPlacement = new Vector2(x, y);
      if (action === 'drop') suppressContextUntil = performance.now() + 1000;
    }, { capture: true, signal });
    window.addEventListener('pointermove', event => {
      if (sceneTarget(event.target) && event.pointerType !== 'touch') {
        const rect = this.canvas.getBoundingClientRect();
        this.cursor.set((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2);
      }
      if (press?.id === event.pointerId && !press.locked && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) cancel();
    }, { capture: true, signal });
    window.addEventListener('pointerup', event => {
      if (press?.id !== event.pointerId) return;
      const pending = press;
      cancel();
      const p = this.player();
      if (!p?.inputEnabled || performance.now() - pending.time > 550) return;
      if (pending.action === 'interact') {
        if (this.actionAt(pending.aimX, pending.aimY)?.interaction === pending.interaction) pending.interaction.activate();
        return;
      }
      const { action, toy, surfaceOffset } = pending;
      if (action === 'pickup') {
        // Recheck availability and line of sight if the toy moved during the tap.
        if (!this.held && toy.available && !toy.consumed && !toy.lost && !toy.carrier && toy.pickupDelay <= 0 && toy.velocity.length() <= 2.4 &&
          Math.hypot(p.position.x - toy.position.x, p.position.z - toy.position.z) <= toy.pickupReach &&
          toy.clearLine(p.camera.position, surfaceOffset ? toy.position.clone().add(surfaceOffset) : toy.position)) {
          const target = surfaceOffset ? toy.position.clone().add(surfaceOffset) : toy.position;
          if (toy.clearLine(playerHand(p.position, target), target)) toy.takeByPlayer();
        }
      } else if (toy.carrier === 'player') {
        if (action === 'drop') {
          const pose = this.placementAt(pending.aimX, pending.aimY);
          if (pose) toy.place(pose.position, pose.rotation); else toy.drop();
        }
        else { p.camera.getWorldDirection(this.forward); toy.throw(this.forward); }
        this.placeMode = false;
      }
    }, { capture: true, signal });
    window.addEventListener('contextmenu', event => {
      if (sceneTarget(event.target) && performance.now() < suppressContextUntil) event.preventDefault();
    }, { capture: true, signal });
    window.addEventListener('pointercancel', event => { if (press?.id === event.pointerId) cancel(); }, { signal });
    window.addEventListener('blur', cancel, { signal });
    return () => { abort.abort(); cancel(); this.placeMode = false; };
  }
}
