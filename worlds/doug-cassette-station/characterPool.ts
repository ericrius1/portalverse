import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createOrganicTailGeo } from './models';
import type { ResourceBag } from './city';
import type { DissolveFactors } from './worldState';
import type { CharacterPalette, CharacterRig } from './characters';

const PIVOT_NAMES = ['Head', 'Torso', 'ArmL', 'ArmR', 'LegL', 'LegR'] as const;
type PivotName = (typeof PIVOT_NAMES)[number];
type HumanBucket = 'coat' | 'body' | 'accent';

interface PivotTemplate {
  name: PivotName;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
  geometries: Partial<Record<HumanBucket, THREE.BufferGeometry>>;
}

interface BioAttachment {
  kind: 'cone' | 'capsule';
  localMatrix: THREE.Matrix4;
  color: THREE.Color;
}

interface PooledCharacterEntry {
  index: number;
  group: THREE.Group;
  pivots: Record<PivotName, THREE.Object3D>;
  tailPivot: THREE.Object3D | null;
  tailKind: 'fox' | 'cat' | 'wolf' | 'bunny' | null;
  tailColor: THREE.Color;
  umbrella: THREE.Group;
  coatColor: THREE.Color;
  accentColor: THREE.Color;
  wireColor: THREE.Color;
  bioAttachments: BioAttachment[];
  solidVisible: boolean;
  wireScale: number;
}

const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function normalizePivotGeo(
  src: THREE.BufferGeometry,
  relMatrix: THREE.Matrix4,
  bakeColor?: THREE.Color,
): THREE.BufferGeometry | null {
  if (!src.getAttribute('position')) return null;
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.applyMatrix4(relMatrix);
  if (relMatrix.determinant() < 0) {
    const pos = g.getAttribute('position');
    for (let i = 0; i < pos.count; i += 3) {
      const x1 = pos.getX(i + 1);
      const y1 = pos.getY(i + 1);
      const z1 = pos.getZ(i + 1);
      pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
      pos.setXYZ(i + 2, x1, y1, z1);
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
  } else if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const keepColor = Boolean(bakeColor);
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && !(keepColor && attrName === 'color')) {
      g.deleteAttribute(attrName);
    }
  }
  if (bakeColor) {
    const count = g.getAttribute('position').count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3] = bakeColor.r;
      arr[i * 3 + 1] = bakeColor.g;
      arr[i * 3 + 2] = bakeColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  }
  g.morphAttributes = {};
  return g;
}

/**
 * Extracts per-pivot geometry templates from `cyber_human.glb` split into 3 GPU-instancing
 * buckets (`coat` tinted by instanceColor, `body` with baked vertex colors, `accent` emissive
 * tinted by instanceColor) so ALL ~30+ characters in Sector 9 render in ~12 instanced draw calls!
 */
function buildHumanPivotTemplates(humanRoot: THREE.Object3D, res: ResourceBag): PivotTemplate[] {
  humanRoot.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(humanRoot.matrixWorld).invert();
  const templates: PivotTemplate[] = [];

  for (const pName of PIVOT_NAMES) {
    const pivot = humanRoot.getObjectByName(pName);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scl = new THREE.Vector3(1, 1, 1);
    const buckets: Record<HumanBucket, THREE.BufferGeometry[]> = {
      coat: [],
      body: [],
      accent: [],
    };

    if (pivot) {
      const rel = new THREE.Matrix4().multiplyMatrices(invRoot, pivot.matrixWorld);
      rel.decompose(pos, quat, scl);
      const invPivot = new THREE.Matrix4().copy(pivot.matrixWorld).invert();
      const localMat = new THREE.Matrix4();

      pivot.traverse(child => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
        if (!mat) return;
        localMat.multiplyMatrices(invPivot, mesh.matrixWorld);

        if (mat.name === 'TrenchCoat') {
          const g = normalizePivotGeo(mesh.geometry, localMat);
          if (g) buckets.coat.push(g);
        } else if (mat.name === 'NeonAccent') {
          const g = normalizePivotGeo(mesh.geometry, localMat);
          if (g) buckets.accent.push(g);
        } else {
          const col = mat.color ? mat.color.clone() : new THREE.Color('#334155');
          const g = normalizePivotGeo(mesh.geometry, localMat, col);
          if (g) buckets.body.push(g);
        }
      });
    }

    const geometries: Partial<Record<HumanBucket, THREE.BufferGeometry>> = {};
    for (const b of ['coat', 'body', 'accent'] as const) {
      const list = buckets[b];
      if (list.length === 0) continue;
      const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (list.length > 1) {
        for (const g of list) g.dispose();
      }
      if (merged) {
        merged.computeBoundingSphere();
        geometries[b] = res.geo(merged);
      }
    }

    templates.push({ name: pName, position: pos, quaternion: quat, scale: scl, geometries });
  }

  return templates;
}

