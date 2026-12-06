import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { WorldContext } from '@portalverse/core/types';
import { groundModel } from '@portalverse/core/rooms/kit';
import { ApartmentNavigation } from './navigation';
import { ShibaBehavior } from './shibaBehavior';
import type { FetchToy } from './ball';
import type { DrinkingWater } from './waterBowl';
import { mountDogJumpControls } from './dogJumpControls';
import { inPlaceJump } from './shibaJumpAnimation';

/**
 * Average face normals across coincident vertices so the low-poly shiba shades
 * smoothly across split faces and fur-colour seams, and remove the metallic sheen.
 */
function smoothShiba(shiba: THREE.Object3D): void {
  const meshes: THREE.Mesh[] = [];
  shiba.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false;
    meshes.push(mesh);
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
      const isEye = mat.name.startsWith('Eyes_');
      mat.flatShading = false;
      mat.metalness = 0;
      mat.roughness = isEye ? 0.45 : 0.92;
      mat.envMapIntensity = isEye ? 0.35 : 0.2;
      mat.needsUpdate = true;
    }
  });

  // Shiba raw vertices are ~0.01-0.04 units before the 100x parent scale, so quantize at 1e-6.
  const accum = new Map<string, [number, number, number]>();
  const keyOf = (x: number, y: number, z: number) => `${Math.round(x * 1e6)},${Math.round(y * 1e6)},${Math.round(z * 1e6)}`;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const face = new THREE.Vector3();

  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    const idx = mesh.geometry.getIndex();
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3;
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(pos, i0);
      b.fromBufferAttribute(pos, i1);
      c.fromBufferAttribute(pos, i2);
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      face.crossVectors(ab, ac);
      for (const v of [a, b, c]) {
        const key = keyOf(v.x, v.y, v.z);
        const sum = accum.get(key);
        if (sum) {
          sum[0] += face.x;
          sum[1] += face.y;
          sum[2] += face.z;
        } else {
          accum.set(key, [face.x, face.y, face.z]);
        }
      }
    }
  }

  for (const sum of accum.values()) {
    const len = Math.hypot(sum[0], sum[1], sum[2]);
    if (len > 1e-12) {
      sum[0] /= len;
      sum[1] /= len;
      sum[2] /= len;
    }
  }

  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos) continue;
    let norm = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    if (!norm || norm.count !== pos.count) {
      norm = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      mesh.geometry.setAttribute('normal', norm);
    }
    for (let i = 0; i < pos.count; i++) {
      const sum = accum.get(keyOf(pos.getX(i), pos.getY(i), pos.getZ(i)));
      if (sum) norm.setXYZ(i, sum[0], sum[1], sum[2]);
    }
    norm.needsUpdate = true;
  }
}

