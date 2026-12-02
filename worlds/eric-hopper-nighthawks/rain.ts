import * as THREE from 'three/webgpu';
import {
  Fn,
  Loop,
  cameraPosition,
  dot,
  exp,
  float,
  floor,
  fract,
  instanceIndex,
  int,
  materialColor,
  materialRoughness,
  max,
  mix,
  normalWorld,
  normalize,
  positionLocal,
  positionWorld,
  pow,
  saturate,
  sin,
  smoothstep,
  time,
  transformNormalToView,
  uniform,
  uniformArray,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';

/**
 * Rain by default, in the manner of Earth's rainfall (world/web/src/weather + world.wgsl's wet ground):
 *  - streaks of rain falling in a box that travels with the eye, wrapped on the GPU (no per-frame CPU work);
 *  - wet outdoor surfaces: darker, glossier, with standing puddles that turn to mirrors, rain rings stirring them,
 *    and every nearby lamp and lit window seen in the wet street as a long streak of colour (rain-beaded asphalt
 *    draws a light out toward the viewer), the reflected ray tested against each light like Earth's signGleam.
 */

/** Lights reflected in wet surfaces at once (nearest to the eye). */
export const WET_LIGHTS = 24;
const DROP_COUNT = 5200;
const BOX = new THREE.Vector3(46, 26, 46);

export interface WetLight {
  x: number;
  y: number;
  z: number;
  /** Linear RGB intensity. */
  r: number;
  g: number;
  b: number;
}

export interface RainWeather {
  /** Rain streak mesh; add to the scene. */
  rain: THREE.Mesh;
  /** 0..1 how hard it rains (default 1). */
  intensity: { value: number };
  /** Make an outdoor horizontal surface wet. `asphalt` gets more puddles and longer streaks. */
  makeWet: (material: THREE.MeshStandardNodeMaterial, kind?: 'asphalt' | 'paving') => void;
  /** Feed candidate lights; the nearest `WET_LIGHTS` to the eye are reflected. */
  update: (eye: THREE.Vector3, lights: ReadonlyArray<WetLight>, lampFactor: number) => void;
  dispose: () => void;
}

export function createRainWeather(): RainWeather {
  const uIntensity = uniform(1);
  const uEye = uniform(new THREE.Vector3());
  const uLamp = uniform(1);
  const posArr = Array.from({ length: WET_LIGHTS }, () => new THREE.Vector4(0, -1000, 0, 0));
  const colArr = Array.from({ length: WET_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 0));
  const uPos = uniformArray(posArr, 'vec4');
  const uCol = uniformArray(colArr, 'vec4');

  // ---------- Rain streaks ----------
  // One thin vertical quad per drop, billboarded around Y toward the eye, positioned by its instance index.
  const quad = new THREE.PlaneGeometry(0.018, 0.62);
  const rainMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  rainMat.fog = true;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hash = (n: any) => fract(sin(n).mul(43758.5453));
  const fi = float(instanceIndex);
  const seedX = hash(fi.mul(12.9898));
  const seedY = hash(fi.mul(78.233));
  const seedZ = hash(fi.mul(37.719));
  const speed = hash(fi.mul(4.37)).mul(3.0).add(9.0);
  const box = vec3(BOX.x, BOX.y, BOX.z);
  // Drop position wrapped into a box centred on the eye.
  const base = vec3(seedX, fract(seedY.sub(time.mul(speed).div(box.y))), seedZ).mul(box);
  const rel = base.sub(uEye).add(box.mul(0.5));
  const wrapped = rel.sub(floor(rel.div(box)).mul(box)).sub(box.mul(0.5));
  const center = uEye.add(wrapped);
  rainMat.positionNode = Fn(() => {
    const toEye = normalize(vec2(uEye.x.sub(center.x), uEye.z.sub(center.z)));
    const side = vec3(toEye.y.negate(), 0, toEye.x);
    // Slight wind slant.
    const slant = vec3(0.08, 0, 0.03).mul(positionLocal.y);
    return center.add(side.mul(positionLocal.x)).add(vec3(0, positionLocal.y, 0)).add(slant);
  })();
  const dropDist = wrapped.length();
  const dropFade = smoothstep(BOX.x * 0.5, BOX.x * 0.2, dropDist).mul(smoothstep(0.6, 2.2, dropDist));
  // Faint against the sky, brighter under the lamps: lit by the lamp factor and a cool skylight.
  rainMat.colorNode = mix(vec3(0.55, 0.62, 0.72), vec3(1.0, 0.86, 0.62), uLamp.mul(0.5));
  rainMat.opacityNode = dropFade.mul(0.32).mul(uIntensity);
  const rain = new THREE.InstancedMesh(quad, rainMat, DROP_COUNT);
  rain.name = 'hopper-rain';
  rain.frustumCulled = false;
  rain.renderOrder = 8;

  // ---------- Wet surfaces ----------
  const wetNodes = (kind: 'asphalt' | 'paving') => {
    const wp = positionWorld;
    // Low-frequency puddle mask: where water stands.
    const n1 = sin(wp.x.mul(0.21).add(sin(wp.z.mul(0.17)).mul(2.1)));
    const n2 = sin(wp.z.mul(0.27).add(sin(wp.x.mul(0.13)).mul(1.7)));
    const n3 = sin(wp.x.mul(0.9).add(wp.z.mul(0.7)));
    const field = n1.mul(0.5).add(n2.mul(0.4)).add(n3.mul(0.1));
    const puddleCut = kind === 'asphalt' ? 0.15 : 0.45;
    const puddle = smoothstep(puddleCut, puddleCut + 0.25, field).mul(uIntensity);

    // Rain rings: a grid of cells, each with a drop landing at its own time, its ring spreading and fading.
    const ringHeight = Fn(() => {
      const h = float(0).toVar();
      for (const scale of [1.9, 2.7]) {
        const p = vec2(wp.x, wp.z).mul(scale);
        const cell = floor(p);
        const local = fract(p).sub(0.5);
        const rnd = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5453));
        const t = fract(time.mul(0.9).add(rnd));
        const offs = vec2(fract(rnd.mul(17.0)), fract(rnd.mul(29.0))).sub(0.5).mul(0.5);
        const d = local.sub(offs).length();
        const ring = sin(d.sub(t.mul(0.45)).mul(48.0)).mul(smoothstep(0.08, 0.0, d.sub(t.mul(0.45)).abs()));
        h.addAssign(ring.mul(float(1).sub(t)).mul(0.5));
      }
      return h;
    })();
    const ripple = ringHeight.mul(puddle.mul(0.8).add(0.2)).mul(uIntensity);

    const view = normalize(cameraPosition.sub(wp));
    // Only up-facing faces (the tops of slabs, not their sides) get wet effects.
    const up = smoothstep(0.6, 0.9, normalWorld.y);
    // Ground normal bent by the rings.
    const bent = normalize(vec3(ripple.mul(0.06), 1.0, ripple.mul(0.045)));
    const n = normalize(mix(normalWorld, bent, up));
    const r = vec3(view.x.negate(), view.y, view.z.negate()); // reflect(-view, up) for a flat ground
    const rr = normalize(r.add(n.sub(vec3(0, 1, 0)).mul(2.0)));

    // Every light seen in the wet surface: where the reflected ray passes it, a streak long toward the viewer.
    const streakLen = kind === 'asphalt' ? 9.0 : 6.0;
    const gleam = Fn(() => {
      const sum = vec3(0).toVar();
      Loop(WET_LIGHTS, ({ i }) => {
        const L = uPos.element(int(i)) as unknown as ReturnType<typeof vec4>;
        const C = uCol.element(int(i)) as unknown as ReturnType<typeof vec4>;
        const toL = L.xyz.sub(wp);
        const along = max(dot(toL, rr), 0.0);
        const h = wp.add(rr.mul(along)).sub(L.xyz);
        const across = vec2(h.x, h.z).length();
        const blur = float(0.22).add(along.mul(0.035));
        const k = exp(
          across.mul(across).div(blur.mul(blur).mul(0.6)).negate().sub(h.y.mul(h.y).div(blur.mul(blur).mul(streakLen * streakLen))),
        );
        sum.addAssign(C.xyz.mul(k).mul(L.w));
      });
      return sum;
    })();

    const fresnel = pow(float(1).sub(saturate(dot(normalWorld, view))), 3.6);
    const wetness = mix(float(0.5), float(0.95), puddle).mul(uIntensity);
    const streakAmt = mix(float(0.65), float(1.55), puddle).mul(fresnel.mul(0.6).add(0.45));
    return {
      puddle: puddle.mul(up),
      wetness: wetness.mul(up.mul(0.6).add(0.4)),
      gleam: gleam.mul(streakAmt).mul(uIntensity).mul(up),
      n,
      fresnel,
    };
  };

  const patched = new Set<THREE.Material>();
  const makeWet: RainWeather['makeWet'] = (material, kind = 'paving') => {
    if (patched.has(material)) return;
    patched.add(material);
    const w = wetNodes(kind);
    const baseColor = (material.colorNode as ReturnType<typeof vec4> | null) ?? materialColor;
    // Wet things stay luminous enough for 1980s neon readability while still showing crisp glossy puddles.
    material.colorNode = vec4(baseColor.xyz.mul(mix(float(1.0), float(0.66), w.wetness)), 1);
    const baseRough = (material.roughnessNode as ReturnType<typeof float> | null) ?? materialRoughness;
    material.roughnessNode = mix(baseRough, mix(float(0.2), float(0.04), w.puddle), w.wetness);
    material.normalNode = transformNormalToView(w.n);
    const baseEmissive = material.emissiveNode as ReturnType<typeof vec3> | null;
    // Luminous twilight-neon sheen in the puddles plus vivid streaked reflections of overhead signs.
    const sheen = vec3(0.24, 0.28, 0.36).mul(w.fresnel).mul(w.puddle).mul(uIntensity);
    material.emissiveNode = baseEmissive ? baseEmissive.add(w.gleam).add(sheen) : w.gleam.add(sheen);
    material.needsUpdate = true;
  };

  const scratch: Array<{ l: WetLight; d: number }> = [];
  const update: RainWeather['update'] = (eye, lights, lampFactor) => {
    uEye.value.copy(eye);
    uLamp.value = lampFactor;
    scratch.length = 0;
    for (const l of lights) {
      const dx = l.x - eye.x;
      const dy = l.y - eye.y;
      const dz = l.z - eye.z;
      scratch.push({ l, d: dx * dx + dy * dy * 4 + dz * dz });
    }
    scratch.sort((a, b) => a.d - b.d);
    const glow = 0.25 + lampFactor * 0.9;
    for (let i = 0; i < WET_LIGHTS; i++) {
      const s = scratch[i];
      if (!s) {
        posArr[i].set(0, -1000, 0, 0);
        colArr[i].set(0, 0, 0, 0);
        continue;
      }
      posArr[i].set(s.l.x, s.l.y, s.l.z, glow);
      colArr[i].set(s.l.r, s.l.g, s.l.b, 0);
    }
    uPos.array = posArr;
    uCol.array = colArr;
  };

  return {
    rain,
    intensity: uIntensity,
    makeWet,
    update,
    dispose() {
      quad.dispose();
      rainMat.dispose();
    },
  };
}
