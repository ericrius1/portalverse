import * as THREE from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import type { Studio } from './studio';
import type { ToyWorld } from './ballPhysics';
import { householdGlass } from './propGlass';
import { HouseholdProp } from './propPhysics';
import { isPropKind } from './propMaterials';
import { sweepProp } from './propCollision';
import { ApartmentPhysics } from './physics';

type RenderPart = { batch: THREE.InstancedMesh; index: number; local: THREE.Matrix4 };
export type LooseProp = { body: HouseholdProp; root: THREE.Group; parts: RenderPart[]; renderLost?: boolean };

/** Measure in the prop's own axes, preserving all original world-space placement. */
export function registerProps(studio: Studio, world?: ReturnType<typeof householdGlass>, physics = new ApartmentPhysics(studio.nav.collisionBoxes, world?.boxes)): LooseProp[] {
  const tagged: THREE.Object3D[] = [];
  studio.root.traverse(object => {
    if (!isPropKind(object.userData.apartmentPickup)) return;
    for (let p = object.parent; p && p !== studio.root; p = p.parent) if (isPropKind(p.userData.apartmentPickup)) return;
    tagged.push(object);
  });
  studio.root.updateMatrixWorld(true);
  const props = tagged.map(object => {
    const rotation = object.getWorldQuaternion(new THREE.Quaternion());
    // Procedural groups were built in world coordinates; the first primitive supplies their axes.
    if (rotation.angleTo(new THREE.Quaternion()) < 1e-6) {
      const first = object.children.find(child => child instanceof THREE.Mesh);
      if (first) first.getWorldQuaternion(rotation);
    }
    const inverse = new THREE.Matrix4().makeRotationFromQuaternion(rotation.clone().invert());
    const bounds = new THREE.Box3(), point = new THREE.Vector3();
    object.traverse(child => {
      if (!(child instanceof THREE.Mesh) || child.userData.apartmentCollision === false) return;
      child.geometry.computeBoundingBox();
      const b = child.geometry.boundingBox!;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        point.set(x, y, z).applyMatrix4(child.matrixWorld).applyMatrix4(inverse); bounds.expandByPoint(point);
      }
    });
    if (bounds.isEmpty()) {
      // Custom tagged groups without collider-part metadata use their complete visible bounds.
      bounds.setFromObject(object).applyMatrix4(inverse);
    }
    const center = bounds.getCenter(new THREE.Vector3()).applyQuaternion(rotation);
    const box = studio.nav.add(center.x, center.y, center.z, 1, 1, 1);
    const body = new HouseholdProp(object.userData.apartmentPickup, center, bounds.getSize(new THREE.Vector3()).multiplyScalar(.5), studio.nav.collisionBoxes, world, box, physics);
    body.rotation.copy(rotation); body.updateCollider();
    const root = new THREE.Group(); root.name = object.name || `Loose ${body.kind}`;
    root.position.copy(center); root.quaternion.copy(rotation);
    root.userData.apartmentPickup = body.kind;
    Object.defineProperty(root.userData, 'propPhysics', { value: body });
    studio.root.add(root); root.updateMatrixWorld(true); root.attach(object);
    const raycaster = new THREE.Raycaster();
    body.surfaceHit = ray => {
      raycaster.ray.copy(ray);
      return raycaster.intersectObject(root, true)[0]?.distance;
    };
    return { body, root, parts: [] };
  });
  const peers = new Map(props.map(p => [p.body.collider, p.body]));
  for (const { body } of props) body.peers = peers;
  return props;
}

/** One draw per shared geometry/material, including moved objects. No per-prop clones. */
export function instanceProps(studio: Studio, props: LooseProp[]) {
  const batches = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.Material | THREE.Material[]; parts: { prop: LooseProp; mesh: THREE.Mesh; local: THREE.Matrix4 }[] }>();
  for (const prop of props) {
    prop.root.updateMatrixWorld(true);
    const inverse = prop.root.matrixWorld.clone().invert();
    prop.root.traverse(child => {
      if (!(child instanceof THREE.Mesh)) return;
      const materials = Array.isArray(child.material) ? child.material.map(m => m.uuid).join(':') : child.material.uuid;
      const key = child.geometry.uuid + materials;
      let batch = batches.get(key);
      if (!batch) { batch = { geo: child.geometry, mat: child.material, parts: [] }; batches.set(key, batch); }
      batch.parts.push({ prop, mesh: child, local: inverse.clone().multiply(child.matrixWorld) });
    });
  }
  for (const source of batches.values()) {
    const batch = new THREE.InstancedMesh(source.geo, source.mat, source.parts.length);
    batch.name = 'Moving household instances'; batch.userData.apartmentPickup = 'instance-batch';
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage); batch.frustumCulled = false;
    studio.root.add(batch);
    source.parts.forEach(({ prop, mesh, local }, index) => {
      prop.parts.push({ batch, index, local }); mesh.visible = false;
      batch.setMatrixAt(index, prop.root.matrixWorld.clone().multiply(local));
      batch.setColorAt(index, new THREE.Color(mesh.userData.apartmentColor ?? '#ffffff'));
    });
    batch.instanceMatrix.needsUpdate = true;
  }
}

