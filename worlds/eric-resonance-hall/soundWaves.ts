import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, cameraViewMatrix, Discard, Fn, positionGeometry, positionView, vec4, wgslFn } from 'three/tsl';
import { CEILING_Y, HALL, PLANES, PLANE_ABSORB, mirror, type V3 } from './layout';
import { absorptionDbPerM, dcdT, speedOfSound, wavefront } from './physics';
import { MAX_WAVES, T_MAX, T_MIN, type HallState } from './state';

// Each crest can cross a viewing ray twice. Give each intersection its own fragment depth so a
// portal (or player) between them hides only the farther one. The box just bounds the pixels.
const intersectCrest = wgslFn(`
fn intersectCrest(ray: vec3f, center: vec3f, radius: f32, signedWidth: f32) -> vec2f {
  let tc = dot(center, ray);
  let h2 = max(dot(center, center) - tc * tc, 0.0);
  let disc = radius * radius - h2;
  let width = abs(signedWidth);
  var t = tc;
  var light = 0.0;
  if (disc > 0.0) {
    let s = sqrt(disc);
    t += select(-s, s, signedWidth < 0.0);
    let graze = min(radius / s, 5.0);
    light = 0.12 + 0.2 * graze * graze;
  } else if (signedWidth > 0.0) {
    let miss = sqrt(h2) - radius;
    if (miss < 3.0 * width) { light = 10.0 * exp(-miss * miss / (width * width)); }
  }
  return vec2f(max(t, 0.0001), light * smoothstep(0.4, 2.5, t));
}`);

const colors = [[1, .46, .12], [1, .82, .35], [.45, 1, .7], [.35, .75, 1]] as const;
function pitchColor(hue: number): V3 {
  if (hue > .99) return [1, .95, .85];
  const x = THREE.MathUtils.clamp(hue, 0, 1) * 3;
  const i = Math.min(2, Math.floor(x));
  const a = colors[i], b = colors[i + 1];
  return [THREE.MathUtils.lerp(a[0], b[0], x - i), THREE.MathUtils.lerp(a[1], b[1], x - i), THREE.MathUtils.lerp(a[2], b[2], x - i)];
}

const intersections = [1, -1] as const;
const reflectionGain = PLANE_ABSORB.map(absorption => .6 * Math.sqrt(1 - absorption));
const capacity = MAX_WAVES * (1 + PLANES.length) * 3 * 2;

export function createSoundWaves() {
  const box = new THREE.BoxGeometry(2, 2, 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setIndex(box.index);
  geometry.setAttribute('position', box.getAttribute('position'));
  const spheres = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const radiance = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('crestSphere', spheres);
  geometry.setAttribute('crestRadiance', radiance);
  geometry.instanceCount = 0;
  const sphere = attribute('crestSphere', 'vec4');
  const energy = attribute('crestRadiance', 'vec4');
  const mat = new THREE.MeshBasicNodeMaterial();
  mat.side = THREE.BackSide;
  mat.transparent = true;
  mat.blending = THREE.AdditiveBlending;
  mat.depthWrite = false;
  mat.fog = false;
  mat.positionNode = positionGeometry.mul(sphere.w.add(energy.w.abs().mul(3))).add(sphere.xyz);
  const ray = positionView.normalize();
  const center = cameraViewMatrix.mul(vec4(sphere.xyz, 1)).xyz;
  const hit = intersectCrest(ray, center, sphere.w, energy.w) as THREE.Node<'vec2'>;
  const clip = cameraProjectionMatrix.mul(vec4(ray.mul(hit.x), 1));
  const depth = clip.z.div(clip.w);
  mat.depthNode = depth;
  mat.colorNode = Fn(() => {
    Discard(hit.y.lessThanEqual(0).or(depth.lessThan(0)).or(depth.greaterThan(1)));
    return energy.xyz.mul(hit.y);
  })();
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.name = 'Resonance Hall sound waves';
  mesh.frustumCulled = false;

  function update(state: HallState, active: boolean) {
    const c = speedOfSound(state.air);
    const gradient = dcdT(state.air) * Math.max(0, state.air.temperature + 5) * .35 / CEILING_Y;
    const balance = ((state.air.temperature - T_MIN) / (T_MAX - T_MIN) - .45) * 1.4;
    const crests = active ? 3 : 2;
    const images = active && state.reflections ? PLANES.length : 0;
    let count = 0, notes = 0;
    // The event queue is bounded in index.ts. Keep very new notes until their attack becomes visible.
    for (let i = state.waves.length - 1; i >= 0 && notes < MAX_WAVES; i--) {
      const wave = state.waves[i], age = state.time - wave.t0;
      const fade = (1 - THREE.MathUtils.clamp((state.time - wave.release) / .8, 0, 1)) * THREE.MathUtils.clamp(age / .05, 0, 1);
      if (fade * wave.amp < .01) continue;
      const { radius, lift } = wavefront(age / state.slow, c, gradient);
      if (radius > 90) continue;
      const absorption = absorptionDbPerM(wave.freq, state.air) * Math.LN10 / 20 * state.distance;
      if (wave.amp * fade * Math.exp(-absorption * radius) / (1 + .3 * radius) < .002) continue;
      notes++;
      const wavelength = c / wave.freq, width = THREE.MathUtils.clamp(wavelength * .05, .025, .16);
      const source: V3 = [wave.src[0], wave.src[1] + lift, wave.src[2]];
      const color = pitchColor(wave.hue);
      for (let j = 0; j <= images; j++) {
        const pos = j ? mirror(source, PLANES[j - 1]) : source;
        const minDist = Math.hypot(Math.max(0, Math.abs(pos[0]) - HALL.halfW), Math.max(0, -pos[1], pos[1] - HALL.crown),
          Math.max(0, Math.abs(pos[2]) - HALL.halfL));
        for (let k = 0; k < crests; k++) {
          const r = radius - k * wavelength;
          if (r <= .05 || r + 3 * width < minDist) break;
          const amplitude = wave.amp * (j ? reflectionGain[j - 1] : 1) * (1 - k / crests) ** 2 * Math.exp(-absorption * r) / (1 + .3 * r);
          if (amplitude < .002) continue;
          const light = amplitude * fade * width * .9;
          for (const sign of intersections) {
            spheres.setXYZW(count, pos[0], pos[1], pos[2], r);
            radiance.setXYZW(count, color[0] * light * (1 + .05 * balance), color[1] * light, color[2] * light * (1 - .06 * balance), sign * width);
            count++;
          }
        }
      }
    }
    geometry.instanceCount = count;
    mesh.visible = count > 0;
    if (!count) return;
    for (const attr of [spheres, radiance]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, count * 4);
      attr.needsUpdate = true;
    }
  }
  return { mesh, update, dispose() { mesh.removeFromParent(); mat.dispose(); geometry.dispose(); } };
}
