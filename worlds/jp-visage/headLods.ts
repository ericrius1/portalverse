import * as THREE from 'three/webgpu';
import { loadGLB, disposeObject } from '@portalverse/core/rooms/kit';
import nearUrl from './assets/head-near.glb?url';
import mediumUrl from './assets/head-medium.glb?url';
import farUrl from './assets/head-far.glb?url';

async function loadLevel(url: string) {
  const gltf = await loadGLB(url);
  try {
    gltf.scene.updateMatrixWorld(true);
    const skin = gltf.scene.getObjectByName('skin') as THREE.Mesh;
    const eyes = gltf.scene.getObjectByName('eyes') as THREE.Mesh;
    if (!skin?.geometry.hasAttribute('uv') || !eyes?.isMesh) throw new Error('Invalid baked Visage head');
    return {
      skin: skin.geometry.clone().applyMatrix4(skin.matrixWorld),
      eyes: eyes.geometry.clone().applyMatrix4(eyes.matrixWorld),
      leftEyeCenter: new THREE.Vector3().fromArray(skin.userData.leftEyeCenter),
      rightEyeCenter: new THREE.Vector3().fromArray(skin.userData.rightEyeCenter),
      eyeRadius: Number(skin.userData.eyeRadius),
    };
  } finally {
    disposeObject(gltf.scene);
  }
}

let cache: Promise<Awaited<ReturnType<typeof loadLevel>>[]> | undefined;
export function loadHeadLods() {
  cache ??= Promise.all([nearUrl, mediumUrl, farUrl].map(loadLevel)).catch(error => {
    cache = undefined;
    throw error;
  });
  return cache;
}
