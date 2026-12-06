import * as THREE from 'three/webgpu';
import { createPortalWindowMaterial } from '../engine/portalAtmosphere';

/** Run from a dev-page console without changing the game's renderer state. */
export async function verifyPortalClippingBackends() {
  const results = [];
  for (const forceWebGL of [false, true]) {
    const renderer = new THREE.WebGPURenderer({ forceWebGL });
    try {
      await renderer.init();
      results.push({ forceWebGL, backend: renderer.backend.constructor.name,
        ...await verifyPortalClipping(renderer) });
    } finally {
      // Failed initialization must not be retried by dispose(), and each backend
      // must release its resources before the next one starts.
      if (renderer.initialized) await renderer.dispose();
    }
  }
  return results;
}

/** GPU regression check, invoked in a paused development browser with its live
 * renderer (or a WebGPURenderer using forceWebGL). Compare the actual window
 * shader to ordinary hardware clipping with a very small near plane. This catches
 * triangular holes, lost foreground occlusion, and changed fog at grazing angles. */
export async function verifyPortalClipping(renderer: THREE.WebGPURenderer) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0);
  const reference = createPortalWindowMaterial();
  const actual = createPortalWindowMaterial(renderer.coordinateSystem);
  for (const material of [reference, actual]) {
    material.color.set(0xffffff);
    material.side = THREE.DoubleSide;
  }
  const geometry = new THREE.CircleGeometry(2.8, 96);
  const opening = new THREE.Mesh(geometry, reference);
  opening.position.y = 2.28;
  opening.frustumCulled = false;
  scene.add(opening);
  const blocker = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.2), new THREE.MeshBasicMaterial({ color: 0x0000ff, side: THREE.DoubleSide }));
  scene.add(blocker);
  const width = 320, height = 180;
  const target = new THREE.RenderTarget(width, height, { type: THREE.UnsignedByteType });
  const camera = new THREE.PerspectiveCamera(62, width / height, 0.1, 450);
  camera.coordinateSystem = renderer.coordinateSystem;
  const previous = renderer.getRenderTarget();
  let cases = 0, comparedPixels = 0, worstMismatch = 0;
  async function draw(material: THREE.MeshBasicNodeMaterial, near: number) {
    opening.material = material;
    camera.near = near;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    return await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
  }
  try {
    for (const fog of [new THREE.Fog('#47657b', 1, 18), new THREE.FogExp2('#47657b', 0.08)]) {
      scene.fog = fog;
      for (const side of [-1, 1]) for (const distance of [0.001, 0.05, 0.1, 0.5, 3, 12]) for (const angle of [0, 1, 1.4, 1.57, 1.75]) {
        camera.position.set(0.2, 1.65, side * distance);
        camera.rotation.set(0, angle + (side < 0 ? Math.PI : 0), 0, 'YXZ');
        blocker.position.set(-0.12, 0.02, -0.32).applyQuaternion(camera.quaternion).add(camera.position);
        blocker.quaternion.copy(camera.quaternion);
        const expected = await draw(reference, Math.min(0.001, distance * 0.01));
        const rendered = await draw(actual, 0.1);
        let mismatched = 0;
        for (let i = 0; i < expected.length; i += 4) {
          if ([0, 1, 2].some(channel => Math.abs(expected[i + channel] - rendered[i + channel]) > 2)) mismatched++;
        }
        cases++; comparedPixels += width * height;
        worstMismatch = Math.max(worstMismatch, mismatched);
        // Allow only a few edge pixels of rasterization rounding, never holes.
        if (mismatched > 4) throw new Error(`Portal clipping: ${mismatched} bad pixels at distance ${side * distance}, angle ${angle}, ${fog.constructor.name}`);
      }
    }
    return { cases, comparedPixels, worstMismatch };
  } finally {
    renderer.setRenderTarget(previous);
    target.dispose(); geometry.dispose(); reference.dispose(); actual.dispose();
    blocker.geometry.dispose(); blocker.material.dispose();
  }
}
