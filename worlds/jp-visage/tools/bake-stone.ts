// Offline authoring tool. See CREDITS.md for regeneration.
import * as THREE from 'three/webgpu';
import { abs, color, cos, float, floor, fract, hash, max, min, mix,
  mx_fractal_noise_float, mx_noise_float, mx_worley_noise_vec2, normalGeometry, positionGeometry,
  sin, smoothstep, uv, vec3, vec4, workingToColorSpace } from 'three/tsl';
import { loadHeadLods } from '../headLods';
import { buildVisageSynthesisPlan, HEAD_BASE_SCALE, type HeadPlacement } from '../layout';
import { STONE_DESIGNS, stoneSources } from '../stoneDesigns';

// Evaluate the original limestone field on the close-up mesh before lighting or fog.
export function stoneField(head: Awaited<ReturnType<typeof loadHeadLods>>[number], placement: HeadPlacement, weeping: THREE.Node<'float'> = float(1)) {
  const { leftEyeCenter, rightEyeCenter, eyeRadius } = head;
  const lp = positionGeometry, ln = normalGeometry;
  const { seed, crackAngle, crackDensity } = placement;
  const crackAttr = vec4(seed, (seed * 7.31) % 1, crackAngle, crackDensity);
  const instShift = vec3(
    crackAttr.x.mul(17.3),
    crackAttr.y.mul(13.1),
    crackAttr.x.add(crackAttr.y).mul(11.7),
  );

  // 3D mineral mottling, fine limestone grain, and vertical dark weathering smudges (no 2D tiling!).
  const mottle = mx_fractal_noise_float(lp.mul(0.48).add(instShift.mul(0.35)), 3, 2, 0.5).mul(0.5).add(0.5);
  const grain = mx_noise_float(lp.mul(3.8).add(instShift)).mul(0.5)
    .add(mx_noise_float(lp.mul(10.5).add(instShift.mul(1.7))).mul(0.25));
  const smudges = mx_noise_float(vec3(lp.x.mul(1.6).add(instShift.x), lp.y.mul(0.22).add(instShift.y), lp.z.mul(1.6)));
  const smudgeMask = smoothstep(0.02, 0.52, smudges).mul(0.56);
  // Broad soot/mineral deposits break up the clean stone; stretched runoff stains
  // cross the brows and cheeks, with a different weathering pattern on each head.
  const deposits = mx_fractal_noise_float(lp.mul(0.72).add(instShift.mul(0.63)), 3, 2, 0.5);
  const depositMask = smoothstep(-0.16, 0.32, deposits).mul(0.62);

  // Asymmetric, patchy, convincingly recessed face cracks (3D warped Worley cells).
  const crackWarp = vec3(
    mx_noise_float(lp.mul(1.45).add(instShift)),
    mx_noise_float(lp.mul(1.45).add(instShift).add(19.7)),
    mx_noise_float(lp.mul(1.45).add(instShift).add(37.1)),
  ).mul(0.28);
  const crackCells = mx_worley_noise_vec2(lp.mul(0.56).add(instShift.mul(0.4)).add(crackWarp));
  const cellEdge = crackCells.y.sub(crackCells.x);
  const rawCrack = float(1).sub(smoothstep(0.0, 0.068, cellEdge));

  // Directional side bias per head so cracks cluster asymmetrically (e.g. only one cheek/brow on many faces).
  const sideDirX = cos(crackAttr.z);
  const sideDirY = sin(crackAttr.z);
  const sideProj = lp.x.mul(sideDirX).add(lp.y.sub(2.6).mul(sideDirY)).mul(0.32);
  const patchField = mx_noise_float(lp.mul(0.36).add(instShift.mul(0.5)));
  const crackThreshold = float(0.68).sub(crackAttr.w.mul(0.52));
  const crackZone = smoothstep(
    crackThreshold,
    crackThreshold.add(0.42),
    patchField.mul(0.62).add(sideProj.mul(0.58)).add(0.38),
  );
  const crack = rawCrack.mul(crackZone);

  // Subtle chipped pale limestone spalling adjacent to deep cracks.
  const spall = smoothstep(0.055, 0.14, cellEdge)
    .mul(float(1).sub(smoothstep(0.14, 0.28, cellEdge)))
    .mul(crackZone)
    .mul(smoothstep(0.1, 0.55, mx_noise_float(lp.mul(2.1).add(instShift))));

  // Neon's stark pale moonlit cyan-ash limestone palette with weathering smudges.
  const paleStone = color('#c6d8de');
  const midStone = color('#768a96');
  const deepCrevice = color('#090c12');
  let skinColor: THREE.Node<'vec3'> = mix(midStone, paleStone, smoothstep(0.22, 0.8, mottle));
  skinColor = skinColor.mul(grain.mul(0.16).add(0.9));
  skinColor = skinColor.mul(float(1).sub(smudgeMask));
  skinColor = mix(skinColor, color('#303332'), depositMask);
  skinColor = mix(skinColor, color('#b6c1c4'), spall.mul(0.17));

  // Cavernous darkened eye sockets so the glossy black eyes gleam out of deep shadow.
  const dLeftEye = lp.sub(vec3(leftEyeCenter.x, leftEyeCenter.y, leftEyeCenter.z)).length();
  const dRightEye = lp.sub(vec3(rightEyeCenter.x, rightEyeCenter.y, rightEyeCenter.z)).length();
  const dEye = min(dLeftEye, dRightEye);
  const socketAO = float(1).sub(smoothstep(eyeRadius * 1.05, eyeRadius * 2.2, dEye));
  skinColor = mix(skinColor, color('#0b0e15'), socketAO.mul(0.76));

  // Thin multi-rivulet blood trails weeping down the cheeks from both eye sockets (Claude's signature touch).
  let tears: THREE.Node<'float'> = float(0);
  for (const eyeCenter of [leftEyeCenter, rightEyeCenter]) {
    const ex = eyeCenter.x;
    const ey = eyeCenter.y;
    const ez = eyeCenter.z;
    const below = float(ey).sub(lp.y);
    const dx = lp.x
      .sub(ex)
      .add(mx_noise_float(vec3(lp.y.mul(2.5), crackAttr.x.mul(7.3).add(ex * 5.1), ez)).mul(0.055));
    const lane = dx.mul(9.2);
    const laneId = floor(lane);
    const inLane = abs(fract(lane).sub(0.5));
    const laneSeed = laneId.add(crackAttr.x.mul(97)).add(ex * 19);
    const trailLen = hash(laneSeed.add(1000)).mul(2.65).add(0.85);
    const flowing = smoothstep(0.42, 0.52, hash(laneSeed.add(2000)));
    const rivulet = flowing
      .mul(float(1).sub(smoothstep(0.045, 0.155, inLane)))
      .mul(smoothstep(eyeRadius * 0.52, eyeRadius * 0.92, below))
      .mul(float(1).sub(smoothstep(trailLen.mul(0.62), trailLen, below)))
      .mul(float(1).sub(smoothstep(eyeRadius * 0.68, eyeRadius * 1.08, abs(lp.x.sub(ex)))));
    const lowerLid = float(1)
      .sub(smoothstep(eyeRadius * 0.58, eyeRadius * 1.05, abs(lp.x.sub(ex))))
      .mul(smoothstep(eyeRadius * 0.4, eyeRadius * 0.72, below))
      .mul(float(1).sub(smoothstep(eyeRadius * 0.9, eyeRadius * 1.28, below)));
    tears = max(tears, max(rivulet, lowerLid.mul(0.78))) as THREE.Node<'float'>;
  }
  const bloodTrails = tears.mul(smoothstep(0.06, 0.36, ln.z)).mul(weeping);

  skinColor = mix(skinColor, deepCrevice, crack.mul(0.9));
  const skinHeight = grain
    .mul(0.022)
    .add(mottle.mul(0.042))
    .sub(crack.mul(0.145))
    .sub(spall.mul(0.036))
    .add(bloodTrails.mul(0.008));

  return { skinColor, skinHeight, bloodTrails };
}

