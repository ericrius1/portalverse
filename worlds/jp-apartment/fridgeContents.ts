import * as THREE from 'three/webgpu';
import { disposeObject, loadGLB } from '@portalverse/core/rooms/kit';
import type { WorldContext } from '@portalverse/core/types';
import { loadTogether, type Studio } from './studio';
import ketchupUrl from './assets/food/ketchup.glb?url';
import cartonUrl from './assets/food/carton.glb?url';
import chineseUrl from './assets/food/chinese.glb?url';

export const FRIDGE_FOOD_NAMES = ['Ketchup bottle', 'Milk carton', 'Chinese takeout'];

/** Preserve the supplied models' proportions and colors; fit each to a real shelf. */
export async function mountFridgeContents(ctx: WorldContext, s: Studio) {
  await loadTogether([
    { name: FRIDGE_FOOD_NAMES[0], kind: 'bottle', url: ketchupUrl, height: .26, x: 4.68, y: 1.3125, z: 1.88 },
    { name: FRIDGE_FOOD_NAMES[1], kind: 'carton', url: cartonUrl, height: .30, x: 4.68, y: 1.3125, z: 2.18 },
    { name: FRIDGE_FOOD_NAMES[2], kind: 'takeout', url: chineseUrl, height: .25, x: 4.67, y: .4425, z: 2.04 },
  ].map(async item => {
    const gltf = await loadGLB(item.url);
    ctx.onDispose(() => disposeObject(gltf.scene));
    const size = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3());
    size.multiplyScalar(item.height / size.y);
    s.register(item.name, gltf.scene);
    const root = s.pickup(item.kind as 'bottle' | 'carton' | 'takeout', () =>
      s.model(item.name, item.x, item.y, item.z, size.toArray(), -Math.PI / 2, false));
    root.name = item.name;
  }));
}
