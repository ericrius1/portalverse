import { Color, Group, Matrix4, Mesh, MeshBasicMaterial, type Material, type Object3D, type Texture } from 'three/webgpu';
import type { Placeable, Placement } from './placement';

type Appearance = Material & { color?: Color; map?: Texture | null };
type Copy = { source: Appearance; material: MeshBasicMaterial; tint: Color };

/** Reuse real geometry, including handles, seams and labels, at the proposed pose. */
export class PlacementPreview {
  readonly root = new Group();
  readonly warmup = new Group();
  private readonly ghosts = new Map<Placeable, Group>();
  private readonly copies: Copy[] = [];
  private readonly materials = new Map<string, MeshBasicMaterial>();
  private selected?: Group;

  constructor(sources: readonly { item: Placeable; object: Object3D }[]) {
    this.root.name = 'Placement preview'; this.warmup.name = 'Placement preview warmup';
    for (const group of [this.root, this.warmup]) {
      group.visible = false; group.userData.apartmentDynamic = true;
    }
    for (const { item, object } of sources) {
      object.updateWorldMatrix(true, true);
      const inverse = object.matrixWorld.clone().invert(), ghost = new Group();
      ghost.name = `Placement: ${object.name}`;
      object.traverse(part => {
        if (!(part instanceof Mesh)) return;
        const tint = new Color(part.userData.apartmentColor ?? '#ffffff');
        const materialFor = (source: Appearance) => {
          const key = `${source.uuid}:${tint.getHexString()}`;
          let material = this.materials.get(key);
          if (!material) {
            material = new MeshBasicMaterial({ map: source.map ?? null, vertexColors: source.vertexColors,
              side: source.side, transparent: true, opacity: .28, depthWrite: false,
              polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
            if (source.color) material.color.copy(source.color);
            material.color.multiply(tint);
            this.materials.set(key, material); this.copies.push({ source, material, tint });
          }
          return material;
        };
        const copy = new Mesh(part.geometry, Array.isArray(part.material) ? part.material.map(materialFor) : materialFor(part.material));
        copy.matrixAutoUpdate = false; copy.matrix.copy(new Matrix4().multiplyMatrices(inverse, part.matrixWorld));
        copy.raycast = () => {}; ghost.add(copy);
      });
      this.ghosts.set(item, ghost); this.warmup.add(ghost);
    }
  }

  show(item?: Placeable, pose?: Placement) {
    const next = item && pose ? this.ghosts.get(item) : undefined;
    if (this.selected !== next) {
      if (this.selected) this.warmup.add(this.selected);
      if (next) this.root.add(next);
      this.selected = next;
    }
    this.root.visible = !!next;
    if (!next || !pose) return;
    this.root.position.copy(pose.position); this.root.quaternion.copy(pose.rotation);
    // Cooking changes the existing steak material; the preview follows it.
    for (const { source, material, tint } of this.copies) {
      if (source.color) material.color.copy(source.color).multiply(tint);
      else material.color.copy(tint);
    }
  }

  dispose() {
    for (const group of this.ghosts.values()) group.traverse(part => {
      if (part instanceof Mesh) part.dispatchEvent({ type: 'dispose' } as never);
    });
    for (const material of this.materials.values()) material.dispose();
    this.root.removeFromParent(); this.warmup.removeFromParent();
    this.root.clear(); this.warmup.clear(); this.ghosts.clear(); this.materials.clear(); this.copies.length = 0;
  }
}