/**
 * GPU-Instanced Character Rig Pool:
 * Renders all ~30+ articulated Blade Runner trenchcoat NPCs, Sims residents, street walkers,
 * commuters, scooter riders, Lamplighter K-612, and Static Spire hosts using shared GPU
 * `InstancedMesh`es for limbs, umbrellas, bio-hybrid ears/mohawks/tails, and wireframe dissolve
 * cages — cutting ~500+ individual character draw calls and ~270 cloned materials down to ~18!
 */
export class CharacterInstancePool {
  readonly group = new THREE.Group();
  private readonly templates: PivotTemplate[];
  private readonly entries: PooledCharacterEntry[] = [];
  private readonly res: ResourceBag;
  private finalized = false;

  private limbBatches: Array<{
    pivot: PivotName;
    bucket: HumanBucket;
    mesh: THREE.InstancedMesh;
  }> = [];

  private umbShaftInst: THREE.InstancedMesh | null = null;
  private umbDomeInst: THREE.InstancedMesh | null = null;
  private umbRimInst: THREE.InstancedMesh | null = null;
  private wireCageInst: THREE.InstancedMesh | null = null;

  private coneBioInst: THREE.InstancedMesh | null = null;
  private coneBioBindings: Array<{ entry: PooledCharacterEntry; localMatrix: THREE.Matrix4 }> = [];
  private capsuleBioInst: THREE.InstancedMesh | null = null;
  private capsuleBioBindings: Array<{ entry: PooledCharacterEntry; localMatrix: THREE.Matrix4 }> = [];

  private tailInsts: Partial<Record<'fox' | 'cat' | 'wolf' | 'bunny', {
    mesh: THREE.InstancedMesh;
    entries: PooledCharacterEntry[];
  }>> = {};

  private readonly tmpMat = new THREE.Matrix4();
  private readonly umbShaftLocal = new THREE.Matrix4().makeTranslation(0, 0.47, 0);
  private readonly umbDomeLocal = new THREE.Matrix4().makeTranslation(0, 0.86, 0);
  private readonly umbRimLocal = new THREE.Matrix4().makeTranslation(0, 0.74, 0);
  private readonly wireLocal = new THREE.Matrix4().makeTranslation(0, 0.9, 0);

  constructor(humanScene: THREE.Object3D, res: ResourceBag) {
    this.res = res;
    this.group.name = 'sector-9-instanced-characters';
    this.group.matrixAutoUpdate = false;
    this.group.updateMatrix();
    this.templates = buildHumanPivotTemplates(humanScene, res);
  }

