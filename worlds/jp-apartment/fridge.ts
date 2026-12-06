import * as THREE from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import type { Studio } from './studio';
import type { Solid } from './navigation';
import { INTERACTION_REACH, interactionRayReach, surfaceInteraction } from './interactions';

/** Fitted refrigerator with a real cavity, shelves and a hinged front leaf. */
export function mountFridge(ctx: WorldContext, s: Studio) {
  const firstSolid = s.nav.collisionBoxes.length;
  const fridgeX = 4.74, fridgeZ = 2.04;
  const root = new THREE.Group(); root.name = 'Opening refrigerator';
  root.position.set(fridgeX, 0, fridgeZ); root.rotation.y = -Math.PI / 2; s.root.add(root);
  const white = s.material(new THREE.MeshStandardMaterial({ color: '#dedbcf', roughness: .59 }));
  const liner = s.material(new THREE.MeshStandardMaterial({ color: '#d9e0d9', roughness: .48 }));
  const dark = s.material(new THREE.MeshStandardMaterial({ color: '#434a46', roughness: .7 }));
  const steel = s.material(new THREE.MeshStandardMaterial({ color: '#92958f', roughness: .35, metalness: .65 }));
  const cube = s.geometry(new THREE.BoxGeometry());
  const box = (parent: THREE.Group, x: number, y: number, z: number, w: number, h: number, d: number, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(cube, mat); mesh.position.set(x, y, z); mesh.scale.set(w, h, d); parent.add(mesh); return mesh;
  };
  const body = (x: number, y: number, z: number, w: number, h: number, d: number) => {
    box(root, x, y, z, w, h, d, white);
    s.nav.add(fridgeX - z, y, fridgeZ + x, d, h, w);
  };
  body(-.3275, .965, 0, .045, 1.85, .76); body(.3275, .965, 0, .045, 1.85, .76);
  body(0, .965, -.355, .61, 1.85, .05); body(0, .08, 0, .61, .1, .76); body(0, 1.865, 0, .61, .05, .76);
  box(root, 0, .96, -.32, .6, 1.68, .018, liner);
  for (const y of [.43, .87, 1.3]) {
    box(root, 0, y, .015, .605, .025, .61, liner);
    s.nav.add(fridgeX - .015, y, fridgeZ, .61, .025, .605);
    box(root, 0, y + .005, .322, .607, .035, .025, steel);
  }
  box(root, 0, .22, -.01, .56, .22, .54, liner);
  const hinge = new THREE.Group(); hinge.name = 'Refrigerator door'; hinge.position.set(-.35, 0, .395); root.add(hinge);
  box(hinge, .35, .975, 0, .7, 1.83, .065, white);
  box(hinge, .35, .975, -.044, .61, 1.68, .027, liner);
  box(hinge, .35, 1.36, .036, .66, .018, .01, dark);
  for (const y of [.91, 1.58]) box(hinge, .61, y, .065, .03, .26, .045, steel);
  const doorBox: Solid = s.nav.add(fridgeX - .395, .975, fridgeZ, .08, 1.83, .7);
  const doorBounds = new THREE.Box3(), ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), target = new THREE.Vector3();
  const lamp = new THREE.PointLight('#e9f2e5', 0, 1.6, 2); lamp.position.set(0, 1.7, -.15); root.add(lamp);
  let opened = false, angle = 0, hint: HTMLButtonElement | undefined;
  // The leaf's actual meshes follow the hinge, including the visible inside face.
  // Ignore only its broad physics hull; refrigerator walls still occlude the leaf.
  const interaction = surfaceInteraction(hinge, s.nav.collisionBoxes, [doorBox], () => { opened = !opened; });
  interaction.hint = () => `${opened ? 'Close' : 'Open'} fridge: click / tap${ctx.player?.flying ? '' : ' · E'}`;
  const cabinet = surfaceInteraction(root, s.nav.collisionBoxes, s.nav.collisionBoxes.slice(firstSolid), interaction.activate);
  const aimed = () => {
    const player = ctx.player;
    if (!player?.inputEnabled) return false;
    ray.setFromCamera(ndc.set(0, 0), player.camera);
    const distance = cabinet.hit(ray.ray, interactionRayReach(player.camera.position, player.position));
    if (distance === undefined) return false;
    ray.ray.at(distance, target);
    return Math.hypot(target.x - player.position.x, target.z - player.position.z) <= INTERACTION_REACH && cabinet.reachable!(player.position, target);
  };
  const toggle = () => { if (aimed()) opened = !opened; };
  const syncDoor = () => {
    hinge.rotation.y = angle; root.updateMatrixWorld(true);
    doorBounds.setFromObject(hinge);
    Object.assign(doorBox, { x0: doorBounds.min.x, x1: doorBounds.max.x, y0: doorBounds.min.y, y1: doorBounds.max.y, z0: doorBounds.min.z, z1: doorBounds.max.z });
    s.nav.changed();
    lamp.intensity = Math.max(0, -angle) * 1.4;
    root.userData.fridge = { opened, angle };
  };
  ctx.onInteract?.(() => {
    if (ctx.player?.flying || !aimed()) return false;
    opened = !opened; return true;
  });
  ctx.onActivate(() => {
    const abort = new AbortController();
    hint = document.createElement('button'); hint.dataset.fridgeHint = '';
    hint.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);z-index:40;border:1px solid #dce7e455;border-radius:18px;padding:10px 16px;background:#18222ce8;color:white;font:14px system-ui';
    hint.addEventListener('click', toggle, { signal: abort.signal }); document.getElementById('room-hud')?.append(hint);
    return () => { abort.abort(); hint?.remove(); hint = undefined; };
  });
  ctx.onUpdate(dt => {
    const next = THREE.MathUtils.damp(angle, opened ? -1.85 : 0, 7, Math.min(dt, .1));
    if (Math.abs(next - angle) > .00001) {
      angle = next; syncDoor();
    }
    lamp.intensity = Math.max(0, -angle) * 1.4;
    root.userData.fridge = { opened, angle };
    if (hint) {
      hint.hidden = !aimed();
      const message = `${opened ? 'Close' : 'Open'} fridge${ctx.player?.flying ? ': tap' : ' · E'}`;
      if (hint.textContent !== message) hint.textContent = message;
    }
  });
  return { interaction, get open() { return -angle > 1.1; }, steakPosition: new THREE.Vector3(fridgeX - .05, .93, fridgeZ),
    reset() { opened = false; angle = 0; syncDoor(); } };
}
