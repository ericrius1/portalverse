import * as THREE from 'three/webgpu';
import type { WorldContext } from '@portalverse/core/types';
import { disposeObject, loadGLB } from '@portalverse/core/rooms/kit';
import { FetchBall, BALL_RADIUS } from './ballPhysics';
import type { Studio } from './studio';
import type { ApartmentWindows } from './windows';
import type { mountFridge } from './fridge';
import { BallInput } from './ballInput';
import { mountHouseholdProps } from './props';
import { WATER_BOWL } from './navigation';
import type { ApartmentInteraction } from './interactions';
import { mountWaterBowl } from './waterBowl';
import { ApartmentPhysics, PHYSICS_DT } from './physics';
import { PlacementPreview } from './placementPreview';
import { FRIDGE_FOOD_NAMES } from './fridgeContents';
import boneUrl from './assets/toys/bone.glb?url';
import steakUrl from './assets/toys/steak.glb?url';

export type FetchToy = { ball: FetchBall; mesh: THREE.Object3D };

export async function mountFetchToys(ctx: WorldContext, studio: Studio, windows: ApartmentWindows, fridge: ReturnType<typeof mountFridge>, interactions: readonly ApartmentInteraction[] = []) {
  const physics = new ApartmentPhysics(studio.nav.collisionBoxes, windows.boxes);
  ctx.onDispose(() => physics.dispose());
  const household = mountHouseholdProps(ctx, studio, windows, physics), { props } = household;
  const refrigerated = props.filter(prop => FRIDGE_FOOD_NAMES.includes(prop.root.name));
  for (const prop of refrigerated) prop.body.available = false;
  const water = mountWaterBowl(ctx, studio, props);
  const ball = new FetchBall(studio.nav.collisionBoxes, 'ball', windows, physics);
  const mesh = new THREE.Mesh(
    studio.geometry(new THREE.SphereGeometry(BALL_RADIUS, 32, 24)),
    studio.material(new THREE.MeshStandardMaterial({ color: '#d8242f', roughness: 0.64 })),
  );
  mesh.name = 'Red fetch ball';
  const toys: FetchToy[] = [{ ball, mesh }];
  for (const [kind, url] of [['bone', boneUrl], ['steak', steakUrl]] as const) {
    const gltf = await loadGLB(url);
    ctx.onDispose(() => disposeObject(gltf.scene));
    const model = gltf.scene;
    if (kind === 'bone') model.rotation.x = Math.PI / 2;
    const bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
    model.scale.multiplyScalar((kind === 'bone' ? .32 : .29) / Math.max(size.x, size.y, size.z));
    bounds.setFromObject(model); model.position.sub(bounds.getCenter(new THREE.Vector3()));
    const toyMesh = new THREE.Group(); toyMesh.name = kind === 'bone' ? 'Fetch bone' : 'Fridge steak'; toyMesh.add(model);
    const toy = new FetchBall(studio.nav.collisionBoxes, kind, windows, physics);
    bounds.getSize(toy.visualHalf).multiplyScalar(.5);
    if (kind === 'steak') { toy.position.copy(fridge.steakPosition); toy.stored = true; toy.available = false; }
    else toy.position.set(WATER_BOWL.x + .18, toy.visualHalf.y, WATER_BOWL.z + .44);
    toys.push({ ball: toy, mesh: toyMesh });
  }
  const shadows = toys.map(({ mesh, ball }) => {
    mesh.position.copy(ball.position); studio.root.add(mesh);
    const raycaster = new THREE.Raycaster();
    ball.surfaceHit = ray => {
      mesh.updateWorldMatrix(true, true); raycaster.ray.copy(ray);
      return raycaster.intersectObject(mesh, true)[0]?.distance;
    };
    const shadow = studio.dogShadow(); shadow.name = `${ball.kind} shadow`; return shadow;
  });
  const initial = toys.map(({ ball }) => ({ position: ball.position.clone(), rotation: ball.rotation.clone(), stored: ball.stored }));
  // Pay first-step solver setup during the awaited room mount/loading gate.
  physics.step(PHYSICS_DT); household.update(0);
  const input = new BallInput([...toys.map(t => t.ball), ...props.map(p => p.body)], ctx.renderer.domElement, () => ctx.player, interactions);
  const guide = new PlacementPreview([...toys.map(t => ({ item: t.ball, object: t.mesh })), ...props.map(p => ({ item: p.body, object: p.root }))]);
  studio.root.add(guide.root, guide.warmup); ctx.precompile?.(guide.warmup);
  ctx.onDispose(() => guide.dispose());
  const forward = new THREE.Vector3(), right = new THREE.Vector3(), origin = new THREE.Vector3(), desired = new THREE.Vector3();
  let reticle: HTMLDivElement | undefined, hint: HTMLDivElement | undefined, placeButton: HTMLButtonElement | undefined;

  ctx.onActivate(() => {
    const detachInput = input.attach();
    reticle = document.createElement('div');
    reticle.dataset.apartmentReticle = '';
    reticle.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:7px;height:7px;border:1.5px solid white;border-radius:50%;box-shadow:0 0 3px #0008;pointer-events:none;z-index:30';
    reticle.setAttribute('aria-hidden', 'true');
    hint = document.createElement('div'); hint.dataset.fetchHint = ''; hint.setAttribute('role', 'status');
    hint.style.cssText = 'position:fixed;left:50%;top:calc(50% + 24px);transform:translateX(-50%);padding:6px 11px;border-radius:16px;background:#1c2326bb;color:white;font:13px system-ui;pointer-events:none;z-index:30;max-width:80vw;width:max-content;text-align:center';
    document.getElementById('room-hud')?.append(reticle, hint);
    placeButton = document.createElement('button'); placeButton.dataset.apartmentPlace = '';
    placeButton.className = 'mobile-pill-btn'; placeButton.textContent = 'Drop / place';
    placeButton.style.cssText = 'min-height:44px;touch-action:manipulation';
    placeButton.addEventListener('click', () => { if (ctx.player?.inputEnabled && input.held) input.placeMode = !input.placeMode; });
    document.querySelector('.mobile-actions')?.prepend(placeButton);
    return () => {
      detachInput(); reticle?.remove(); hint?.remove(); reticle = hint = undefined;
      placeButton?.remove(); placeButton = undefined; guide.show();
      for (const toy of toys) if (toy.ball.carrier === 'player') toy.ball.drop();
    };
  });

  const update = (dt: number) => {
    physics.step(dt);
    household.update(dt);
    const p = ctx.player;
    for (const prop of refrigerated) prop.body.available = prop.body.moved || fridge.open;
    for (const [i, { ball, mesh }] of toys.entries()) {
      if (ball.stored) ball.available = fridge.open;
      if (ball.carrier === 'player' && p) {
        p.camera.getWorldDirection(forward);
        right.set(1, 0, 0).applyQuaternion(p.camera.quaternion);
        origin.copy(p.position).y += 1.32;
        desired.copy(origin).addScaledVector(forward, .55).addScaledVector(right, .24);
        if (ball.kind !== 'ball') ball.rotation.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(forward.x, forward.z));
        ball.placeHeld(origin, desired);
      }
      mesh.visible = !ball.consumed && !ball.lost;
      mesh.position.copy(ball.position);
      if (ball.carrier !== 'dog') mesh.quaternion.copy(ball.rotation);
      const shadow = shadows[i];
      shadow.visible = mesh.visible && !ball.carrier && !ball.stored && !ball.escapedThrough && ball.position.y < 2;
      shadow.position.set(ball.position.x, .024, ball.position.z); shadow.scale.setScalar(.22 + ball.position.y * .13);
      mesh.userData.fetch = { kind: ball.kind, carrier: ball.carrier, requested: ball.fetchRequested, throwId: ball.throwId, velocity: ball.velocity.toArray(), stored: ball.stored, available: ball.available, consumed: ball.consumed, doneness: ball.doneness, escapedThrough: ball.escapedThrough?.id };
    }
    water.update();
    const target = input.aimed(), held = input.held;
    const pose = input.placementAt(), fixtureHint = input.interactionHint(target);
    const touch = document.body.classList.contains('touch-ui-active');
    guide.show(held, pose && (!touch || input.placeMode) ? pose : undefined);
    if (placeButton) {
      placeButton.hidden = !p?.inputEnabled || !held;
      placeButton.setAttribute('aria-pressed', String(input.placeMode));
      placeButton.textContent = input.placeMode ? 'Cancel placement' : 'Drop / place';
    }
    if (reticle && hint) {
      reticle.hidden = !p?.inputEnabled;
      reticle.style.background = target || held ? '#e42b37' : 'transparent';
      hint.hidden = !p?.inputEnabled || (!target && !held && !fixtureHint);
      const heldHint = touch ? (input.placeMode ? 'Tap a surface to place · Tap open space to drop' : `Throw ${held?.kind}: tap · Use Drop / place to set it down`) :
        `Throw ${held?.kind}: left-click · ${pose ? 'Place' : 'Drop'}: right-click`;
      const message = input.placeMode && held ? heldHint : fixtureHint ? `${fixtureHint}${held ? ` · ${touch ? 'Drop / place to set down' : 'Place / drop: right-click'}` : ''}` :
        held ? heldHint : `Pick up ${target?.kind ?? 'toy'}: click / tap`;
      if (hint.textContent !== message) hint.textContent = message;
    }
  };
  ctx.onUpdate(update);
  return { toys, water: water.state, physics, reset() {
    household.reset();
    toys.forEach(({ ball, mesh }, i) => {
      const spawn = initial[i]; ball.reset(spawn.position, spawn.rotation, spawn.stored);
      mesh.quaternion.copy(spawn.rotation);
    });
    physics.reset(); water.reset(); input.placeMode = false; update(0);
  } };
}
