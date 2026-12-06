import * as THREE from 'three/webgpu';
import { positionLocal, sin, uniform } from 'three/tsl';
import type { WorldContext } from '@portalverse/core/types';
import type { Studio } from './studio';
import type { Solid } from './navigation';
import { surfaceInteraction } from './interactions';

/** Dimensions measured from kitchen-sink.glb after its placed scale and rotation. */
export const SINK_OUTLET = new THREE.Vector3(4.9435, 1.0092, -1.065);
export const SINK_BASIN_Y = .708;

export function mountSink(ctx: WorldContext, s: Studio, sink: THREE.Object3D, collider: Solid) {
  const water = new THREE.Group(); water.name = 'Running kitchen tap'; water.visible = false;
  water.userData.apartmentDynamic = true;
  s.root.add(water);
  const clock = uniform(0);
  const material = s.material(new THREE.MeshPhysicalNodeMaterial({ color: '#a9cbd2', transparent: true, opacity: .3,
    roughness: .16, metalness: 0, clearcoat: 1, clearcoatRoughness: .08, depthWrite: false }));
  // Fine bands travel down the stream. TSL supports both WebGPU and WebGL2.
  material.opacityNode = sin(positionLocal.y.mul(180).add(clock.mul(22))).mul(.065).add(.27);
  const height = SINK_OUTLET.y - SINK_BASIN_Y;
  const stream = new THREE.Mesh(s.geometry(new THREE.CylinderGeometry(.0065, .009, height, 12, 12, true)), material);
  stream.position.copy(SINK_OUTLET).y -= height / 2; water.add(stream);
  const rippleMaterial = s.material(new THREE.MeshBasicMaterial({ color: '#d7e4e0', transparent: true, opacity: .18, depthWrite: false }));
  const ring = s.geometry(new THREE.RingGeometry(.8, 1, 32));
  const ripples = [0, 1].map(() => {
    const ripple = new THREE.Mesh(ring, s.material(rippleMaterial.clone()));
    ripple.rotation.x = -Math.PI / 2; ripple.position.copy(SINK_OUTLET).y = SINK_BASIN_Y + .001;
    water.add(ripple); return ripple;
  });
  ctx.precompile?.(water);
  let running = false, disposed = false;
  const interaction = surfaceInteraction(sink, s.nav.collisionBoxes, [collider], () => {
    if (disposed) return;
    running = !running; water.visible = running;
  });
  interaction.hint = () => `Turn tap ${running ? 'off' : 'on'}: click / tap`;
  ctx.onUpdate(dt => {
    if (!running || disposed) return;
    clock.value += Math.min(dt, .1);
    stream.scale.x = stream.scale.z = 1 + .04 * Math.sin(clock.value * 19);
    ripples.forEach((ripple, i) => {
      const phase = (clock.value * 1.8 + i * .5) % 1;
      ripple.scale.setScalar(.012 + phase * .047);
      ripple.material.opacity = (1 - phase) * .2;
    });
  });
  ctx.onActivate(() => () => { running = false; water.visible = false; });
  // Studio owns all geometry/material disposal; no independent pointer listeners.
  ctx.onDispose(() => { disposed = true; running = false; water.removeFromParent(); });
  return { interaction, get running() { return running; }, water,
    reset() { running = false; water.visible = false; clock.value = 0; stream.scale.set(1, 1, 1); } };
}