  allocate(palette: CharacterPalette, includeWireframe = true): CharacterRig {
    const group = new THREE.Group();
    const pivots = {} as Record<PivotName, THREE.Object3D>;

    for (const tpl of this.templates) {
      const p = new THREE.Object3D();
      p.name = tpl.name;
      p.position.copy(tpl.position);
      p.quaternion.copy(tpl.quaternion);
      p.scale.copy(tpl.scale);
      group.add(p);
      pivots[tpl.name] = p;
    }

    const umbrella = new THREE.Group();
    umbrella.position.set(0.32, 1.14, 0.16);
    group.add(umbrella);

    const hairColor = new THREE.Color(palette.hair);
    const accentColor = new THREE.Color(palette.accent);
    const innerEarColor = new THREE.Color('#fda4af');
    const bioAttachments: BioAttachment[] = [];

    const pushBio = (
      kind: 'cone' | 'capsule',
      pos: [number, number, number],
      rot: [number, number, number],
      scale: [number, number, number],
      color: THREE.Color,
    ) => {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rot[0], rot[1], rot[2]));
      m.compose(new THREE.Vector3(pos[0], pos[1], pos[2]), q, new THREE.Vector3(scale[0], scale[1], scale[2]));
      bioAttachments.push({ kind, localMatrix: m, color });
    };

    let tailPivot: THREE.Object3D | null = null;
    let tailKind: 'fox' | 'cat' | 'wolf' | 'bunny' | null = null;

    if (palette.species === 'future-punk') {
      for (let s = 0; s < 5; s++) {
        pushBio(
          'cone',
          [0, 0.34 - s * 0.016, 0.07 - s * 0.055],
          [-0.35 + s * 0.16, 0, 0],
          [0.048, 0.22 - s * 0.014, 0.048],
          s % 2 === 0 ? accentColor : hairColor,
        );
      }
    } else if (palette.species === 'kitsune-hybrid') {
      pushBio('cone', [-0.1, 0.35, 0.01], [0.08, 0, 0.24], [0.068, 0.28, 0.068], hairColor);
      pushBio('cone', [-0.1, 0.33, 0.035], [0.08, 0, 0.24], [0.036, 0.18, 0.036], innerEarColor);
      pushBio('cone', [0.1, 0.35, 0.01], [0.08, 0, -0.24], [0.068, 0.28, 0.068], hairColor);
      pushBio('cone', [0.1, 0.33, 0.035], [0.08, 0, -0.24], [0.036, 0.18, 0.036], innerEarColor);
      tailKind = 'fox';
    } else if (palette.species === 'neko-hybrid') {
      pushBio('cone', [-0.1, 0.32, 0.02], [0.12, 0, 0.3], [0.058, 0.19, 0.058], hairColor);
      pushBio('cone', [-0.1, 0.31, 0.04], [0.12, 0, 0.3], [0.032, 0.13, 0.032], innerEarColor);
      pushBio('cone', [0.1, 0.32, 0.02], [0.12, 0, -0.3], [0.058, 0.19, 0.058], hairColor);
      pushBio('cone', [0.1, 0.31, 0.04], [0.12, 0, -0.3], [0.032, 0.13, 0.032], innerEarColor);
      tailKind = 'cat';
    } else if (palette.species === 'okami-hybrid') {
      pushBio('cone', [-0.1, 0.34, 0], [-0.06, 0, 0.16], [0.064, 0.24, 0.064], hairColor);
      pushBio('cone', [0.1, 0.34, 0], [-0.06, 0, -0.16], [0.064, 0.24, 0.064], hairColor);
      tailKind = 'wolf';
    } else {
      pushBio('capsule', [-0.085, 0.48, 0], [-0.1, 0, 0.16], [1, 1, 1], hairColor);
      pushBio('capsule', [0.095, 0.46, 0.03], [0.22, 0, -0.26], [1, 1, 1], hairColor);
      tailKind = 'bunny';
    }

    if (tailKind) {
      tailPivot = new THREE.Object3D();
      tailPivot.position.set(0, tailKind === 'bunny' ? -0.16 : -0.14, tailKind === 'bunny' ? -0.18 : -0.16);
      pivots.Torso.add(tailPivot);
    }

    const entry: PooledCharacterEntry = {
      index: this.entries.length,
      group,
      pivots,
      tailPivot,
      tailKind,
      tailColor: hairColor,
      umbrella,
      coatColor: new THREE.Color(palette.jacket),
      accentColor,
      wireColor: new THREE.Color(palette.wireColor),
      bioAttachments,
      solidVisible: true,
      wireScale: 0,
    };
    this.entries.push(entry);

    return {
      group,
      leftLeg: pivots.LegL,
      rightLeg: pivots.LegR,
      leftArm: pivots.ArmL,
      rightArm: pivots.ArmR,
      tail: tailPivot as THREE.Mesh | null,
      umbrella,
      applyDissolve(f: DissolveFactors) {
        group.visible = f.visible;
        entry.solidVisible = f.visible && f.solidOpacity > 0.32;
        entry.wireScale = includeWireframe && f.visible && f.wireOpacity > 0.05
          ? 0.9 + f.wireOpacity * 0.16
          : 0;
      },
    };
  }

  /**
   * Builds the exact-sized `InstancedMesh` batches once all characters across `characters.ts`,
   * `skySpire.ts`, and `littlePrinceAndTraffic.ts` have been allocated.
   */
  finalize(): void {
    if (this.finalized) return;
    this.finalized = true;
    const count = this.entries.length;
    if (count === 0) return;

    const coatMat = this.res.mat(new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.44,
      metalness: 0.24,
      envMapIntensity: 1.55,
    }));
    const bodyMat = this.res.mat(new THREE.MeshStandardMaterial({
      color: '#ffffff',
      vertexColors: true,
      roughness: 0.52,
      metalness: 0.36,
      envMapIntensity: 1.45,
    }));
    const accentMat = this.res.mat(new THREE.MeshBasicMaterial({
      color: '#ffffff',
      toneMapped: false,
    }));

    // 1. Articulated limb InstancedMeshes (~10-12 draw calls for ALL 30+ characters!)
    for (const tpl of this.templates) {
      for (const bucket of ['coat', 'body', 'accent'] as const) {
        const geo = tpl.geometries[bucket];
        if (!geo) continue;
        const mat = bucket === 'coat' ? coatMat : bucket === 'body' ? bodyMat : accentMat;
        const inst = new THREE.InstancedMesh(geo, mat, count);
        inst.frustumCulled = false;
        inst.matrixAutoUpdate = false;
        inst.updateMatrix();
        if (bucket === 'coat') {
          for (let i = 0; i < count; i++) inst.setColorAt(i, this.entries[i].coatColor);
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        } else if (bucket === 'accent') {
          for (let i = 0; i < count; i++) inst.setColorAt(i, this.entries[i].accentColor);
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        }
        this.group.add(inst);
        this.limbBatches.push({ pivot: tpl.name, bucket, mesh: inst });
      }
    }

    // 2. Shared Instanced Umbrellas (3 draw calls total!)
    const chromeMat = this.res.mat(new THREE.MeshStandardMaterial({
      color: '#cbd5e1',
      metalness: 0.92,
      roughness: 0.16,
      envMapIntensity: 1.6,
    }));
    const umbDomeMat = this.res.mat(new THREE.MeshStandardMaterial({
      color: '#ffffff',
      emissive: '#38bdf8',
      emissiveIntensity: 0.28,
      roughness: 0.12,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
    }));
    const shaftGeo = this.res.geo(new THREE.CylinderGeometry(0.013, 0.013, 0.94, 6));
    const domeGeo = this.res.geo(new THREE.ConeGeometry(0.64, 0.24, 12, 1, true));
    const rimGeo = this.res.geo(new THREE.TorusGeometry(0.635, 0.012, 5, 16).rotateX(Math.PI / 2));

    this.umbShaftInst = new THREE.InstancedMesh(shaftGeo, chromeMat, count);
    this.umbDomeInst = new THREE.InstancedMesh(domeGeo, umbDomeMat, count);
    this.umbRimInst = new THREE.InstancedMesh(rimGeo, accentMat, count);
    for (const inst of [this.umbShaftInst, this.umbDomeInst, this.umbRimInst]) {
      inst.frustumCulled = false;
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      this.group.add(inst);
    }
    for (let i = 0; i < count; i++) {
      this.umbDomeInst.setColorAt(i, this.entries[i].accentColor);
      this.umbRimInst.setColorAt(i, this.entries[i].accentColor);
    }
    if (this.umbDomeInst.instanceColor) this.umbDomeInst.instanceColor.needsUpdate = true;
    if (this.umbRimInst.instanceColor) this.umbRimInst.instanceColor.needsUpdate = true;

    // 3. Shared Instanced Bio-Hybrid Ears / Mohawks (2 draw calls total!)
    const bioMat = this.res.mat(new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.54,
      envMapIntensity: 1.25,
    }));
    const coneColors: THREE.Color[] = [];
    const capColors: THREE.Color[] = [];
    for (const entry of this.entries) {
      for (const att of entry.bioAttachments) {
        if (att.kind === 'cone') {
          this.coneBioBindings.push({ entry, localMatrix: att.localMatrix });
          coneColors.push(att.color);
        } else {
          this.capsuleBioBindings.push({ entry, localMatrix: att.localMatrix });
          capColors.push(att.color);
        }
      }
    }
    if (this.coneBioBindings.length > 0) {
      const unitCone = this.res.geo(new THREE.ConeGeometry(1, 1, 6));
      this.coneBioInst = new THREE.InstancedMesh(unitCone, bioMat, this.coneBioBindings.length);
      this.coneBioInst.frustumCulled = false;
      this.coneBioInst.matrixAutoUpdate = false;
      this.coneBioInst.updateMatrix();
      for (let i = 0; i < coneColors.length; i++) this.coneBioInst.setColorAt(i, coneColors[i]);
      if (this.coneBioInst.instanceColor) this.coneBioInst.instanceColor.needsUpdate = true;
      this.group.add(this.coneBioInst);
    }
    if (this.capsuleBioBindings.length > 0) {
      const capGeo = this.res.geo(new THREE.CapsuleGeometry(0.038, 0.34, 5, 8));
      this.capsuleBioInst = new THREE.InstancedMesh(capGeo, bioMat, this.capsuleBioBindings.length);
      this.capsuleBioInst.frustumCulled = false;
      this.capsuleBioInst.matrixAutoUpdate = false;
      this.capsuleBioInst.updateMatrix();
      for (let i = 0; i < capColors.length; i++) this.capsuleBioInst.setColorAt(i, capColors[i]);
      if (this.capsuleBioInst.instanceColor) this.capsuleBioInst.instanceColor.needsUpdate = true;
      this.group.add(this.capsuleBioInst);
    }

    // 4. Shared Instanced Organic Tails (up to 4 draw calls total!)
    const tailGroups: Record<'fox' | 'cat' | 'wolf' | 'bunny', PooledCharacterEntry[]> = {
      fox: [],
      cat: [],
      wolf: [],
      bunny: [],
    };
    for (const entry of this.entries) {
      if (entry.tailKind) tailGroups[entry.tailKind].push(entry);
    }
    const tailGeos: Record<'fox' | 'cat' | 'wolf' | 'bunny', () => THREE.BufferGeometry> = {
      fox: () => this.res.geo(createOrganicTailGeo(0.76, 0.12, 0.9)),
      cat: () => this.res.geo(createOrganicTailGeo(0.68, 0.048, 1.2)),
      wolf: () => this.res.geo(createOrganicTailGeo(0.58, 0.105, 0.5)),
      bunny: () => this.res.geo(new THREE.SphereGeometry(0.11, 10, 8)),
    };
    for (const kind of ['fox', 'cat', 'wolf', 'bunny'] as const) {
      const list = tailGroups[kind];
      if (list.length === 0) continue;
      const inst = new THREE.InstancedMesh(tailGeos[kind](), bioMat, list.length);
      inst.frustumCulled = false;
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      for (let i = 0; i < list.length; i++) inst.setColorAt(i, list[i].tailColor);
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.group.add(inst);
      this.tailInsts[kind] = { mesh: inst, entries: list };
    }

    // 5. Shared Wireframe Polygon Dissolve Cages (1 draw call for all dissolving characters!)
    const wireMat = this.res.mat(new THREE.MeshBasicMaterial({
      color: '#ffffff',
      wireframe: true,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }));
    const wireGeo = this.res.geo(new THREE.CylinderGeometry(0.32, 0.38, 1.72, 7, 3));
    this.wireCageInst = new THREE.InstancedMesh(wireGeo, wireMat, count);
    this.wireCageInst.frustumCulled = false;
    this.wireCageInst.matrixAutoUpdate = false;
    this.wireCageInst.updateMatrix();
    for (let i = 0; i < count; i++) this.wireCageInst.setColorAt(i, this.entries[i].wireColor);
    if (this.wireCageInst.instanceColor) this.wireCageInst.instanceColor.needsUpdate = true;
    this.group.add(this.wireCageInst);
  }

  /**
   * Syncs all pooled character `InstancedMesh` matrices from their lightweight `Object3D` pivots.
   * Typically ~30 characters × 6 pivots = ~180 matrix copies (< 0.08 ms/frame!).
   */
  syncMatrices(): void {
    if (!this.finalized) this.finalize();
    const count = this.entries.length;
    if (count === 0) return;

    // Update lightweight pivot hierarchies (including moving parents like cyber-scooters)
    for (let i = 0; i < count; i++) {
      const e = this.entries[i];
      if (e.group.visible) {
        if (e.group.parent && e.group.parent.matrixAutoUpdate) {
          e.group.parent.updateMatrixWorld(false);
        }
        e.group.updateMatrixWorld(true);
      }
    }

    // 1. Limbs
    for (let b = 0; b < this.limbBatches.length; b++) {
      const batch = this.limbBatches[b];
      for (let i = 0; i < count; i++) {
        const e = this.entries[i];
        if (e.solidVisible && e.group.visible) {
          batch.mesh.setMatrixAt(i, e.pivots[batch.pivot].matrixWorld);
        } else {
          batch.mesh.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      batch.mesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Umbrellas
    if (this.umbShaftInst && this.umbDomeInst && this.umbRimInst) {
      for (let i = 0; i < count; i++) {
        const e = this.entries[i];
        if (e.solidVisible && e.group.visible && e.umbrella.visible) {
          this.tmpMat.multiplyMatrices(e.umbrella.matrixWorld, this.umbShaftLocal);
          this.umbShaftInst.setMatrixAt(i, this.tmpMat);
          this.tmpMat.multiplyMatrices(e.umbrella.matrixWorld, this.umbDomeLocal);
          this.umbDomeInst.setMatrixAt(i, this.tmpMat);
          this.tmpMat.multiplyMatrices(e.umbrella.matrixWorld, this.umbRimLocal);
          this.umbRimInst.setMatrixAt(i, this.tmpMat);
        } else {
          this.umbShaftInst.setMatrixAt(i, ZERO_MATRIX);
          this.umbDomeInst.setMatrixAt(i, ZERO_MATRIX);
          this.umbRimInst.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      this.umbShaftInst.instanceMatrix.needsUpdate = true;
      this.umbDomeInst.instanceMatrix.needsUpdate = true;
      this.umbRimInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Bio-parts (ears & mohawk spikes)
    if (this.coneBioInst) {
      for (let i = 0; i < this.coneBioBindings.length; i++) {
        const bind = this.coneBioBindings[i];
        const e = bind.entry;
        if (e.solidVisible && e.group.visible) {
          this.tmpMat.multiplyMatrices(e.pivots.Head.matrixWorld, bind.localMatrix);
          this.coneBioInst.setMatrixAt(i, this.tmpMat);
        } else {
          this.coneBioInst.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      this.coneBioInst.instanceMatrix.needsUpdate = true;
    }
    if (this.capsuleBioInst) {
      for (let i = 0; i < this.capsuleBioBindings.length; i++) {
        const bind = this.capsuleBioBindings[i];
        const e = bind.entry;
        if (e.solidVisible && e.group.visible) {
          this.tmpMat.multiplyMatrices(e.pivots.Head.matrixWorld, bind.localMatrix);
          this.capsuleBioInst.setMatrixAt(i, this.tmpMat);
        } else {
          this.capsuleBioInst.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      this.capsuleBioInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Tails
    for (const kind of ['fox', 'cat', 'wolf', 'bunny'] as const) {
      const slot = this.tailInsts[kind];
      if (!slot) continue;
      for (let i = 0; i < slot.entries.length; i++) {
        const e = slot.entries[i];
        if (e.solidVisible && e.group.visible && e.tailPivot) {
          slot.mesh.setMatrixAt(i, e.tailPivot.matrixWorld);
        } else {
          slot.mesh.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      slot.mesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Wireframe polygon dissolve cages
    if (this.wireCageInst) {
      for (let i = 0; i < count; i++) {
        const e = this.entries[i];
        if (e.wireScale > 0 && e.group.visible) {
          this.tmpMat.multiplyMatrices(e.group.matrixWorld, this.wireLocal);
          this.wireCageInst.setMatrixAt(i, this.tmpMat);
        } else {
          this.wireCageInst.setMatrixAt(i, ZERO_MATRIX);
        }
      }
      this.wireCageInst.instanceMatrix.needsUpdate = true;
    }
  }

  getCharacterCount(): number {
    return this.entries.length;
  }

  getDrawCallCount(): number {
    return this.group.children.length;
  }
}
