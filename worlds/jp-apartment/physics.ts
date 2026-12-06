// This module is reached only through the lazy apartment entry. The separate
// WASM import is awaited by Vite before mount (and therefore before entry).
import { ActiveEvents, CoefficientCombineRule, ColliderDesc, Cuboid, EventQueue,
  RigidBodyDesc, World, type Collider, type RigidBody } from '@dimforge/rapier3d/rapier.js';
import { Quaternion, Vector3 } from 'three/webgpu';
import { CEILING, HALF_WIDTH, ROOM_END_Z, type Solid } from './navigation';

export const PHYSICS_DT = 1 / 120;
export type PhysicsMaterial = { mass: number; bounce: number; friction: number; drag: number; spinDamping: number };
export type PhysicsContact = {
  source: PhysicsItem; other?: PhysicsItem; box: Solid; point: Vector3; normal: Vector3; velocity: Vector3; impulse: number;
};
export interface PhysicsItem {
  readonly kind: string;
  readonly position: Vector3;
  readonly rotation: Quaternion;
  readonly velocity: Vector3;
  readonly angularVelocity: Vector3;
  readonly physicsEnabled: boolean;
  sleeping: boolean;
  readonly collider: Solid;
  updateCollider(): void;
  beforePhysics(dt: number): void;
  afterPhysics(previous: Vector3): void;
  windowImpact(box: Solid, velocity: Vector3, normal: Vector3, point: Vector3): boolean;
  onImpact?: (contact: PhysicsContact) => void;
  absorbImpact?(box: Solid): boolean;
}
type Entry = {
  item: PhysicsItem; body: RigidBody; colliders: Collider[]; half: Vector3; measure: () => Vector3;
  shape: 'ball' | 'box' | 'bowl'; material: PhysicsMaterial;
  position: Vector3; rotation: Quaternion; velocity: Vector3; angularVelocity: Vector3;
  before: Vector3; incoming: Vector3; enabled: boolean; sleeping: boolean; broken: boolean; absorb?: Vector3;
};
type Fixed = { collider: Collider; bounds: Solid; enabled: boolean };

/** One solver for all loose objects. Solid mirrors are only for player/dog navigation
 * and interaction queries; they must never become duplicate static physics bodies. */
export class ApartmentPhysics {
  readonly world = new World({ x: 0, y: -9.81, z: 0 });
  private readonly events = new EventQueue(true);
  private readonly items = new Map<PhysicsItem, Entry>();
  private readonly dynamic = new Map<Solid, Entry>();
  private readonly byHandle = new Map<number, { entry?: Entry; box: Solid }>();
  private readonly fixed = new Map<Solid, Fixed>();
  readonly boundaries: Solid[];
  private readonly staticSources = new Set<Solid>();
  private accumulator = 0;
  private disposed = false;

  constructor(readonly solids: readonly Solid[], readonly windowBoxes?: readonly Solid[]) {
    this.world.timestep = PHYSICS_DT;
    this.world.integrationParameters.normalizedAllowedLinearError = .0001;
    this.world.integrationParameters.normalizedPredictionDistance = .002;
    this.world.integrationParameters.numSolverIterations = 8;
    this.world.integrationParameters.numInternalPgsIterations = 2;
    this.world.integrationParameters.maxCcdSubsteps = 2;
    this.boundaries = [
      { x0: -HALF_WIDTH, x1: HALF_WIDTH, y0: -2, y1: 0, z0: -ROOM_END_Z, z1: ROOM_END_Z },
      { x0: -HALF_WIDTH, x1: HALF_WIDTH, y0: CEILING, y1: CEILING + 2, z0: -ROOM_END_Z, z1: ROOM_END_Z },
      { x0: -20, x1: 20, y0: 0, y1: CEILING, z0: -20, z1: -ROOM_END_Z },
      { x0: -20, x1: 20, y0: 0, y1: CEILING, z0: ROOM_END_Z, z1: 20 },
    ];
    if (!windowBoxes) this.boundaries.push(
      { x0: -20, x1: -HALF_WIDTH, y0: 0, y1: CEILING, z0: -20, z1: 20 },
      { x0: HALF_WIDTH, x1: 20, y0: 0, y1: CEILING, z0: -20, z1: 20 },
    );
  }

