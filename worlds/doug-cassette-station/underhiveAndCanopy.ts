import * as THREE from 'three/webgpu';
import { breathe } from '@portalverse/core/rooms/kit';
import {
  SUB_1_Y,
  SUB_2_Y,
  SUB_CISTERN_POS,
  SUB_TURBINE_VALVE_POS,
  addRoomWallColliders,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import type { BlenderAssetPack, ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import {
  buildInstancedGltfGroup,
  mergeStaticMeshesInGroup,
  type GltfInstanceCollector,
} from './perfBatch';
import type { SignAtlasHandle } from './signAtlas';

export interface UnderhiveAndCanopyHandle {
  triggerCisternListen: () => string;
  triggerSumpValve: () => string;
  setLightingElevation: (playerY: number) => void;
  update: (dt: number, elapsed: number) => void;
}

function makeIndustrialSign(
  res: ResourceBag,
  w: number,
  h: number,
  bg: string,
  border: string,
  lines: Array<{ text: string; color: string; size: number; y: number }>,
  scale = 1,
): THREE.CanvasTexture {
  const cw = Math.max(64, Math.round(w * scale));
  const ch = Math.max(64, Math.round(h * scale));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = border;
    ctx.lineWidth = Math.max(2, Math.round(6 * scale));
    ctx.strokeRect(5 * scale, 5 * scale, cw - 10 * scale, ch - 10 * scale);
    // Subtle dystopian grime scanlines
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < ch; y += Math.max(3, Math.round(5 * scale))) {
      ctx.fillRect(0, y, cw, 1);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const l of lines) {
      ctx.fillStyle = l.color;
      ctx.font = `bold ${Math.max(10, Math.round(l.size * scale))}px monospace`;
      ctx.fillText(l.text, cw / 2, l.y * scale);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return res.tex(tex);
}

/**
 * Necromunda × Blade Runner Underhive & Overhead Infrastructure Warren:
 * 1. Dense chaotic overhead hive-canopy (`Y = 7.8m..34m`): sculpted Blender X-braced pipe-gantry
 *    bridges, giant rusted pipes, I-beam trusses, cantilevered shipping-container habs, skewed
 *    maintenance catwalks & ventilation ducts so only narrow slivers of sky peek through.
 * 2. Three physical hooded subway/sewer descent staircases cutting through the street down to
 *    Sub-Level 1 (`-4.2 m`) with airtight retaining walls and clear wayfinding signs.
 * 3. Interconnected Sub-Level 1 (`-4.2 m`) Underhive Subway Spine, West Collector, 3 Cross-Galleries,
 *    Black-Market Cyber-Ripper & Ramen Nook, Sleeper Bunks Camp, and Subterranean B-612 Cistern.
 * 4. Sub-Level 1 -> Sub-Level 2 (`-8.4 m`) Steel Sump Ramp into the Deep Geothermal Turbine Hall
 *    & Contraband Vault with rotating giant cooling fan and interactive pressure relief valve.
 * 5. Block 32 Glitch Frontier warning gantries at X = ±24.5 along the East-West boulevard.
 */
export async function buildUnderhiveAndCanopy(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  pbr: CityPbrMaterialPack,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  signAtlas?: SignAtlasHandle,
  gltfCollector?: GltfInstanceCollector,
): Promise<UnderhiveAndCanopyHandle> {
  const sScale = perf.signScale;
  const g = new THREE.Group();
  g.name = 'necromunda-underhive-and-canopy';
  root.add(g);

  const grateMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#2b323c',
    roughness: 0.74,
    metalness: 0.78,
  }));
  const darkMetal = res.mat(new THREE.MeshStandardMaterial({
    color: '#181e27',
    roughness: 0.62,
    metalness: 0.82,
  }));
  const hazardYellow = res.mat(new THREE.MeshStandardMaterial({
    color: '#b45309',
    emissive: '#92400e',
    emissiveIntensity: 0.55,
    roughness: 0.55,
  }));
  const sodiumGlow = res.mat(new THREE.MeshStandardMaterial({
    color: '#fde68a',
    emissive: '#d97706',
    emissiveIntensity: 2.1,
  }));
  const tealGlow = res.mat(new THREE.MeshStandardMaterial({
    color: '#5eead4',
    emissive: '#0d9488',
    emissiveIntensity: 1.9,
  }));
  const rustAmberGlow = res.mat(new THREE.MeshStandardMaterial({
    color: '#fdba74',
    emissive: '#c2410c',
    emissiveIntensity: 1.95,
  }));
  const crimsonHazard = res.mat(new THREE.MeshStandardMaterial({
    color: '#fca5a5',
    emissive: '#b91c1c',
    emissiveIntensity: 2.1,
  }));
  const runoffWaterMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#0c4a4e',
    emissive: '#0f766e',
    emissiveIntensity: 0.75,
    roughness: 0.14,
    metalness: 0.35,
  }));
  const cisternWaterMat = res.mat(new THREE.MeshStandardMaterial({
    color: '#0e7490',
    emissive: '#22d3ee',
    emissiveIntensity: 1.15,
    roughness: 0.1,
    metalness: 0.25,
  }));

  const addBox = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
  ) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 1. NECROMUNDA OVERHEAD INFRASTRUCTURE MAZE ("ONLY SLIVERS OF SKY VISIBLE")
  //    Stacked girders, giant pipes, skewed catwalks, ventilation ducts &
  //    cantilevered shipping-container habs crisscrossing Y = 8.4 m .. 33 m!
  //    (Leaves 2F Sky-Bridges, 3F Roof & Static Spire 100% unobstructed!)
  // =========================================================================
  const canopyGroup = new THREE.Group();
  canopyGroup.name = 'necromunda-overhead-canopy';
  g.add(canopyGroup);

  const beamGeo = res.geo(new THREE.BoxGeometry(1, 1, 1));
  const pipeGeo = res.geo(new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2));

  // Heavy I-beam overhead truss bridges crisscrossing both avenues at chaotic skewed angles
  const trussSpecs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; ry: number; rust: boolean }> = [
    // Over North & South Avenues (framing jagged sky slivers above the crosswalk!)
    { x: 0, y: 9.8, z: 22.5, sx: 18.5, sy: 0.75, sz: 1.8, ry: 0.14, rust: true },
    { x: -1.5, y: 12.6, z: 16.0, sx: 22.0, sy: 0.9, sz: 2.2, ry: -0.22, rust: false },
    { x: 0.8, y: 14.8, z: 7.2, sx: 26.0, sy: 1.1, sz: 2.6, ry: 0.18, rust: true },
    { x: -0.6, y: 11.4, z: -2.0, sx: 28.0, sy: 0.85, sz: 2.4, ry: -0.12, rust: false },
    { x: 1.2, y: 16.4, z: -7.5, sx: 25.0, sy: 1.15, sz: 2.8, ry: 0.25, rust: true },
    { x: 0, y: 12.2, z: -18.5, sx: 21.0, sy: 0.85, sz: 2.0, ry: -0.16, rust: false },
    { x: -0.8, y: 14.2, z: -26.2, sx: 20.0, sy: 0.95, sz: 2.4, ry: 0.21, rust: true },
    { x: 0.4, y: 10.6, z: 31.0, sx: 17.5, sy: 0.7, sz: 1.7, ry: -0.18, rust: true },
    // High-tier cathedral megastructure cross-ribs (Y = 19m..30m, casting towering hive silhouettes!)
    { x: -2.0, y: 20.5, z: 10.5, sx: 34.0, sy: 1.5, sz: 3.2, ry: -0.28, rust: true },
    { x: 1.5, y: 23.2, z: -4.2, sx: 36.0, sy: 1.6, sz: 3.4, ry: 0.19, rust: false },
    { x: -1.0, y: 25.8, z: -16.5, sx: 32.0, sy: 1.4, sz: 3.0, ry: -0.14, rust: true },
    { x: 0.5, y: 28.4, z: 2.5, sx: 38.0, sy: 1.7, sz: 3.6, ry: 0.31, rust: false },
    // Over East & West Boulevards (forming dense industrial tunnels down the cross-road!)
    { x: -15.5, y: 10.2, z: 0.5, sx: 2.4, sy: 0.85, sz: 18.5, ry: 0.15, rust: true },
    { x: 15.8, y: 10.8, z: -0.5, sx: 2.4, sy: 0.9, sz: 18.5, ry: -0.18, rust: false },
    { x: -19.0, y: 16.2, z: 0.0, sx: 3.0, sy: 1.25, sz: 24.0, ry: -0.12, rust: true },
    { x: 19.2, y: 15.6, z: 0.0, sx: 3.0, sy: 1.2, sz: 24.0, ry: 0.14, rust: false },
    { x: -26.5, y: 13.8, z: 0.0, sx: 2.8, sy: 1.1, sz: 22.0, ry: 0.22, rust: true },
    { x: 26.5, y: 14.4, z: 0.0, sx: 2.8, sy: 1.1, sz: 22.0, ry: -0.22, rust: false },
  ];

  const rustTrussCount = trussSpecs.filter(t => t.rust).length;
  const steelTrussCount = trussSpecs.length - rustTrussCount;
  const rustTrussInst = new THREE.InstancedMesh(beamGeo, pbr.rustIron, rustTrussCount);
  const steelTrussInst = new THREE.InstancedMesh(beamGeo, pbr.steel, steelTrussCount);
  const dummy = new THREE.Object3D();
  let ri = 0;
  let si = 0;
  for (const t of trussSpecs) {
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(0, t.ry, 0);
    dummy.scale.set(t.sx, t.sy, t.sz);
    dummy.updateMatrix();
    if (t.rust) rustTrussInst.setMatrixAt(ri++, dummy.matrix);
    else steelTrussInst.setMatrixAt(si++, dummy.matrix);
  }
  rustTrussInst.instanceMatrix.needsUpdate = true;
  steelTrussInst.instanceMatrix.needsUpdate = true;
  canopyGroup.add(rustTrussInst, steelTrussInst);

  // Giant rusted overhead coolant conduit pipes & ventilation manifolds crisscrossing the canyons!
  const pipeSpecs: Array<{ x: number; y: number; z: number; r: number; len: number; ry: number; rz: number }> = [
    { x: -1.0, y: 8.6, z: 13.5, r: 0.44, len: 22, ry: 0.08, rz: 0.04 },
    { x: 0.5, y: 9.2, z: 4.5, r: 0.52, len: 25, ry: -0.15, rz: -0.03 },
    { x: -0.5, y: 8.9, z: -4.8, r: 0.48, len: 24, ry: 0.12, rz: 0.05 },
    { x: 1.0, y: 13.4, z: -12.8, r: 0.62, len: 26, ry: -0.2, rz: -0.04 },
    { x: 0.0, y: 11.2, z: -22.5, r: 0.5, len: 20, ry: 0.18, rz: 0.03 },
    { x: -12.0, y: 14.5, z: 1.0, r: 0.58, len: 24, ry: Math.PI * 0.46, rz: 0.04 },
    { x: 13.5, y: 13.8, z: -1.0, r: 0.55, len: 24, ry: Math.PI * 0.54, rz: -0.04 },
    { x: -2.0, y: 18.6, z: 1.5, r: 0.72, len: 32, ry: 0.28, rz: 0.02 },
    { x: 2.0, y: 21.8, z: -9.5, r: 0.78, len: 34, ry: -0.32, rz: -0.02 },
    { x: -1.5, y: 17.2, z: 24.0, r: 0.54, len: 22, ry: -0.18, rz: 0.03 },
  ];
  const pipeInst = new THREE.InstancedMesh(pipeGeo, pbr.rustIron, pipeSpecs.length);
  pipeSpecs.forEach((p, idx) => {
    dummy.position.set(p.x, p.y, p.z);
    dummy.rotation.set(0, p.ry, p.rz);
    dummy.scale.set(p.len, p.r, p.r);
    dummy.updateMatrix();
    pipeInst.setMatrixAt(idx, dummy.matrix);
  });
  pipeInst.instanceMatrix.needsUpdate = true;
  canopyGroup.add(pipeInst);

  // Cantilevered Necromunda shipping-container hab-pods bolted onto building flanks high overhead!
  const habPodSpecs: Array<{ x: number; y: number; z: number; w: number; h: number; d: number; ry: number; glow: THREE.Material }> = [
    { x: -6.4, y: 10.6, z: 12.2, w: 4.8, h: 2.6, d: 3.1, ry: 0.06, glow: sodiumGlow },
    { x: 6.2, y: 11.4, z: 11.8, w: 4.6, h: 2.5, d: 3.0, ry: -0.08, glow: tealGlow },
    { x: -6.2, y: 12.0, z: 24.5, w: 4.5, h: 2.6, d: 3.4, ry: 0.05, glow: rustAmberGlow },
    { x: 6.4, y: 10.2, z: -22.8, w: 4.8, h: 2.6, d: 3.2, ry: -0.06, glow: sodiumGlow },
    { x: -6.4, y: 11.8, z: -23.4, w: 4.6, h: 2.5, d: 3.2, ry: 0.09, glow: crimsonHazard },
    { x: 6.2, y: 13.6, z: -14.2, w: 4.8, h: 2.7, d: 3.2, ry: -0.05, glow: tealGlow },
    { x: -16.8, y: 13.2, z: -5.2, w: 4.4, h: 2.5, d: 3.6, ry: 0.12, glow: sodiumGlow },
    { x: 16.8, y: 12.6, z: 5.4, w: 4.4, h: 2.5, d: 3.6, ry: -0.1, glow: rustAmberGlow },
  ];
  for (const pod of habPodSpecs) {
    const pGrp = new THREE.Group();
    pGrp.position.set(pod.x, pod.y, pod.z);
    pGrp.rotation.y = pod.ry;
    addBox(pGrp, pod.w, pod.h, pod.d, 0, 0, 0, pbr.grimeConcrete);
    addBox(pGrp, pod.w + 0.14, 0.22, pod.d + 0.14, 0, pod.h * 0.5, 0, pbr.rustIron);
    // Grimy recessed glowing slit window facing the canyon
    addBox(pGrp, 0.12, 0.55, pod.d * 0.58, (pod.x < 0 ? 1 : -1) * (pod.w * 0.5 + 0.02), 0.12, 0, pod.glow);
    // Steel diagonal support struts anchoring it back to the megatower
    addBox(pGrp, pod.w * 0.65, 0.18, 0.18, (pod.x < 0 ? -0.8 : 0.8), -pod.h * 0.5 - 0.55, -pod.d * 0.35, pbr.rustIron);
    addBox(pGrp, pod.w * 0.65, 0.18, 0.18, (pod.x < 0 ? -0.8 : 0.8), -pod.h * 0.5 - 0.55, pod.d * 0.35, pbr.rustIron);
    canopyGroup.add(pGrp);
  }

  // Hanging overhead industrial sodium cage lamps beneath the canopy trusses
  const canopyLampCoords: ReadonlyArray<[number, number, number]> = [
    [0, 9.2, 22.5], [0, 10.8, -2.0], [0, 11.6, -18.5], [-15.5, 9.6, 0.5], [15.8, 10.2, -0.5], [0, 10.0, 31.0],
  ];
  const cageLampInst = new THREE.InstancedMesh(res.geo(new THREE.BoxGeometry(0.95, 0.16, 0.38)), sodiumGlow, canopyLampCoords.length);
  canopyLampCoords.forEach(([lx, ly, lz], i) => {
    dummy.position.set(lx, ly, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    cageLampInst.setMatrixAt(i, dummy.matrix);
  });
  cageLampInst.instanceMatrix.needsUpdate = true;
  canopyGroup.add(cageLampInst);

  // 8 GPU-Instanced Sculpted Blender 4.0 `underhive_pipe_gantry.glb` overhead X-braced pipe bridges (5 draw calls total!)
  const gantrySpecs: ReadonlyArray<{ x: number; y: number; z: number; ry: number; sx: number }> = [
    { x: 0.0, y: 9.6, z: -26.4, ry: 0.05, sx: 1.15 },
    { x: 0.0, y: 14.4, z: -15.2, ry: -0.06, sx: 1.25 },
    { x: 0.0, y: 11.4, z: 14.8, ry: 0.07, sx: 1.15 },
    { x: 0.0, y: 13.8, z: 26.8, ry: -0.05, sx: 1.18 },
    { x: -16.4, y: 11.2, z: 0.0, ry: Math.PI / 2 + 0.04, sx: 1.12 },
    { x: 16.6, y: 11.8, z: 0.0, ry: Math.PI / 2 - 0.05, sx: 1.12 },
    { x: -26.8, y: 15.2, z: 0.0, ry: Math.PI / 2 - 0.06, sx: 1.24 },
    { x: 26.8, y: 15.6, z: 0.0, ry: Math.PI / 2 + 0.05, sx: 1.24 },
  ];
  const gantryCount = perf.isIPhone ? 4 : gantrySpecs.length;
  if (gltfCollector) {
    gltfCollector.pipeGantry.push(...gantrySpecs.slice(0, gantryCount));
  } else {
    canopyGroup.add(
      buildInstancedGltfGroup(
        assets.pipeGantry.scene,
        gantrySpecs.slice(0, gantryCount),
        'instanced-pipe-gantries',
      ),
    );
  }

  await breathe();

  // =========================================================================
  // 2. THREE HOODED STREET <-> SUB-LEVEL 1 (-4.2 m) DESCENT STAIRWELLS!
  //    Each matches UNDERGROUND_OPENINGS & STAIR_RAMPS (U1, U2, U3) exactly,
  //    with 3-sided airtight retaining walls so players never clip or fall!
  // =========================================================================
  const buildUndergroundStairwell = (spec: {
    id: string;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    topX: number;
    botX: number;
    topY: number;
    botY: number;
    label: string;
    hooded: boolean;
  }) => {
    const swGroup = new THREE.Group();
    swGroup.name = `underhive-stair-${spec.id}`;
    const spanZ = spec.maxZ - spec.minZ;
    const midZ = (spec.minZ + spec.maxZ) * 0.5;
    const steps = 18;

    // Concrete treads descending smoothly from topY -> botY
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sx = spec.topX + (spec.botX - spec.topX) * t;
      const sy = spec.topY + (spec.botY - spec.topY) * t;
      const treadW = Math.abs(spec.botX - spec.topX) / steps + 0.08;
      addBox(swGroup, treadW, 0.22, spanZ - 0.16, sx, sy - 0.11, midZ, pbr.grimeConcrete);
      // Gritty dim-amber anti-slip nosing strip on every other step
      if (i % 2 === 0) {
        addBox(swGroup, 0.05, 0.03, spanZ - 0.24, sx + Math.sign(spec.topX - spec.botX) * (treadW * 0.42), sy + 0.01, midZ, hazardYellow);
      }
    }

    // Solid concrete retaining side walls (North & South of the stairwell shaft)
    const wallLen = Math.abs(spec.maxX - spec.minX) + 0.4;
    const midX = (spec.minX + spec.maxX) * 0.5;
    const wallH = (spec.topY + 1.05) - (spec.botY - 0.2);
    const wallMidY = (spec.topY + 1.05 + spec.botY - 0.2) * 0.5;
    addBox(swGroup, wallLen, wallH, 0.26, midX, wallMidY, spec.minZ - 0.1, pbr.grimeConcrete);
    addBox(swGroup, wallLen, wallH, 0.26, midX, wallMidY, spec.maxZ + 0.1, pbr.grimeConcrete);
    // Street-level concrete safety parapet at the closed far end (over botX) so street walkers never walk into the drop!
    addBox(swGroup, 0.28, 1.15, spanZ + 0.46, spec.botX - Math.sign(spec.topX - spec.botX) * 0.25, spec.topY + 0.52, midZ, pbr.grimeConcrete);
    addBox(swGroup, 0.32, 0.1, spanZ + 0.48, spec.botX - Math.sign(spec.topX - spec.botX) * 0.25, spec.topY + 1.1, midZ, hazardYellow);

    // Airtight colliders for North/South retaining walls (full height from botY -> topY + 1.1)
    solids.boxes.push(
      { minX: spec.minX - 0.15, maxX: spec.maxX + 0.15, minZ: spec.minZ - 0.28, maxZ: spec.minZ + 0.06, minY: spec.botY - 0.2, maxY: spec.topY + 1.15 },
      { minX: spec.minX - 0.15, maxX: spec.maxX + 0.15, minZ: spec.maxZ - 0.06, maxZ: spec.maxZ + 0.28, minY: spec.botY - 0.2, maxY: spec.topY + 1.15 },
      // Far-end street guardrail ONLY above Y = topY - 0.6 so bottom underground exit remains 100% open!
      {
        minX: spec.botX - Math.sign(spec.topX - spec.botX) * 0.42 - 0.15,
        maxX: spec.botX - Math.sign(spec.topX - spec.botX) * 0.42 + 0.15,
        minZ: spec.minZ - 0.2,
        maxZ: spec.maxZ + 0.2,
        minY: spec.topY - 0.5,
        maxY: spec.topY + 1.3,
      },
    );

    // Hooded corrugated industrial subway entrance roof + glowing wayfinding sign above the open entry!
    if (spec.hooded) {
      const signFace = Math.sign(spec.topX - spec.botX);
      addBox(swGroup, wallLen * 0.65, 0.16, spanZ + 0.52, midX - signFace * 0.5, spec.topY + 2.65, midZ, pbr.rustIron);
      addBox(swGroup, 0.16, 2.65, 0.16, spec.topX, spec.topY + 1.32, spec.minZ - 0.1, pbr.steel);
      addBox(swGroup, 0.16, 2.65, 0.16, spec.topX, spec.topY + 1.32, spec.maxZ + 0.1, pbr.steel);
      if (signAtlas) {
        signAtlas.addSignMesh(swGroup, {
          width: 256,
          height: 80,
          bg: '#100b08',
          border: '#d97706',
          accent: '#5eead4',
          style: 'industrial-hazard',
          icon: 'hazard',
          lines: [
            { text: spec.label, color: '#fde68a', size: 20, y: 28 },
            { text: '▼ SUB-1 UNDERHIVE • -4.2M', color: '#5eead4', size: 15, y: 58 },
          ],
        }, {
          worldW: spanZ + 0.2,
          worldH: 0.68,
          x: spec.topX + signFace * 0.08,
          y: spec.topY + 2.38,
          z: midZ,
          ry: signFace > 0 ? Math.PI / 2 : -Math.PI / 2,
          emissive: 1.2,
          flickerAmt: 0.25,
        });
      } else {
        const sTex = makeIndustrialSign(res, 256, 80, '#100b08', '#d97706', [
          { text: spec.label, color: '#fde68a', size: 20, y: 28 },
          { text: '▼ SUB-1 UNDERHIVE • -4.2M', color: '#5eead4', size: 15, y: 58 },
        ], sScale);
        const sMesh = new THREE.Mesh(
          res.geo(new THREE.PlaneGeometry(spanZ + 0.2, 0.68)),
          res.mat(new THREE.MeshBasicMaterial({ map: sTex, side: THREE.DoubleSide })),
        );
        sMesh.position.set(spec.topX + signFace * 0.08, spec.topY + 2.38, midZ);
        sMesh.rotation.y = signFace > 0 ? Math.PI / 2 : -Math.PI / 2;
        swGroup.add(sMesh);
      }
    }

    // Dim sodium tube light along the stairwell interior wall
    addBox(swGroup, wallLen * 0.55, 0.08, 0.08, midX, (spec.topY + spec.botY) * 0.5 + 1.5, spec.minZ + 0.08, sodiumGlow);
    g.add(swGroup);
  };

  buildUndergroundStairwell({
    id: 'sw-subway',
    minX: -12.4, maxX: -7.8, minZ: 17.4, maxZ: 19.4,
    topX: -7.8, botX: -12.2, topY: 0.14, botY: SUB_1_Y,
    label: 'SUBWAY CONCOURSE U1',
    hooded: true,
  });
  buildUndergroundStairwell({
    id: 'nw-sewer',
    minX: -12.4, maxX: -7.8, minZ: -18.8, maxZ: -16.8,
    topX: -7.8, botX: -12.2, topY: 0.14, botY: SUB_1_Y,
    label: 'SEWER-MARKET U2',
    hooded: true,
  });
  buildUndergroundStairwell({
    id: 'se-casino-vault',
    minX: 7.8, maxX: 13.4, minZ: 24.6, maxZ: 26.6,
    topX: 13.2, botX: 8.0, topY: 0.14, botY: SUB_1_Y,
    label: 'CASINO VAULT U3',
    hooded: false,
  });

  await breathe();

  // =========================================================================
  // 3. UNDERHIVE SUB-LEVEL 1 (Y = -4.2 m): VAULTED TUNNELS & UNDERGROUND LIFE!
  // =========================================================================
  const sub1 = new THREE.Group();
  sub1.name = 'underhive-sublevel-1';
  g.add(sub1);

  const sub1CeilY = -0.35;
  const sub1WallH = sub1CeilY - SUB_1_Y;
  const sub1MidY = (sub1CeilY + SUB_1_Y) * 0.5;
  const sub1FloorMat = pbr.grimeConcrete;

  const addTunnelSegment = (minX: number, maxX: number, minZ: number, maxZ: number, skipCeil = false) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    addBox(sub1, w, 0.2, d, cx, SUB_1_Y - 0.1, cz, sub1FloorMat);
    if (!skipCeil) {
      addBox(sub1, w, 0.24, d, cx, sub1CeilY + 0.12, cz, pbr.grimeConcrete);
    }
  };

  // Floor & Ceiling slabs for all connected Sub-1 corridors (matching WALKABLE_DECKS!)
  addTunnelSegment(-4.4, 4.4, -20.2, 27.2);   // Main Central N-S Spine
  addTunnelSegment(-14.4, -10.8, -20.2, 20.6); // West Collector Tunnel
  addTunnelSegment(-10.8, -4.4, -19.6, -16.0, true); // North Cross-Gallery West (under U2 stair!)
  addTunnelSegment(4.4, 10.6, -19.6, -16.0);  // North Cross-Gallery East (Pump Room)
  addTunnelSegment(-10.8, -4.4, -0.5, 3.2);   // Mid Cross-Gallery West (South of U4 ramp)
  addTunnelSegment(4.4, 12.6, -3.2, 3.2);     // Mid Cross-Gallery East (Black-Market Ripper & Ramen Den)
  addTunnelSegment(-10.8, -4.4, 15.2, 20.2, true); // South Cross-Gallery West (under U1 stair!)
  addTunnelSegment(4.4, 9.0, 15.2, 20.2);     // South Cross-Gallery East (B-612 Subterranean Cistern!)
  addTunnelSegment(4.4, 9.4, 23.6, 27.2, true); // SE Casino Vault Connector (under U3 stair!)

  // Grated drainage channel with glowing teal runoff running down the center of the Main N-S Spine!
  addBox(sub1, 1.15, 0.04, 46.0, 0, SUB_1_Y + 0.01, 3.5, runoffWaterMat);
  for (let z = -19; z <= 26; z += 1.6) {
    addBox(sub1, 1.35, 0.05, 0.22, 0, SUB_1_Y + 0.03, z, grateMat);
  }

  // Ribbed concrete tunnel arches & 2 shared alternating bulkhead lamp flicker materials (2 draws instead of 11!)
  const subFlickerMats: THREE.MeshStandardMaterial[] = [
    res.mat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#d97706', emissiveIntensity: 1.85 })),
    res.mat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#d97706', emissiveIntensity: 1.85 })),
  ];
  let archIdx = 0;
  for (let z = -18; z <= 25; z += 4.2) {
    // Skip arch pillars where cross-galleries intersect
    const inCross = (z > -19.8 && z < -15.8) || (z > -3.5 && z < 3.5) || (z > 14.8 && z < 20.5) || (z > 23.2);
    if (!inCross) {
      addBox(sub1, 0.36, sub1WallH, 0.42, -4.22, sub1MidY, z, pbr.steel);
      addBox(sub1, 0.36, sub1WallH, 0.42, 4.22, sub1MidY, z, pbr.steel);
    }
    addBox(sub1, 8.8, 0.34, 0.42, 0, sub1CeilY - 0.16, z, pbr.rustIron);
    addBox(sub1, 1.1, 0.12, 0.24, 0, sub1CeilY - 0.34, z, subFlickerMats[archIdx++ & 1]);
  }
  // Overhead rusty ceiling pipes running the full length of the Main Spine & West Collector
  const subPipe = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.18, 0.18, 46, 8).rotateX(Math.PI / 2)), pbr.rustIron);
  subPipe.position.set(-3.4, sub1CeilY - 0.28, 3.5);
  const subPipe2 = subPipe.clone();
  subPipe2.position.set(3.4, sub1CeilY - 0.28, 3.5);
  const westPipe = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.16, 0.16, 40, 8).rotateX(Math.PI / 2)), pbr.rustIron);
  westPipe.position.set(-13.8, sub1CeilY - 0.28, 0.2);
  sub1.add(subPipe, subPipe2, westPipe);

  // Underground lighting is powered dynamically by the unified 3-PointLight Zone Rig in index.ts!

  // Airtight visual + solid perimeter walls for ALL Sub-1 corridors (cleanly segmented around every open junction!)
  const addSub1Wall = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    addBox(sub1, w, sub1WallH, d, (minX + maxX) * 0.5, sub1MidY, (minZ + maxZ) * 0.5, pbr.grimeConcrete);
    solids.boxes.push({ minX, maxX, minZ, maxZ, minY: SUB_1_Y - 0.2, maxY: sub1CeilY + 0.1 });
  };

  // Main Spine North & South end caps
  addSub1Wall(-4.6, 4.6, -20.5, -20.1);
  addSub1Wall(-4.6, 4.6, 27.1, 27.5);
  // Main Spine West wall segments (gaps at North Cross -19.6..-16.0, Mid Cross -3.2..3.2, South Cross 15.2..20.2)
  addSub1Wall(-4.65, -4.3, -16.0, -3.2);
  addSub1Wall(-4.65, -4.3, 3.2, 15.2);
  addSub1Wall(-4.65, -4.3, 20.2, 27.2);
  // Main Spine East wall segments (gaps at North Cross, Mid Cross, South Cistern, SE Casino Vault 23.6..27.2)
  addSub1Wall(4.3, 4.65, -16.0, -3.2);
  addSub1Wall(4.3, 4.65, 3.2, 15.2);
  addSub1Wall(4.3, 4.65, 20.2, 23.6);
  // West Collector Tunnel outer West wall + North/South caps + inner East wall segments
  addSub1Wall(-14.7, -14.3, -20.4, 20.8);
  addSub1Wall(-14.6, -10.6, -20.5, -20.1);
  addSub1Wall(-14.6, -10.6, 20.5, 20.9);
  addSub1Wall(-10.9, -10.55, -16.0, -3.2);
  addSub1Wall(-10.9, -10.55, 3.2, 15.2);
  // Cross-Gallery side walls & end caps
  addSub1Wall(-10.8, -4.4, -19.9, -19.55);
  addSub1Wall(-10.8, -4.4, -16.05, -15.7);
  addSub1Wall(4.4, 10.8, -19.9, -19.55);
  addSub1Wall(4.4, 10.8, -16.05, -15.7);
  addSub1Wall(10.5, 10.9, -19.9, -15.7); // NE Pump Room East cap
  addSub1Wall(-10.8, -4.4, -3.5, -3.15);
  addSub1Wall(-10.8, -4.4, 3.15, 3.5);
  addSub1Wall(4.4, 12.8, -3.5, -3.15);
  addSub1Wall(4.4, 12.8, 3.15, 3.5);
  addSub1Wall(12.5, 12.9, -3.5, 3.5);    // East Black-Market Ripper Den back wall
  addSub1Wall(-10.8, -4.4, 14.9, 15.25);
  addSub1Wall(-10.8, -4.4, 20.15, 20.5);
  addSub1Wall(4.4, 9.2, 14.9, 15.25);
  addSub1Wall(4.4, 9.2, 20.15, 20.5);
  addSub1Wall(8.9, 9.3, 14.9, 20.5);     // B-612 Subterranean Cistern East wall
  addSub1Wall(4.4, 9.5, 23.3, 23.65);
  addSub1Wall(4.4, 9.5, 27.15, 27.5);
  addSub1Wall(9.2, 9.6, 23.3, 24.6);     // SE Vault side lip

  // --- SUB-1 SITUATION A: Black-Market Cyber-Ripper & Underground Ramen Den (East Mid-Gallery!) ---
  addBox(sub1, 1.3, 0.96, 4.4, 9.6, SUB_1_Y + 0.48, 0.0, pbr.rustIron);
  addBox(sub1, 1.4, 0.08, 4.5, 9.6, SUB_1_Y + 0.98, 0.0, pbr.steel);
  // Glowing diagnostic CRT monitor bank & bubbling noodle pot behind counter
  for (let m = 0; m < 3; m++) {
    addBox(sub1, 0.42, 0.36, 0.48, 11.4, SUB_1_Y + 1.45, -1.2 + m * 1.2, darkMetal);
    addBox(sub1, 0.06, 0.26, 0.36, 11.16, SUB_1_Y + 1.45, -1.2 + m * 1.2, m === 1 ? rustAmberGlow : tealGlow);
  }
  if (signAtlas) {
    signAtlas.addSignMesh(sub1, {
      width: 256,
      height: 96,
      bg: '#0b0e12',
      border: '#0d9488',
      accent: '#fdba74',
      style: 'industrial-hazard',
      icon: 'ramen',
      lines: [
        { text: 'UNDERHIVE RIPPER & BROTH', color: '#5eead4', size: 17, y: 34 },
        { text: 'NO ID • CASH OR CRED-CHIP', color: '#fdba74', size: 14, y: 68 },
      ],
    }, { worldW: 2.8, worldH: 0.9, x: 8.8, y: SUB_1_Y + 2.65, z: 0, ry: -Math.PI / 2, emissive: 1.2, flickerAmt: 0.28 });
  } else {
    const ripperSignTex = makeIndustrialSign(res, 256, 96, '#0b0e12', '#0d9488', [
      { text: 'UNDERHIVE RIPPER & BROTH', color: '#5eead4', size: 17, y: 34 },
      { text: 'NO ID • CASH OR CRED-CHIP', color: '#fdba74', size: 14, y: 68 },
    ], sScale);
    const ripperSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(2.8, 0.9)), res.mat(new THREE.MeshBasicMaterial({ map: ripperSignTex, side: THREE.DoubleSide })));
    ripperSign.position.set(8.8, SUB_1_Y + 2.65, 0);
    ripperSign.rotation.y = -Math.PI / 2;
    sub1.add(ripperSign);
  }
  // Stools along counter (matches sub1-ripper-stool!)
  for (const sz of [-0.6, 0.4, 1.4]) {
    const leg = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.05, 0.07, 0.54, 8)), pbr.rustIron);
    leg.position.set(7.4, SUB_1_Y + 0.27, sz);
    const seat = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.07, 10)), pbr.wood);
    seat.position.set(7.4, SUB_1_Y + 0.56, sz);
    sub1.add(leg, seat);
  }
  solids.boxes.push({ minX: 8.9, maxX: 12.2, minZ: -2.3, maxZ: 2.3, minY: SUB_1_Y, maxY: SUB_1_Y + 2.4 });

  // --- SUB-1 SITUATION B: Scavenger Sleeper Bunks & Kerosene Heater Camp (Main Spine West Alcove!) ---
  for (let b = 0; b < 2; b++) {
    const bz = 7.4 + b * 2.5;
    addBox(sub1, 1.15, 0.1, 2.05, -3.55, SUB_1_Y + 0.52, bz, pbr.rustIron);
    addBox(sub1, 1.15, 0.1, 2.05, -3.55, SUB_1_Y + 1.65, bz, pbr.rustIron);
    addBox(sub1, 0.98, 0.18, 1.85, -3.55, SUB_1_Y + 0.66, bz, pbr.grimeConcrete);
    addBox(sub1, 0.98, 0.18, 1.85, -3.55, SUB_1_Y + 1.79, bz, pbr.grimeConcrete);
  }
  // Glowing warm orange coil heater between the bunks
  addBox(sub1, 0.42, 0.56, 0.42, -3.3, SUB_1_Y + 0.28, 11.4, darkMetal);
  addBox(sub1, 0.06, 0.34, 0.26, -3.08, SUB_1_Y + 0.3, 11.4, rustAmberGlow);
  solids.boxes.push({ minX: -4.25, maxX: -2.9, minZ: 6.2, maxZ: 12.0, minY: SUB_1_Y, maxY: SUB_1_Y + 2.2 });

  // --- SUB-1 SITUATION C: Subterranean B-612 Cistern & Starlight Aquifer (Directly under Desert Well!) ---
  const cisternRim = new THREE.Mesh(res.geo(new THREE.TorusGeometry(1.55, 0.18, 8, 20).rotateX(Math.PI / 2)), pbr.concrete);
  cisternRim.position.set(SUB_CISTERN_POS.x, SUB_1_Y + 0.45, SUB_CISTERN_POS.z);
  const cisternPool = new THREE.Mesh(res.geo(new THREE.CircleGeometry(1.48, 20).rotateX(-Math.PI / 2)), cisternWaterMat);
  cisternPool.position.set(SUB_CISTERN_POS.x, SUB_1_Y + 0.36, SUB_CISTERN_POS.z);
  // Iron chain dropping from the ceiling shaft directly beneath the street Desert Well!
  const wellChain = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.03, 0.03, 3.6, 6)), pbr.rustIron);
  wellChain.position.set(SUB_CISTERN_POS.x, SUB_1_Y + 2.1, SUB_CISTERN_POS.z);
  const cisternRipple = new THREE.Mesh(
    res.geo(new THREE.RingGeometry(0.35, 0.48, 20).rotateX(-Math.PI / 2)),
    res.mat(new THREE.MeshBasicMaterial({ color: '#67e8f9', transparent: true, opacity: 0.65, side: THREE.DoubleSide })),
  );
  cisternRipple.position.set(SUB_CISTERN_POS.x, SUB_1_Y + 0.4, SUB_CISTERN_POS.z);
  sub1.add(cisternRim, cisternPool, wellChain, cisternRipple);
  solids.cylinders.push({ x: SUB_CISTERN_POS.x, z: SUB_CISTERN_POS.z, radius: 1.45, minY: SUB_1_Y, maxY: SUB_1_Y + 1.2 });

  await breathe();

  // =========================================================================
  // 4. SUB-1 -> SUB-2 STEEL RAMP (U4) & DEEP GEOTHERMAL SUMP HALL (Y = -8.4 m)!
  // =========================================================================
  const sub2 = new THREE.Group();
  sub2.name = 'underhive-sublevel-2-sump';
  g.add(sub2);

  // U4 Steel Grated Sump Descent Ramp (X: -5.3 -> -10.8 along Z = -1.6)
  const u4Steps = 18;
  for (let i = 0; i < u4Steps; i++) {
    const t = (i + 0.5) / u4Steps;
    const sx = -5.3 + (-10.8 - -5.3) * t;
    const sy = SUB_1_Y + (SUB_2_Y - SUB_1_Y) * t;
    addBox(sub2, 0.38, 0.16, 1.78, sx, sy - 0.08, -1.6, grateMat);
    if (i % 3 === 0) addBox(sub2, 0.06, 0.04, 1.72, sx + 0.14, sy + 0.02, -1.6, hazardYellow);
  }
  // Safety rails flanking the U4 opening on Sub-1 (leaving top X=-5.3 open!)
  addBox(sub2, 5.7, 0.95, 0.14, -8.1, SUB_1_Y + 0.48, -0.58, pbr.rustIron);
  addBox(sub2, 5.7, 0.95, 0.14, -8.1, SUB_1_Y + 0.48, -2.62, pbr.rustIron);
  solids.boxes.push(
    { minX: -11.0, maxX: -5.2, minZ: -0.68, maxZ: -0.45, minY: SUB_2_Y, maxY: SUB_1_Y + 1.1 },
    { minX: -11.0, maxX: -5.2, minZ: -2.75, maxZ: -2.5, minY: SUB_2_Y, maxY: SUB_1_Y + 1.1 },
  );
  if (signAtlas) {
    signAtlas.addSignMesh(sub2, {
      width: 256,
      height: 80,
      bg: '#180808',
      border: '#ea580c',
      accent: '#fca5a5',
      style: 'industrial-hazard',
      icon: 'hazard',
      lines: [
        { text: '▼ DEEP SUMP SUB-2 (-8.4M)', color: '#fdba74', size: 17, y: 28 },
        { text: 'GEOTHERMAL TURBINE HALL', color: '#fca5a5', size: 14, y: 58 },
      ],
    }, { worldW: 1.9, worldH: 0.62, x: -5.2, y: SUB_1_Y + 2.35, z: -1.6, ry: Math.PI / 2, emissive: 1.25, flickerAmt: 0.24 });
  } else {
    const u4SignTex = makeIndustrialSign(res, 256, 80, '#180808', '#ea580c', [
      { text: '▼ DEEP SUMP SUB-2 (-8.4M)', color: '#fdba74', size: 17, y: 28 },
      { text: 'GEOTHERMAL TURBINE HALL', color: '#fca5a5', size: 14, y: 58 },
    ], sScale);
    const u4Sign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.9, 0.62)), res.mat(new THREE.MeshBasicMaterial({ map: u4SignTex, side: THREE.DoubleSide })));
    u4Sign.position.set(-5.2, SUB_1_Y + 2.35, -1.6);
    u4Sign.rotation.y = Math.PI / 2;
    sub2.add(u4Sign);
  }

  // Sub-Level 2 Cavernous Hall Floor, Ceiling & Airtight Perimeter Walls (X: -13.6..3.6, Z: -7.2..7.2)
  const sub2CeilY = SUB_1_Y - 0.32;
  const sub2WallH = sub2CeilY - SUB_2_Y;
  const sub2MidY = (sub2CeilY + SUB_2_Y) * 0.5;
  addBox(sub2, 17.6, 0.24, 14.8, -5.0, SUB_2_Y - 0.12, 0, pbr.grimeConcrete);
  // Ceiling split neatly so the U4 ramp shaft (-11.1..-5.1, -2.6..-0.6) stays open!
  addBox(sub2, 17.6, 0.24, 6.6, -5.0, sub2CeilY + 0.12, 3.8, pbr.grimeConcrete);
  addBox(sub2, 17.6, 0.24, 4.6, -5.0, sub2CeilY + 0.12, -5.0, pbr.grimeConcrete);
  addBox(sub2, 8.8, 0.24, 2.2, -0.7, sub2CeilY + 0.12, -1.6, pbr.grimeConcrete);
  addBox(sub2, 2.6, 0.24, 2.2, -12.4, sub2CeilY + 0.12, -1.6, pbr.grimeConcrete);

  // Perimeter walls for Sub-2
  addBox(sub2, 17.6, sub2WallH, 0.34, -5.0, sub2MidY, -7.25, pbr.grimeConcrete);
  addBox(sub2, 17.6, sub2WallH, 0.34, -5.0, sub2MidY, 7.25, pbr.grimeConcrete);
  addBox(sub2, 0.34, sub2WallH, 14.8, -13.65, sub2MidY, 0, pbr.grimeConcrete);
  addBox(sub2, 0.34, sub2WallH, 14.8, 3.65, sub2MidY, 0, pbr.grimeConcrete);
  addRoomWallColliders(solids.boxes, {
    minX: -13.6,
    maxX: 3.6,
    minZ: -7.2,
    maxZ: 7.2,
    minY: SUB_2_Y - 0.2,
    maxY: sub2CeilY,
    thickness: 0.32,
  });

  // Glowing toxic-teal runoff channels running beneath raised steel walkway grating
  for (const cz of [-4.6, 4.6]) {
    addBox(sub2, 15.8, 0.05, 1.4, -5.0, SUB_2_Y + 0.02, cz, runoffWaterMat);
  }

  // Giant Slowly Rotating Geothermal Cooling Turbine mounted in the East bulkhead!
  const turbineFrame = new THREE.Mesh(res.geo(new THREE.TorusGeometry(2.15, 0.22, 8, 24).rotateY(Math.PI / 2)), pbr.rustIron);
  turbineFrame.position.set(3.25, SUB_2_Y + 2.0, 0);
  const turbineRotor = new THREE.Group();
  turbineRotor.position.set(3.12, SUB_2_Y + 2.0, 0);
  const hub = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.42, 0.42, 0.45, 12).rotateZ(Math.PI / 2)), darkMetal);
  turbineRotor.add(hub);
  for (let b = 0; b < 6; b++) {
    const blade = new THREE.Mesh(res.geo(new THREE.BoxGeometry(0.14, 1.85, 0.42)), pbr.steel);
    const ang = (b / 6) * Math.PI * 2;
    blade.position.set(0, Math.cos(ang) * 1.05, Math.sin(ang) * 1.05);
    blade.rotation.x = ang;
    blade.rotation.y = 0.28;
    turbineRotor.add(blade);
  }
  // Red industrial backlight glowing behind the spinning turbine blades!
  const turbineBackGlow = new THREE.Mesh(res.geo(new THREE.CircleGeometry(2.0, 20).rotateY(-Math.PI / 2)), crimsonHazard);
  turbineBackGlow.position.set(3.42, SUB_2_Y + 2.0, 0);
  sub2.add(turbineFrame, turbineRotor, turbineBackGlow);

  // Interactive Geothermal Pressure Valve Wheel at SUB_TURBINE_VALVE_POS (-2.4, SUB_2_Y, 0.0)
  const valvePipe = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.24, 0.24, 3.6, 10)), pbr.rustIron);
  valvePipe.position.set(SUB_TURBINE_VALVE_POS.x, SUB_2_Y + 1.8, SUB_TURBINE_VALVE_POS.z);
  const valveWheel = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.32, 0.055, 8, 16)), crimsonHazard);
  valveWheel.position.set(SUB_TURBINE_VALVE_POS.x - 0.28, SUB_2_Y + 1.28, SUB_TURBINE_VALVE_POS.z);
  valveWheel.rotation.y = Math.PI / 2;
  sub2.add(valvePipe, valveWheel);
  solids.cylinders.push({ x: SUB_TURBINE_VALVE_POS.x, z: SUB_TURBINE_VALVE_POS.z, radius: 0.42, minY: SUB_2_Y, maxY: sub2CeilY });

  // Smuggler's Contraband Crates & Dim Sodium Floodlights in Sub-2
  const crateSpecs: ReadonlyArray<[number, number, number]> = [
    [-1.4, -5.6, 0.9], [-0.2, -5.8, 0.75], [1.2, 5.2, 1.0], [-7.5, 5.4, 0.85], [-11.8, 4.8, 1.1],
  ];
  for (const [cx, cz, sz] of crateSpecs) {
    addBox(sub2, sz, sz * 0.85, sz, cx, SUB_2_Y + sz * 0.425, cz, pbr.wood);
    solids.boxes.push({ minX: cx - sz * 0.55, maxX: cx + sz * 0.55, minZ: cz - sz * 0.55, maxZ: cz + sz * 0.55, minY: SUB_2_Y, maxY: SUB_2_Y + sz });
  }
  // GPU-Instanced Sculpted Blender `cyber_utility_cluster.glb` rigs tucked in Sub-1 & Sub-2 corners (7 draw calls total!)
  const underUtilSpots: ReadonlyArray<{ x: number; y: number; z: number; ry: number }> = [
    { x: 2.95, y: SUB_1_Y, z: -13.6, ry: -Math.PI * 0.5 },
    { x: -2.95, y: SUB_1_Y, z: -9.8, ry: Math.PI * 0.5 },
    { x: -11.8, y: SUB_2_Y, z: -5.4, ry: 0.25 },
    { x: 1.4, y: SUB_2_Y, z: -5.2, ry: -Math.PI * 0.5 },
  ];
  if (gltfCollector) {
    gltfCollector.utilityCluster.push(...underUtilSpots);
  } else {
    g.add(buildInstancedGltfGroup(assets.utilityCluster.scene, underUtilSpots, 'instanced-underhive-utilities'));
  }
  for (const us of underUtilSpots) {
    solids.boxes.push({
      minX: us.x - 0.9,
      maxX: us.x + 0.9,
      minZ: us.z - 0.85,
      maxZ: us.z + 0.85,
      minY: us.y,
      maxY: us.y + 1.7,
    });
  }

  // =========================================================================
  // 5. BLOCK 32 POLYGON FRONTIER WARNING GANTRIES (X = ±24.5 ON E-W BOULEVARD)
  // =========================================================================
  const frontierMats: THREE.MeshBasicMaterial[] = [];
  const sharedFrontierMat = signAtlas
    ? signAtlas.createIsolatedMaterial({ transparent: true, opacity: 0.9, doubleSide: true })
    : null;
  const sharedFrontierRect = signAtlas
    ? signAtlas.registerSign({
        width: 512,
        height: 96,
        bg: '#050b14',
        border: '#22d3ee',
        accent: '#fda4af',
        style: 'block32-warning',
        icon: 'hazard',
        lines: [
          { text: '⬡ BLOCK 32 — SIMULATION POLYGON BOUNDARY ⬡', color: '#67e8f9', size: 19, y: 34 },
          { text: 'WARNING: WALKING FURTHER DECONSTRUCTS MATTER -> RESET', color: '#fda4af', size: 14, y: 68 },
        ],
      })
    : null;
  if (sharedFrontierMat) frontierMats.push(sharedFrontierMat);

  for (const bx of [-24.5, 24.5]) {
    addBox(g, 0.35, 5.8, 0.35, bx, 2.9, -6.1, pbr.rustIron);
    addBox(g, 0.35, 5.8, 0.35, bx, 2.9, 6.1, pbr.rustIron);
    addBox(g, 0.32, 0.32, 12.6, bx, 5.75, 0, pbr.steel);
    if (signAtlas && sharedFrontierMat && sharedFrontierRect) {
      const fBoard = new THREE.Mesh(signAtlas.createPlaneGeometry(sharedFrontierRect, 10.8, 1.2), sharedFrontierMat);
      fBoard.position.set(bx, 6.5, 0);
      fBoard.rotation.y = bx > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(fBoard);
    } else {
      const fTex = makeIndustrialSign(res, 512, 96, '#050b14', '#22d3ee', [
        { text: '⬡ BLOCK 32 — SIMULATION POLYGON BOUNDARY ⬡', color: '#67e8f9', size: 19, y: 34 },
        { text: 'WARNING: WALKING FURTHER DECONSTRUCTS MATTER -> RESET', color: '#fda4af', size: 14, y: 68 },
      ], sScale);
      const fMat = res.mat(new THREE.MeshBasicMaterial({ map: fTex, transparent: true, opacity: 0.88, side: THREE.DoubleSide }));
      frontierMats.push(fMat);
      const fBoard = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(10.8, 1.2)), fMat);
      fBoard.position.set(bx, 6.5, 0);
      fBoard.rotation.y = bx > 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(fBoard);
    }
  }

  // Batch all static Underhive tunnel walls, stair treads, hab-pods & crates + fold solid colors!
  const underSkipMats = new Set<THREE.Material>([...subFlickerMats, ...frontierMats]);
  if (signAtlas) underSkipMats.add(signAtlas.material);
  mergeStaticMeshesInGroup(g, res, {
    skipObjects: new Set<THREE.Object3D>([turbineRotor, valveWheel, cisternRipple]),
    skipMaterials: underSkipMats,
    foldSolidColors: true,
  });

  let valveSpin = 0;
  let turbineBoost = 0;
  let cisternCount = 0;

  return {
    triggerCisternListen() {
      cisternCount++;
      return cisternCount % 2 === 1
        ? '💧 SUBTERRANEAN AQUIFER B-612 — Ripples echo upward toward the desert well on the street above...'
        : '💧 "The water I gave him to drink was like music — born of the walk beneath the stars and the song of the pulley."';
    },
    triggerSumpValve() {
      valveSpin = 3.2;
      turbineBoost = 5.0;
      return '⚙️ GEOTHERMAL VALVE VENTED — Pressurized steam roars up through the street grates and the giant cooling turbine spins to overdrive!';
    },
    setLightingElevation(_playerY: number) {
      // Lighting elevation is smoothly handled by index.ts's unified 3-PointLight Zone Rig!
    },
    update(dt: number, elapsed: number) {
      // Spin Deep Sump geothermal turbine (boosted when pressure valve is vented!)
      if (turbineBoost > 0) turbineBoost = Math.max(0, turbineBoost - dt);
      const tSpeed = turbineBoost > 0 ? 4.4 : 0.85;
      turbineRotor.rotation.x += dt * tSpeed;

      if (valveSpin > 0) {
        valveSpin = Math.max(0, valveSpin - dt);
        valveWheel.rotation.x += dt * 5.2;
      }

      // Pulse B-612 Cistern aquifer ripple
      const rp = (elapsed * 0.55) % 1;
      cisternRipple.scale.setScalar(0.4 + rp * 2.4);
      (cisternRipple.material as THREE.MeshBasicMaterial).opacity = (1 - rp) * 0.65;

      // Subtle gritty dystopian flicker on select Sub-1 tunnel bulkhead lamps
      for (let i = 0; i < subFlickerMats.length; i++) {
        if (i % 3 === 1) {
          const flk = Math.sin(elapsed * (17 + i * 3.1)) * Math.sin(elapsed * 5.7 + i) > 0.78 ? 0.35 : 1.85;
          subFlickerMats[i].emissiveIntensity = flk;
        }
      }

      // Subtle hologram flicker on Block 32 Frontier warning gantries
      for (let i = 0; i < frontierMats.length; i++) {
        frontierMats[i].opacity = 0.78 + Math.sin(elapsed * 9.0 + i * 2.1) * 0.14;
      }
    },
  };
}
