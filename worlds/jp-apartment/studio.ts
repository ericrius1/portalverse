import * as THREE from 'three/webgpu';
import { groundModel } from '@portalverse/core/rooms/kit';
import { ApartmentNavigation } from './navigation';
import type { PropKind } from './propMaterials';

export type Finish = string | THREE.Material;
type Batch = { geo: THREE.BufferGeometry; mat: THREE.Material; matrices: THREE.Matrix4[]; colors: THREE.Color[] };
type Dimensions = [number, number, number];

/** Let every in-flight asset register its cleanup before a failed mount unwinds. */
export async function loadTogether<T extends readonly unknown[]>(tasks: readonly [...T]) {
  try {
    return await Promise.all(tasks);
  } catch (error) {
    await Promise.allSettled(tasks);
    throw error;
  }
}

/** Static joinery, ceramics and stationery share a small set of instanced draws. */
export class Studio {
  readonly nav = new ApartmentNavigation();
  readonly geometries = new Set<THREE.BufferGeometry>();
  readonly materials = new Set<THREE.Material>();
  readonly textures = new Set<THREE.Texture>();
  readonly bulbs: { light: THREE.PointLight; watts: number }[] = [];
  private pickupRoot?: THREE.Group;
  private readonly batches = new Map<string, Batch>();
  private readonly transform = new THREE.Object3D();
  private readonly plain = this.material(new THREE.MeshStandardMaterial({ roughness: 0.78 }));
  private readonly cube = this.geometry(new THREE.BoxGeometry());
  private readonly drum = this.geometry(new THREE.CylinderGeometry(0.5, 0.5, 1, 40));
  private readonly ball = this.geometry(new THREE.SphereGeometry(0.5, 28, 20));
  private readonly quad = this.geometry(new THREE.PlaneGeometry());
  private readonly profiles = new Map<string, THREE.LatheGeometry>();
  private readonly models = new Map<string, { group: THREE.Group; size: THREE.Vector3 }>();
  private readonly shadow: THREE.MeshBasicMaterial;

  constructor(readonly root: THREE.Group) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const c = canvas.getContext('2d')!;
    const g = c.createRadialGradient(64, 64, 1, 64, 64, 64);
    g.addColorStop(0, 'rgba(39,24,18,.49)');
    g.addColorStop(0.55, 'rgba(40,26,21,.31)');
    g.addColorStop(1, 'rgba(40,26,21,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
    const map = this.texture(new THREE.CanvasTexture(canvas));
    map.colorSpace = THREE.SRGBColorSpace;
    this.shadow = this.material(
      new THREE.MeshBasicMaterial({
        map,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    );
  }

  material<T extends THREE.Material>(m: T) {
    this.materials.add(m);
    return m;
  }
  geometry<T extends THREE.BufferGeometry>(g: T) {
    this.geometries.add(g);
    return g;
  }
  texture<T extends THREE.Texture>(t: T) {
    this.textures.add(t);
    return t;
  }

  /** All parts remain one tagged object, even when the renderer later instances them. */
  pickup(kind: PropKind, build: () => void) {
    const previous = this.pickupRoot, group = new THREE.Group();
    group.name = `Loose ${kind}`;
    group.userData.apartmentPickup = kind;
    this.root.add(group); this.pickupRoot = group;
    try { build(); } finally { this.pickupRoot = previous; }
    return group;
  }

  private draw(
    g: THREE.BufferGeometry,
    finish: Finish,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0,
  ) {
    if (this.pickupRoot) {
      const mesh = new THREE.Mesh(g, typeof finish === 'string' ? this.plain : finish);
      if (typeof finish === 'string') mesh.userData.apartmentColor = finish;
      mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz, 'YXZ'); mesh.scale.set(w, h, d);
      this.pickupRoot.add(mesh);
      return;
    }
    const mat = typeof finish === 'string' ? this.plain : finish;
    const key = g.uuid + mat.uuid;
    let batch = this.batches.get(key);
    if (!batch) {
      batch = { geo: g, mat, matrices: [], colors: [] };
      this.batches.set(key, batch);
    }
    this.transform.position.set(x, y, z);
    this.transform.rotation.set(rx, ry, rz, 'YXZ');
    this.transform.scale.set(w, h, d);
    this.transform.updateMatrix();
    batch.matrices.push(this.transform.matrix.clone());
    if (typeof finish === 'string') batch.colors.push(new THREE.Color(finish));
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, m: Finish, yaw = 0) {
    this.draw(this.cube, m, x, y, z, w, h, d, 0, yaw);
  }
  solid(x: number, y: number, z: number, w: number, h: number, d: number, m: Finish) {
    this.box(x, y, z, w, h, d, m);
    this.nav.add(x, y, z, w, h, d);
  }
  cyl(x: number, y: number, z: number, w: number, h: number, d: number, m: Finish, rx = 0, ry = 0, rz = 0) {
    this.draw(this.drum, m, x, y, z, w, h, d, rx, ry, rz);
  }
  sphere(x: number, y: number, z: number, w: number, h: number, d: number, m: Finish) {
    this.draw(this.ball, m, x, y, z, w, h, d);
  }
  surface(x: number, y: number, z: number, w: number, h: number, m: Finish, yaw = 0, tilt = 0) {
    this.draw(this.quad, m, x, y, z, w, h, 1, tilt, yaw);
  }
  contact(x: number, z: number, w: number, d: number, y = 0.023) {
    this.surface(x, y, z, w, d, this.shadow, 0, -Math.PI / 2);
  }
  dogShadow() {
    const mesh = new THREE.Mesh(this.quad, this.shadow);
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.set(0.6, 0.91, 1);
    this.root.add(mesh);
    return mesh;
  }
  lathe(profile: [number, number][], x: number, y: number, z: number, w: number, h: number, d: number, m: Finish) {
    const key = JSON.stringify(profile);
    let geo = this.profiles.get(key);
    if (!geo) {
      geo = this.geometry(
        new THREE.LatheGeometry(
          profile.map(([r, v]) => new THREE.Vector2(r, v)),
          40,
        ),
      );
      this.profiles.set(key, geo);
    }
    this.draw(geo, m, x, y, z, w, h, d);
  }
  light(x: number, y: number, z: number, color: string, watts: number, reach: number) {
    const light = new THREE.PointLight(color, watts, reach, 2);
    light.position.set(x, y, z);
    this.root.add(light);
    this.bulbs.push({ light, watts });
  }

  register(name: string, source: THREE.Group) {
    const group = groundModel(source);
    this.models.set(name, { group, size: new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3()) });
  }