  boxes(exclude?: Solid): Solid[] {
    return [...new Set([...this.solids, ...this.boundaries, ...(this.windowBoxes ?? []), ...this.dynamic.keys()])]
      .filter(b => b !== exclude && b.blocksToys !== false && b.enabled !== false);
  }

  add(item: PhysicsItem, measure: () => Vector3, shape: Entry['shape'], material: PhysicsMaterial) {
    if (this.disposed) throw new Error('Apartment physics is disposed');
    const p = item.position, q = item.rotation;
    const body = this.world.createRigidBody(RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(q)
      .setLinearDamping(material.drag).setAngularDamping(material.spinDamping).setCcdEnabled(true)
      .setCanSleep(true).setSleeping(item.sleeping));
    const entry: Entry = { item, body, colliders: [], half: new Vector3(), measure, shape, material,
      position: p.clone(), rotation: q.clone(), velocity: new Vector3(), angularVelocity: new Vector3(),
      before: p.clone(), incoming: new Vector3(), enabled: true, sleeping: item.sleeping, broken: false };
    this.items.set(item, entry); this.dynamic.set(item.collider, entry);
    this.updateShape(entry);
  }

  private updateShape(e: Entry) {
    const h = e.measure();
    if (e.half.equals(h) && e.colliders.length) return false;
    for (const collider of e.colliders) { this.byHandle.delete(collider.handle); this.world.removeCollider(collider, true); }
    e.half.copy(h); e.colliders = [];
    const shapes: ColliderDesc[] = [];
    if (e.shape === 'ball') shapes.push(ColliderDesc.ball(h.x));
    else if (e.shape === 'bowl') {
      // An open compound bowl, not a filled box: fruit can sit inside it.
      const thickness = Math.min(.008, h.y * .3), count = 12;
      shapes.push(ColliderDesc.cylinder(thickness, Math.min(h.x, h.z) * .88).setTranslation(0, -h.y + thickness, 0));
      for (let i = 0; i < count; i++) {
        const a = i * Math.PI * 2 / count;
        shapes.push(ColliderDesc.cuboid(Math.min(h.x, h.z) * Math.tan(Math.PI / count), h.y - thickness, thickness)
          .setTranslation(Math.sin(a) * (h.x - thickness), thickness, Math.cos(a) * (h.z - thickness))
          .setRotation(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a)));
      }
    } else shapes.push(ColliderDesc.cuboid(h.x, h.y, h.z));
    const hulls = shapes.length > 1 ? [ColliderDesc.compound(shapes.map(s => s.shape), shapes.map(s => s.translation), shapes.map(s => s.rotation))] : shapes;
    for (const desc of hulls) {
      const collider = this.world.createCollider(desc.setMass(e.material.mass / hulls.length)
        .setFriction(e.material.friction).setRestitution(e.material.bounce)
        .setRestitutionCombineRule(CoefficientCombineRule.Max)
        .setActiveEvents(ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(.01), e.body);
      e.colliders.push(collider); this.byHandle.set(collider.handle, { entry: e, box: e.item.collider });
    }
    return true;
  }