// Copy the nearest chart texel into empty space so filtering lower mip levels cannot pull in black.
function padCharts(bytes: Uint8ClampedArray, size: number) {
  const queue = new Int32Array(size * size);
  let read = 0, write = 0;
  for (let i = 0; i < queue.length; i++) if (bytes[i * 4 + 3]) queue[write++] = i;
  if (!write) throw new Error('The bake contains no UV charts');
  function fill(from: number, to: number) {
    if (bytes[to * 4 + 3]) return;
    bytes.copyWithin(to * 4, from * 4, from * 4 + 4);
    queue[write++] = to;
  }
  while (read < write) {
    const i = queue[read++];
    if (i % size) fill(i, i - 1);
    if ((i + 1) % size) fill(i, i + 1);
    if (i >= size) fill(i, i - size);
    if (i + size < queue.length) fill(i, i + size);
  }
}

export async function bakeStone(size = 1024, singleVariant?: number) {
  if (singleVariant !== undefined && !STONE_DESIGNS[singleVariant]) throw new RangeError('Unknown stone design');
  const [head] = await loadHeadLods();
  const renderer = new THREE.WebGPURenderer({ alpha: true });
  await renderer.init();
  if (!('isWebGPUBackend' in renderer.backend)) {
    renderer.dispose();
    throw new Error('Baking Visage stone requires a WebGPU browser.');
  }
  const target = new THREE.RenderTarget(size, size, { depthBuffer: false });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, fog: false,
  });
  material.vertexNode = vec4(uv().x.mul(2).sub(1), uv().y.mul(-2).add(1), 0.5, 1);
  const mesh = new THREE.Mesh(head.skin, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const canvases = ['color', 'detail'].map(() => {
    const canvas = document.createElement('canvas');
    canvas.width = singleVariant === undefined ? 2 * size : size;
    canvas.height = singleVariant === undefined ? 2 * size : size;
    return canvas;
  });
  try {
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(target);
    const sources = stoneSources(buildVisageSynthesisPlan().heads);
    for (const [tile, placement] of sources.entries()) {
      if (singleVariant !== undefined && singleVariant !== tile) continue;
      const { skinColor, skinHeight, bloodTrails } = stoneField(head, placement);
      // Height is authored in world metres. Measure texel spacing on the full-sized statue.
      const p = positionGeometry.mul(HEAD_BASE_SCALE);
      const du = p.dFdx(), dv = p.dFdy().mul(uv().y.dFdy().sign());
      const tangent = du.normalize();
      const along = dv.dot(tangent);
      const uSlope = skinHeight.dFdx().div(max(du.length(), .00001));
      const vSlope = skinHeight.dFdy().mul(uv().y.dFdy().sign()).sub(along.mul(uSlope))
        .div(max(dv.sub(tangent.mul(along)).length(), .00001));
      const normal = vec3(uSlope.negate(), vSlope.negate(), 1).normalize();
      const layers = [
        workingToColorSpace(vec4(skinColor, 1), THREE.SRGBColorSpace),
        vec4(normal.xy.mul(.5).add(.5), bloodTrails, 1),
      ];
      for (const [i, layer] of layers.entries()) {
        material.fragmentNode = layer;
        material.needsUpdate = true;
        renderer.render(scene, camera);
        const pixels = await renderer.readRenderTargetPixelsAsync(target, 0, 0, size, size);
        const bytes = new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, size * size * 4);
        padCharts(bytes, size);
        const ctx = canvases[i].getContext('2d')!;
        const image = ctx.createImageData(size, size);
        image.data.set(bytes);
        const cell = singleVariant === undefined ? tile : 0;
        ctx.putImageData(image, (cell % 2) * size, Math.floor(cell / 2) * size);
      }
    }
    return canvases;
  } finally {
    target.dispose();
    material.dispose();
    renderer.dispose();
  }
}

/** Filter four samples into each desktop texel before encoding the color and detail maps. */
export async function bakeDesktopStone(variant: number) {
  const layers = await bakeStone(4096, variant);
  return layers.map(source => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2048;
    canvas.getContext('2d')!.drawImage(source, 0, 0, 2048, 2048);
    source.width = 0;
    return canvas;
  });
}