  /** Reuse geometry while giving a neighbouring flat its own upholstery palette. */
  variant(name: string, source: string, colors: Record<string, string>) {
    const template = this.models.get(source)!;
    const group = template.group.clone();
    const materials = new Map<THREE.Material, THREE.Material>();
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
      const original = obj.material;
      let material = materials.get(original);
      if (!material) {
        const copy = this.material(original.clone());
        const color = colors[original.name.replace(/\.\d+$/, '')];
        if (color) copy.color.set(color);
        material = copy;
        materials.set(original, copy);
      }
      obj.material = material;
    });
    this.models.set(name, { group, size: template.size });
  }

  model(name: string, x: number, y: number, z: number, [w, h, d]: Dimensions, yaw = 0, solid = true) {
    const template = this.models.get(name)!;
    const piece = template.group.clone();
    piece.scale.set(w / template.size.x, h / template.size.y, d / template.size.z);
    piece.rotation.y = yaw;
    piece.position.set(x, y, z);
    piece.updateMatrixWorld(true);
    const plant = ['monstera', 'leafy-plant', 'fern', 'cactus'].includes(name);
    const planter = new THREE.Box3();
    if (plant) piece.traverse(obj => {
      if (!(obj instanceof THREE.Mesh)) return;
      const pottery = ['Black', 'Grey'].includes((obj.material as THREE.Material).name.replace(/\.\d+$/, ''));
      obj.userData.apartmentCollision = pottery;
      if (pottery) {
        obj.geometry.computeBoundingBox();
        planter.union(obj.geometry.boundingBox!.clone().applyMatrix4(obj.matrixWorld));
      }
    });
    if (this.pickupRoot) { this.pickupRoot.add(piece); return piece; }
    piece.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      // Pack GLBs have one material per primitive and no animated nodes.
      const key = obj.geometry.uuid + obj.material.uuid;
      let batch = this.batches.get(key);
      if (!batch) {
        batch = { geo: obj.geometry, mat: obj.material, matrices: [], colors: [] };
        this.batches.set(key, batch);
      }
      batch.matrices.push(obj.matrixWorld.clone());
    });
    if (solid) {
      const c = Math.abs(Math.cos(yaw)),
        s = Math.abs(Math.sin(yaw));
      const coarse = this.nav.add(x, y + h / 2, z, w * c + d * s, h, w * s + d * c);
      if (plant && !planter.isEmpty()) {
        coarse.blocksToys = false;
        const center = planter.getCenter(new THREE.Vector3()), size = planter.getSize(new THREE.Vector3());
        this.nav.add(center.x, center.y, center.z, size.x, size.y, size.z).blocksPlayer = false;
      }
      if (name === 'sofa') {
        coarse.blocksToys = false;
        // Sofa placement faces the room; loose pillows sit above its seat, below the back.
        const part = (px: number, py: number, pz: number, pw: number, ph: number, pd: number) => {
          this.nav.add(px, py, pz, pw, ph, pd).blocksPlayer = false;
        };
        part(x, y + .204, z, w, .408, d);
        part(x, y + .72, z + .44, w, .48, .18);
        for (const side of [-1, 1]) part(x + side * (w / 2 - .09), y + .55, z, .18, .3, d);
      }
      if (y < 0.08) this.contact(x, z, (w * c + d * s) * 1.31, (w * s + d * c) * 1.32);
    }
    return piece;
  }

  flush() {
    for (const b of this.batches.values()) {
      const mesh = new THREE.InstancedMesh(b.geo, b.mat, b.matrices.length);
      b.matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
      b.colors.forEach((c, i) => mesh.setColorAt(i, c));
      mesh.computeBoundingSphere();
      this.root.add(mesh);
    }
    this.batches.clear();
  }
  dispose() {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) obj.dispose();
    });
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