  /** Also called after reset/held-item changes, without advancing simulation. */
  sync() {
    if (this.disposed) return;
    for (const e of this.items.values()) {
      const shapeChanged = this.updateShape(e);
      const b = e.item;
      const moved = !e.position.equals(b.position) || !e.rotation.equals(b.rotation);
      const velocityChanged = !e.velocity.equals(b.velocity) || !e.angularVelocity.equals(b.angularVelocity);
      // Stored/held objects skip solver readback, but their interaction bounds
      // must still follow teleports, measured shapes and enabled-state changes.
      if (shapeChanged || moved || e.enabled !== b.physicsEnabled) b.updateCollider();
      if (e.enabled !== b.physicsEnabled) { e.body.setEnabled(b.physicsEnabled); e.enabled = b.physicsEnabled; }
      if (moved) { e.body.setTranslation(b.position, false); e.body.setRotation(b.rotation, false); }
      if (velocityChanged || moved) {
        e.body.setLinvel(b.velocity, false); e.body.setAngvel(b.angularVelocity, false);
      }
      if (e.enabled && (e.sleeping !== b.sleeping || velocityChanged || moved)) {
        if (b.sleeping && b.velocity.lengthSq() + b.angularVelocity.lengthSq() === 0) e.body.sleep();
        else e.body.wakeUp();
      }
      this.remember(e);
    }
    const current = this.staticSources;
    current.clear();
    for (const box of this.solids) current.add(box);
    for (const box of this.boundaries) current.add(box);
    for (const box of this.windowBoxes ?? []) current.add(box);
    for (const [box, old] of this.fixed) if (!current.has(box) || this.dynamic.has(box) || box.blocksToys === false) {
      this.byHandle.delete(old.collider.handle); this.world.removeCollider(old.collider, true); this.fixed.delete(box);
    }
    for (const box of current) {
      if (this.dynamic.has(box) || box.blocksToys === false) continue;
      let state = this.fixed.get(box);
      const hx = (box.x1 - box.x0) / 2, hy = (box.y1 - box.y0) / 2, hz = (box.z1 - box.z0) / 2;
      if (Math.min(hx, hy, hz) <= 0) continue;
      if (!state) {
        const desc = ColliderDesc.cuboid(hx, hy, hz).setFriction(.7).setRestitution(0)
          .setTranslation((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2, (box.z0 + box.z1) / 2)
          .setEnabled(box.enabled !== false);
        state = { collider: this.world.createCollider(desc), bounds: { ...box }, enabled: box.enabled !== false };
        this.fixed.set(box, state); this.byHandle.set(state.collider.handle, { box });
      } else {
        const old = state.bounds;
        if (old.x0 !== box.x0 || old.x1 !== box.x1 || old.y0 !== box.y0 || old.y1 !== box.y1 || old.z0 !== box.z0 || old.z1 !== box.z1) {
          if (old.x1 - old.x0 !== hx * 2 || old.y1 - old.y0 !== hy * 2 || old.z1 - old.z0 !== hz * 2)
            state.collider.setShape(new Cuboid(hx, hy, hz));
          state.collider.setTranslation({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: (box.z0 + box.z1) / 2 });
          Object.assign(old, box);
        }
        if (state.enabled !== (box.enabled !== false)) { state.enabled = box.enabled !== false; state.collider.setEnabled(state.enabled); }
      }
    }
    this.world.propagateModifiedBodyPositionsToColliders();
  }

  private remember(e: Entry) {
    e.position.copy(e.item.position); e.rotation.copy(e.item.rotation); e.velocity.copy(e.item.velocity);
    e.angularVelocity.copy(e.item.angularVelocity); e.sleeping = e.item.sleeping;
  }

  step(dt: number) {
    if (this.disposed) return;
    const elapsed = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, .1));
    for (const { item } of this.items.values()) item.beforePhysics(elapsed);
    this.sync(); this.accumulator += elapsed;
    while (this.accumulator + 1e-9 >= PHYSICS_DT) {
      for (const e of this.items.values()) { e.before.copy(e.item.position); e.incoming.copy(e.item.velocity); e.broken = false; }
      this.world.step(this.events);
      this.events.drainContactForceEvents(event => {
        const a = this.byHandle.get(event.collider1()), b = this.byHandle.get(event.collider2());
        if (!a || !b) return;
        // Deliver one incoming impact to both gameplay owners. Rapier alone
        // transfers momentum; listeners only handle effects such as spilled water.
        const first = a.entry, second = b.entry;
        const source = first && (!second || first.incoming.lengthSq() >= second.incoming.lengthSq()) ? first : second;
        if (!source) return;
        const target = source === first ? b : a;
        if (!target.box.windowId && !source.item.onImpact && !target.entry?.item.onImpact) return;
        const normal = new Vector3().copy(event.maxForceDirection());
        const towardSource = source.before.clone().sub(target.entry?.before ?? new Vector3(
          (target.box.x0 + target.box.x1) / 2, (target.box.y0 + target.box.y1) / 2, (target.box.z0 + target.box.z1) / 2));
        if (normal.dot(towardSource) < 0) normal.negate();
        const point = source.before.clone();
        // CCD can consume a contact within the step: its force event remains,
        // even when no solver contact is left in the final manifold.
        this.world.contactPair(this.world.getCollider(event.collider1()), this.world.getCollider(event.collider2()), (manifold, flipped) => {
          if (!manifold.numSolverContacts()) return;
          normal.copy(manifold.normal());
          if ((source === first) !== flipped) normal.negate();
          point.set(0, 0, 0);
          for (let i = 0; i < manifold.numSolverContacts(); i++) point.add(manifold.solverContactPoint(i)!);
          point.multiplyScalar(1 / manifold.numSolverContacts());
        });
        if (target.box.windowId) {
          const glass = target.box;
          const sign = source.before.x < (glass.x0 + glass.x1) / 2 ? -1 : 1;
          normal.set(sign, 0, 0);
          point.set(sign < 0 ? glass.x0 : glass.x1, Math.max(glass.y0, Math.min(glass.y1, point.y)),
            Math.max(glass.z0, Math.min(glass.z1, point.z)));
          if (glass.enabled !== false && source.incoming.dot(normal) < 0 &&
            source.item.windowImpact(glass, source.incoming, normal, point)) source.broken = true;
        }
        if (source.item.absorbImpact?.(target.box)) source.absorb = normal.clone();
        const contact: PhysicsContact = { source: source.item, other: target.entry?.item, box: target.box, point, normal,
          velocity: source.incoming.clone(), impulse: event.totalForceMagnitude() * PHYSICS_DT };
        source.item.onImpact?.(contact); target.entry?.item.onImpact?.(contact);
      });
      for (const e of this.items.values()) {
        if (!e.enabled) continue;
        const b = e.item, sleeping = e.body.isSleeping();
        // Preserve exact authored positions for never-disturbed sleeping props.
        if (b.sleeping && sleeping) continue;
        e.body.translation(b.position); e.body.rotation(b.rotation);
        e.body.linvel(b.velocity); e.body.angvel(b.angularVelocity);
        b.sleeping = sleeping;
        if (e.broken) { b.velocity.copy(e.incoming).multiplyScalar(.75); e.body.setLinvel(b.velocity, true); }
        if (e.absorb) {
          // The steak's intentional stop-and-drop rule on intact glass.
          b.velocity.addScaledVector(e.absorb, -b.velocity.dot(e.absorb));
          b.angularVelocity.multiplyScalar(.25);
          e.body.setLinvel(b.velocity, true); e.body.setAngvel(b.angularVelocity, true); e.absorb = undefined;
        }
        b.afterPhysics(e.before); this.remember(e);
        if (!b.physicsEnabled) { e.body.setEnabled(false); e.enabled = false; }
      }
      // Disable broken panes before the next substep, after leaving contact callbacks.
      for (const [box, state] of this.fixed) if (box.enabled === false && state.enabled) { state.collider.setEnabled(false); state.enabled = false; }
      this.accumulator -= PHYSICS_DT;
    }
  }

  reset() {
    if (this.disposed) return;
    const relocated = [...this.items.values()].filter(e => !e.position.equals(e.item.position) ||
      !e.rotation.equals(e.item.rotation) || e.enabled !== e.item.physicsEnabled);
    this.accumulator = 0; this.events.clear(); this.sync();
    // Teleported bodies must enter the active broad phase once at their new
    // location. Otherwise an old sleeping contact island can miss the floor.
    // Unchanged authored props remain asleep; the world and body handles survive.
    for (const e of relocated) if (e.enabled) e.body.wakeUp();
  }
  get bodyCount() { return this.items.size; }
  /** Idempotent; room retention/reset does not free or recreate the WASM world. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.events.free(); this.world.free();
    this.items.clear(); this.dynamic.clear(); this.byHandle.clear(); this.fixed.clear(); this.staticSources.clear();
  }
}
