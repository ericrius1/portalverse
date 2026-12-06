import * as THREE from 'three/webgpu';
import { clamp, color, float, Fn, min, mix, mx_noise_vec3, positionGeometry, pow, sin, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { WorldContext } from '@portalverse/core/types';
import type { Studio } from './studio';
import type { Solid } from './navigation';
import type { FetchToy } from './ball';
import { surfaceInteraction } from './interactions';
import { abyssNoisePixels, NOISE_SIZE } from '../jp-abyss/noise';
import { BURNERS, BURNER_RADIUS, STOVE_TOP, StoveCooking } from './cooking';

export async function mountStove(ctx: WorldContext, s: Studio, range: THREE.Object3D, collider: Solid) {
  const state = new StoveCooking();
  const root = new THREE.Group(); root.name = 'Cooking stove'; root.userData.apartmentDynamic = true; s.root.add(root);
  const heat = uniform(0), clock = uniform(0), black = uniform(0);
  const glow = s.material(new THREE.MeshBasicNodeMaterial({ toneMapped: false }));
  glow.colorNode = mix(color('#20231e'), color('#ff3211'), heat);
  const coil = s.geometry(new THREE.RingGeometry(BURNER_RADIUS * .70, BURNER_RADIUS * .95, 48));
  for (const burner of BURNERS) {
    const mesh = new THREE.Mesh(coil, glow);
    mesh.position.set(burner.x, STOVE_TOP + .0018, burner.z); mesh.rotation.x = -Math.PI / 2; root.add(mesh);
    const inner = new THREE.Mesh(coil, glow); inner.position.copy(mesh.position); inner.rotation.copy(mesh.rotation); inner.scale.setScalar(.56); root.add(inner);
  }
  const interaction = surfaceInteraction(range, s.nav.collisionBoxes, [collider], () => { state.on = !state.on; });
  interaction.hint = () => `Turn stove ${state.on ? 'off' : 'on'}: click / tap`;

  const noise = s.texture(new THREE.DataTexture(await abyssNoisePixels(), NOISE_SIZE, NOISE_SIZE));
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = noise.minFilter = THREE.LinearFilter; noise.needsUpdate = true;
  const material = s.material(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  // Abyss's flowing noise ribbons, scaled down and rising rather than falling.
  // Normal blending is deliberate: black smoke must obscure, not add light.
  const along = uv().y, across = uv().x;
  material.positionNode = Fn(() => {
    const shape = positionGeometry.toVar();
    shape.x.addAssign(sin(along.mul(8).add(clock.mul(1.4))).mul(along.mul(.035)));
    const wind = shape.mul(3).sub(vec3(0, clock.mul(.55), 0));
    shape.addAssign(mx_noise_vec3(wind).mul(along.mul(.045)));
    return shape;
  })();
  const puff = smoothstep(.32, .72, texture(noise, uv().mul(vec2(.55, .65)).sub(vec2(0, clock.mul(.19)))).r);
  const tail = pow(clamp(float(1).sub(along).mul(1.4), 0, 1), 1.4);
  const edges = clamp(min(along.mul(8), min(across.mul(4), float(1).sub(across).mul(4))), 0, 1);
  material.colorNode = mix(color('#f3f2ea'), color('#161513'), black);
  material.opacityNode = puff.mul(min(edges, tail)).mul(mix(float(.48), float(.8), black));
  const smoke = new THREE.Group(); smoke.name = 'Steak steam and smoke'; smoke.visible = false; root.add(smoke);
  const ribbon = s.geometry(new THREE.PlaneGeometry(.18, .40, 12, 24)); ribbon.translate(0, .20, 0);
  for (const yaw of [0, Math.PI / 2]) { const wisp = new THREE.Mesh(ribbon, material); wisp.rotation.y = yaw; wisp.raycast = () => {}; smoke.add(wisp); }
  ctx.precompile?.(smoke);
  let steak: FetchToy | undefined;
  let colors: { material: THREE.MeshStandardMaterial; raw: THREE.Color }[] = [];
  const brown = new THREE.Color('#79412a'), coal = new THREE.Color('#171511');
  const update = (dt: number) => {
    state.update(dt, steak?.ball); heat.value = smoothHeat(state.heat); clock.value += Math.min(dt, .1);
    if (!steak) return;
    smoke.visible = state.smoke !== 'none'; black.value = state.smoke === 'black' ? 1 : 0;
    smoke.position.copy(steak.ball.position); smoke.position.y += .02;
    for (const entry of colors) entry.material.color.copy(entry.raw).lerp(brown, state.browned).lerp(coal, state.charred);
    root.userData.cooking = { on: state.on, heat: state.heat, exposure: state.exposure, smoke: state.smoke, blackSmokeAge: state.blackSmokeAge, doneness: steak.ball.doneness };
  };
  ctx.onUpdate(update);
  return { interaction, state, reset() {
    state.reset(); clock.value = 0; update(0);
    for (const entry of colors) entry.material.color.copy(entry.raw);
  }, bind(toy: FetchToy) {
    steak = toy;
    // Each toy GLB is loaded per room mount; its existing materials are owned
    // and disposed by mountFetchToys, so neither clone nor register them twice.
    const materials = new Set<THREE.MeshStandardMaterial>();
    toy.mesh.traverse(object => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof THREE.MeshStandardMaterial) materials.add(material);
      }
    });
    colors = [...materials].map(material => ({ material, raw: material.color.clone() }));
  } };
}

function smoothHeat(heat: number) { return heat * heat * (3 - 2 * heat); }
