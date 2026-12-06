import { expect, it, vi } from 'vitest';
import { Box3, BoxGeometry, Color, Group, Mesh, MeshBasicMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { PlacementPreview } from './placementPreview';
import type { Placeable, Placement } from './placement';

it('shows the actual nested object at its placement pose without mutating live materials or copying geometry', () => {
  const object = new Group(), nested = new Group(); object.add(nested);
  object.position.set(4, 1, -2); object.rotation.y = .6; nested.rotation.z = .3;
  const geometry = new BoxGeometry(.2, .05, .3), material = new MeshBasicMaterial({ color: '#aa4411' });
  const part = new Mesh(geometry, material); part.position.set(.1, .08, .02); part.visible = false;
  part.userData.apartmentColor = '#ddddbb'; nested.add(part);
  const item = {} as Placeable, preview = new PlacementPreview([{ item, object }]);
  expect(preview.root.visible).toBe(false); expect(preview.warmup.children).toHaveLength(1);
  const pose = { position: new Vector3(-1, .5, 3), rotation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -.4) } as Placement;
  preview.show(item, pose); preview.root.updateMatrixWorld(true);
  const copy = preview.root.children[0].children[0] as Mesh<BoxGeometry, MeshBasicMaterial>;
  expect(copy.geometry).toBe(geometry); expect(copy.material.transparent).toBe(true);
  expect(copy.material.opacity).toBe(.28); expect(copy.material.depthWrite).toBe(false);
  expect(copy.visible).toBe(true); expect(part.visible).toBe(false); expect(material.opacity).toBe(1);
  const expected = object.clone(); expected.position.copy(pose.position); expected.quaternion.copy(pose.rotation); expected.updateMatrixWorld(true);
  const a = new Box3().setFromObject(expected), b = new Box3().setFromObject(preview.root);
  expect(a.min.distanceTo(b.min)).toBeLessThan(1e-7); expect(a.max.distanceTo(b.max)).toBeLessThan(1e-7);
  material.color.set('#171511'); preview.show(item, pose);
  expect(copy.material.color.equals(material.color.clone().multiply(new Color('#ddddbb')))).toBe(true);
  preview.show(); expect(preview.root.visible).toBe(false); expect(preview.warmup.children).toHaveLength(1);
  const freeGeometry = vi.spyOn(geometry, 'dispose'), freeSource = vi.spyOn(material, 'dispose'), freeGhost = vi.spyOn(copy.material, 'dispose');
  preview.dispose(); expect(freeGhost).toHaveBeenCalledOnce(); expect(freeGeometry).not.toHaveBeenCalled(); expect(freeSource).not.toHaveBeenCalled();
  geometry.dispose(); material.dispose();
});