export function mountHouseholdProps(ctx: WorldContext, studio: Studio, windows: ToyWorld, sharedPhysics?: ApartmentPhysics) {
  const physics = sharedPhysics ?? new ApartmentPhysics(studio.nav.collisionBoxes, windows.boxes);
  const props = registerProps(studio, householdGlass(windows), physics);
  const initial = props.map(({ body }) => ({ position: body.position.clone(), rotation: body.rotation.clone() }));
  instanceProps(studio, props);
  const shadowTemplate = studio.dogShadow(); studio.root.remove(shadowTemplate);
  const shadows = new THREE.InstancedMesh(shadowTemplate.geometry, shadowTemplate.material, props.length);
  shadows.name = 'Moving prop contact shadows'; shadows.userData.apartmentPickup = 'contact-shadows';
  shadows.frustumCulled = false; shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage); studio.root.add(shadows);
  const forward = new THREE.Vector3(), right = new THREE.Vector3(), origin = new THREE.Vector3(), desired = new THREE.Vector3();
  const matrix = new THREE.Matrix4(), shadow = new THREE.Object3D(), down = new THREE.Vector3(0, -.035, 0);
  shadow.rotation.x = -Math.PI / 2;
  let supportClock = .2, firstFrame = true, navDirty = false, supportRevision = -1;
  const update = (dt: number) => {
    supportClock += dt;
    const revision = studio.nav.version;
    const checkSupports = supportClock > .15 && (navDirty || revision !== supportRevision);
    let shadowsDirty = false;
    for (const [index, prop] of props.entries()) {
      const { body, root } = prop;
      // Removing a book from a stack wakes the books that were resting on it.
      if (checkSupports && !body.moved && body.sleeping && body.support) {
        if (body.support.enabled === false || (!sweepProp(body.position, down, body.half, body.rotation, [body.support]) &&
          !(body.kind === 'fruit' && !body.moved && body.position.x > body.support.x0 && body.position.x < body.support.x1 &&
            body.position.z > body.support.z0 && body.position.z < body.support.z1 && body.position.y < body.support.y1))) body.wake();
      }
      if (firstFrame && !body.support) {
        body.support = sweepProp(body.position, down, body.half, body.rotation, body.boxes)?.box;
        // The decorative fruit starts nestled inside its open bowl, not on its convex hull.
        if (body.kind === 'fruit') body.support ??= props.find(p => p.body.kind === 'bowl' &&
          body.position.x > p.body.collider.x0 && body.position.x < p.body.collider.x1 &&
          body.position.z > p.body.collider.z0 && body.position.z < p.body.collider.z1 &&
          body.position.y > p.body.collider.y0 && body.position.y < p.body.collider.y1)?.body.collider;
      }
      const p = ctx.player;
      if (body.carrier === 'player' && p) {
        p.camera.getWorldDirection(forward); right.set(1, 0, 0).applyQuaternion(p.camera.quaternion);
        origin.copy(p.position).y += 1.32;
        desired.copy(origin).addScaledVector(forward, .55 + Math.min(.15, body.radius * .25)).addScaledVector(right, .24);
        body.placeHeld(origin, desired);
      }
      const active = !root.position.equals(body.position) || !root.quaternion.equals(body.rotation) || (prop.renderLost ?? false) !== body.lost || !!body.carrier;
      if (!firstFrame && !active) continue;
      navDirty ||= active;
      root.position.copy(body.position); root.quaternion.copy(body.rotation); root.updateMatrixWorld(true);
      prop.renderLost = body.lost;
      if (firstFrame || active) {
        for (const part of prop.parts) {
          matrix.multiplyMatrices(root.matrixWorld, part.local);
          if (body.lost) matrix.scale(new THREE.Vector3(0, 0, 0));
          part.batch.setMatrixAt(part.index, matrix); part.batch.instanceMatrix.needsUpdate = true;
        }
      }
      const floor = body.boxes.filter(box => box.enabled !== false && box.y1 <= body.position.y - body.extents.y + .02 &&
        body.position.x >= box.x0 && body.position.x <= box.x1 && body.position.z >= box.z0 && body.position.z <= box.z1)
        .reduce((top, box) => Math.max(top, box.y1), -Infinity);
      const height = body.position.y - body.extents.y - floor;
      shadow.position.set(body.position.x, floor + .001, body.position.z);
      const scale = !body.carrier && !body.lost && Number.isFinite(floor) && height < .8 ? 1 : 0;
      shadow.scale.set((body.extents.x * 2.5 + .05) * scale, (body.extents.z * 2.5 + .05) * scale, scale);
      if (!Number.isFinite(floor)) shadow.position.y = 0;
      shadow.updateMatrix(); shadows.setMatrixAt(index, shadow.matrix);
      shadowsDirty = true;
    }
    if (supportClock > .15) {
      if (checkSupports) supportRevision = revision;
      if (navDirty) studio.nav.changed();
      navDirty = false; supportClock = 0;
    }
    firstFrame = false;
    if (shadowsDirty) shadows.instanceMatrix.needsUpdate = true;
  };
  update(0);
  if (!sharedPhysics) {
    ctx.onUpdate(dt => { physics.step(dt); update(dt); });
    ctx.onDispose?.(() => physics.dispose());
  }
  ctx.onActivate(() => () => { for (const { body } of props) if (body.carrier) body.drop(); });
  return { props, update, reset() {
    // Restore every collider before recomputing stack supports and instance matrices.
    props.forEach(({ body }, i) => body.reset(initial[i].position, initial[i].rotation));
    if (!sharedPhysics) physics.reset();
    firstFrame = true; supportClock = .2; navDirty = true;
    update(0); studio.nav.changed();
  } };
}