export function welcomeShiba(
  ctx: WorldContext,
  root: THREE.Group,
  gltf: GLTF,
  nav: ApartmentNavigation,
  shadow: THREE.Mesh,
  toys: readonly FetchToy[],
  water: DrinkingWater,
) {
  const shiba = gltf.scene;
  smoothShiba(shiba);
  const mixer = new THREE.AnimationMixer(shiba);
  const clips = new Map(gltf.animations.map((clip) => [clip.name, mixer.clipAction(clip)]));
  const jumpClip = gltf.animations.find(clip => clip.name === 'Gallop_Jump');
  if (jumpClip) {
    const groundedJump = inPlaceJump(jumpClip, shiba);
    clips.set(groundedJump.name, mixer.clipAction(groundedJump));
  }
  const greeting = clips.get('Jump_ToIdle');
  greeting?.setLoop(THREE.LoopOnce, 1);
  for (const name of ['Gallop_Jump', 'Gallop_Jump_InPlace']) {
    const leap = clips.get(name);
    leap?.setLoop(THREE.LoopOnce, 1);
    if (leap) leap.clampWhenFinished = true;
  }
  let playing = 'Idle_2_HeadLow';
  clips.get(playing)?.play();
  mixer.update(0);
  const size = new THREE.Box3().setFromObject(shiba, true).getSize(new THREE.Vector3());
  shiba.scale.multiplyScalar(0.58 / size.y);
  const dog = groundModel(shiba, true);
  dog.name = 'Apartment Shiba';
  root.add(dog);
  const brain = new ShibaBehavior(nav, toys.map(toy => toy.ball), water, mountDogJumpControls(ctx));
  const muzzle = shiba.getObjectByName('Head_end');
  const neck = shiba.getObjectByName('Neck1');
  const head = shiba.getObjectByName('Head');
  const worldUp = new THREE.Vector3(0, 1, 0), localUp = new THREE.Vector3(), parentRotation = new THREE.Quaternion();
  const forward = new THREE.Vector3(), mouth = new THREE.Vector3();
  const update = (dt: number, time: number) => {
    const p = ctx.player;
    if (p) p.camera.getWorldDirection(forward).setY(0).normalize();
    brain.update(dt, p ? { position: p.position, forward } : null);
    dog.visible = brain.visible;
    dog.position.copy(brain.position);
    dog.rotation.y = brain.heading;
    // The head-low idle is the relaxed pose. Eating has the deeper, grounded
    // neck reach needed to actually touch a floor toy or the surface of the water.
    const animation = ['pickup', 'offer', 'drink', 'eat'].includes(brain.mode) ? 'Eating'
      : brain.mode === 'windowJump' && brain.jumpStyle === 'realistic' ? 'Gallop_Jump_InPlace' : brain.animation;
    if (playing !== animation && clips.has(animation)) {
      clips.get(playing)?.fadeOut(0.22);
      clips.get(animation)!.reset().fadeIn(0.22).play();
      playing = animation;
    }
    const gaitSpeed = playing === 'Gallop' ? 2.6 : playing === 'Walk' ? 1.15 : 0;
    clips.get(playing)?.setEffectiveTimeScale(gaitSpeed ? Math.max(.35, Math.min(1.25, brain.locomotionSpeed / gaitSpeed)) : 1);
    mixer.update(Math.min(dt, 0.09));
    // The lowered-head clip supplies the reach; a small nod makes the water sip readable.
    if (['drink', 'eat'].includes(brain.mode) && neck) neck.rotation.x += Math.sin(time * 9) * 0.025;
    if (head?.parent && brain.headShake) {
      // Bone-local Y points along the muzzle in this rig. Convert world-up to
      // the parent's frame so the gesture reads as a left/right head shake.
      head.parent.getWorldQuaternion(parentRotation);
      localUp.copy(worldUp).applyQuaternion(parentRotation.invert());
      head.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(localUp, brain.headShake));
    }
    dog.updateMatrixWorld(true);
    if (muzzle) muzzle.getWorldPosition(mouth);
    else mouth.copy(dog.position).add(new THREE.Vector3(Math.sin(brain.heading) * 0.34, 0.28, Math.cos(brain.heading) * 0.34));
    mouth.y -= 0.027;
    for (const { ball, mesh } of toys) if (ball.carrier === 'dog') {
      ball.position.copy(mouth);
      if (ball.kind === 'ball') {
        // Keep the red ball just beyond the muzzle instead of enveloping the snout.
        ball.position.x += Math.sin(brain.heading) * .065;
        ball.position.z += Math.cos(brain.heading) * .065;
      }
      mesh.position.copy(ball.position);
      mesh.rotation.set(0, brain.heading, 0);
      ball.rotation.copy(mesh.quaternion);
    }
    shadow.visible = brain.visible && brain.mode !== 'windowJump';
    shadow.position.set(dog.position.x, dog.position.y > 0.04 ? 0.099 : 0.026, dog.position.z);
    shadow.rotation.z = -dog.rotation.y;
    dog.userData.behavior = { mode: brain.mode, target: brain.targetKind, animation: playing, jumpStyle: brain.jumpStyle, headShake: brain.headShake, mouth: mouth.toArray(), water: water.drinkingPosition()?.toArray() ?? null };
  };
  ctx.onUpdate(update);
  ctx.onDispose(() => {
    mixer.stopAllAction();
    mixer.uncacheRoot(shiba);
    const skeletons = new Set<THREE.Skeleton>();
    shiba.traverse(object => { if (object instanceof THREE.SkinnedMesh) skeletons.add(object.skeleton); });
    for (const skeleton of skeletons) skeleton.dispose();
  });
  return { reset() {
    brain.reset();
    mixer.stopAllAction(); playing = 'Idle_2_HeadLow';
    clips.get(playing)?.reset().setEffectiveWeight(1).setEffectiveTimeScale(1).play();
    mixer.setTime(0); update(0, 0);
  } };
}
