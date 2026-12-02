import * as THREE from 'three/webgpu';
import { breathe, seededRandom } from '@portalverse/core/rooms/kit';
import {
  DESERT_WELL_POS,
  FLOOR_2_Y,
  SPIRE_CENTER,
  SPIRE_FLOORS,
  stationHeight,
  type SolidBox,
  type SolidCylinder,
} from './terrain';
import type { BlenderAssetPack, ResourceBag } from './city';
import type { CityPbrMaterialPack } from './pbrMaterials';
import type { IPhonePerformanceProfile } from './iphoneMode';
import { mergeStaticMeshesInGroup } from './perfBatch';
import type { SignAtlasHandle, SignIcon } from './signAtlas';

export interface CityDetailsHandle {
  triggerDrawWellWater: () => string;
  update: (dt: number, elapsed: number) => void;
}

function makeDetailSign(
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
    ctx.lineWidth = Math.max(2, Math.round(5 * scale));
    ctx.strokeRect(4 * scale, 4 * scale, cw - 8 * scale, ch - 8 * scale);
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
 * Dense Environmental Storytelling, Clear Wayfinding & Micro-Situations Pack for Sector 9 Rain Corner:
 * - Grand Entrance Wayfinding Archway + Animated Golden Starlight Floor Runners leading straight to 7F Cloud Nine
 * - Crisp Neon Floor Badges (01F -> 07F) at every Static Spire biome
 * - 11 Hand-Crafted Micro-Vignettes:
 *   1. The Little Prince's Interactive Luminous Desert Well ("Somewhere it hides a well")
 *   2. Idling Midnight Ramen Delivery Scooter with blinking hazards & steaming broth box
 *   3. Umbrella Repair Drying Rack & Inverted Rain-Catching Umbrella Corner
 *   4. Alleyway Cardboard Cat Sanctuary with heat lamp, milk saucers & sleeping kitten
 *   5. West Neon Overpass Midnight Espresso Cart & Coin-Op Observation Telescope
 *   6. Storefront A-Frame Neon Menu Chalkboards & Potted Bamboo Planters
 *   7. 2F Moss Balcony Baobab Sprout Warning Planter (B-612 homage)
 *   8. 5F Vinyl Library Geographer's Rotating Brass Celestial Globe & Desk
 *   9. 7F Cloud Nine Chill Rooftop Super-Upgrade: 44-Sunsets Chair, B-612 Telescope, Steaming Tetsubin Tea Table,
 *      Acoustic Guitar, Lo-Fi Boombox & Floating Rising Sky-Lanterns!
 *   10. Instanced Urban Micro-Clutter: traffic cones, stacked sake crates, fire hydrants, spinning AC fans
 *   11. Perched Rain Sparrows bobbing along overhead Neo-Tokyo utility cables!
 */
export async function buildCityDetailsAndVignettes(
  root: THREE.Group,
  res: ResourceBag,
  assets: BlenderAssetPack,
  pbr: CityPbrMaterialPack,
  solids: { boxes: SolidBox[]; cylinders: SolidCylinder[] },
  perf: IPhonePerformanceProfile,
  signAtlas?: SignAtlasHandle,
): Promise<CityDetailsHandle> {
  const rand = seededRandom(909612);
  const sScale = perf.signScale;
  const g = new THREE.Group();
  g.name = 'sector-9-micro-details';
  root.add(g);

  const brassMat = res.mat(new THREE.MeshStandardMaterial({ color: '#d97706', roughness: 0.28, metalness: 0.9, envMapIntensity: 1.5 }));
  const chromeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#cbd5e1', roughness: 0.18, metalness: 0.92, envMapIntensity: 1.6 }));
  const crateGreenMat = res.mat(new THREE.MeshStandardMaterial({ color: '#15803d', roughness: 0.58, metalness: 0.08 }));
  const crateBlueMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1d4ed8', roughness: 0.58, metalness: 0.08 }));
  const coneOrangeMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f97316', roughness: 0.45, emissive: '#ea580c', emissiveIntensity: 0.25 }));
  const hydrantRedMat = res.mat(new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.35, metalness: 0.55 }));
  const cardboardMat = res.mat(new THREE.MeshStandardMaterial({ color: '#a16207', roughness: 0.9 }));
  const bambooMat = res.mat(new THREE.MeshStandardMaterial({ color: '#16a34a', roughness: 0.62 }));
  const ceramicMat = res.mat(new THREE.MeshStandardMaterial({ color: '#f1f5f9', roughness: 0.25 }));

  const goldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fef08a', emissive: '#fbbf24', emissiveIntensity: 2.3 }));
  const cyanGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#a5f3fc', emissive: '#22d3ee', emissiveIntensity: 2.2 }));
  const pinkGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fbcfe8', emissive: '#f43f5e', emissiveIntensity: 2.1 }));
  const emeraldGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#a7f3d0', emissive: '#10b981', emissiveIntensity: 2.1 }));
  const amberGlow = res.mat(new THREE.MeshStandardMaterial({ color: '#fde68a', emissive: '#f59e0b', emissiveIntensity: 2.1 }));

  const addBox = (parent: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(res.geo(new THREE.BoxGeometry(w, h, d)), mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  // =========================================================================
  // 1. GRAND ENTRANCE WELCOME ARCHWAY & ANIMATED STARLIGHT PATH TO CLOUD NINE!
  // =========================================================================
  // Spans cleanly over the South entrance promenade (Z = +28.8, clear X in [-4.9, +4.9], Y = 4.95m!)
  for (const sx of [-5.1, 5.1]) {
    addBox(g, 0.36, 5.4, 0.36, sx, 2.7, 28.8, pbr.steel);
    addBox(g, 0.42, 0.14, 0.42, sx, 4.9, 28.8, goldGlow);
    solids.cylinders.push({ x: sx, z: 28.8, radius: 0.24, minY: 0, maxY: 5.4 });
  }
  addBox(g, 10.8, 0.26, 0.34, 0, 5.35, 28.8, pbr.steel);
  addBox(g, 10.8, 0.08, 0.38, 0, 5.18, 28.8, cyanGlow);
  if (signAtlas) {
    signAtlas.addSignMesh(g, {
      width: 640,
      height: 128,
      bg: '#080e1f',
      border: '#fbbf24',
      accent: '#38bdf8',
      style: 'wayfinder',
      icon: 'moon-cloud',
      lines: [
        { text: 'SECTOR 09 • RAIN CORNER × ASTEROID B-612', color: '#fde047', size: 24, y: 44 },
        { text: '◄ FOX & 2F SKY-BRIDGES   |   CASINO → ▲ 7F CLOUD NINE ►', color: '#38bdf8', size: 17, y: 92 },
      ],
    }, { worldW: 8.8, worldH: 1.45, x: 0, y: 6.2, z: 28.8, emissive: 1.35, flickerAmt: 0.12 });
  } else {
    const welcomeTex = makeDetailSign(res, 640, 128, '#080e1f', '#fbbf24', [
      { text: 'SECTOR 09 • RAIN CORNER × ASTEROID B-612', color: '#fde047', size: 24, y: 44 },
      { text: '◄ FOX & 2F SKY-BRIDGES   |   CASINO → ▲ 7F CLOUD NINE ►', color: '#38bdf8', size: 17, y: 92 },
    ], sScale);
    const welcomeBoard = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(8.8, 1.45)), res.mat(new THREE.MeshBasicMaterial({ map: welcomeTex, side: THREE.DoubleSide })));
    welcomeBoard.position.set(0, 6.2, 28.8);
    g.add(welcomeBoard);
  }

  // Glowing Golden Starlight Floor Stepping Dots guiding players straight to 1F Casino / Spire & 2F Sky-Ramp!
  const trailPts: Array<[number, number, number]> = [
    // From South Entrance promenade curving cleanly into 1F Lucky Static Casino Archway (X=6.4, Z=22.4)!
    [1.8, 0.03, 27.0],
    [2.6, 0.03, 25.5],
    [3.5, 0.03, 24.2],
    [4.4, 0.03, 23.2],
    [5.4, 0.15, 22.4],
    [6.6, 0.16, 22.4],
    // Inside 1F Casino curving toward S1 North Staircase!
    [9.2, 0.16, 20.6],
    [12.2, 0.16, 19.6],
    [14.8, 0.16, 18.6],
    // Along SE Gekko 2F Bistro toward the Emerald Express Sky-Ramp to Spire 2F!
    [11.1, FLOOR_2_Y + 0.03, 12.2],
    [11.1, FLOOR_2_Y + 0.03, 13.8],
    [11.1, FLOOR_2_Y + 0.03, 15.2],
    // Guiding arrows on Spire floors 2F -> 6F!
    [6.4, SPIRE_FLOORS[1] + 0.04, 24.0],
    [6.4, SPIRE_FLOORS[1] + 0.04, 26.2],
    [14.8, SPIRE_FLOORS[2] + 0.04, 26.0],
    [15.2, SPIRE_FLOORS[3] + 0.04, 18.2],
    [7.8, SPIRE_FLOORS[4] + 0.04, 18.8],
    [7.2, SPIRE_FLOORS[5] + 0.04, 26.4],
  ];
  const dotGeo = res.geo(new THREE.CylinderGeometry(0.14, 0.16, 0.03, 8));
  const dotMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.78 }));
  const trailMesh = new THREE.InstancedMesh(dotGeo, dotMat, trailPts.length);
  const dummy = new THREE.Object3D();
  trailPts.forEach(([tx, ty, tz], i) => {
    dummy.position.set(tx, ty, tz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    trailMesh.setMatrixAt(i, dummy.matrix);
  });
  trailMesh.instanceMatrix.needsUpdate = true;
  g.add(trailMesh);

  // Crisp Glowing Neon Floor Number Badges (01F -> 07F) on the West street-facing face of The Static Spire!
  const floorNames = ['01F CASINO', '02F MOSS', '03F TEA', '04F DRONES', '05F VINYL', '06F CLOUDS', '07F LOUNGE'];
  const floorCols = ['#fde047', '#34d399', '#fb7185', '#22d3ee', '#a855f7', '#f472b6', '#fde047'];
  for (let f = 0; f < SPIRE_FLOORS.length; f++) {
    if (signAtlas) {
      signAtlas.addSignMesh(g, {
        width: 192,
        height: 64,
        bg: '#080c1a',
        border: floorCols[f],
        accent: floorCols[f],
        style: f === 6 ? 'cloud-nine' : 'wayfinder',
        lines: [{ text: floorNames[f], color: floorCols[f], size: 22, y: 34 }],
      }, {
        worldW: 1.85,
        worldH: 0.62,
        x: 4.78,
        y: SPIRE_FLOORS[f] + 1.55,
        z: SPIRE_CENTER.z - 2.8,
        ry: -Math.PI / 2,
        emissive: 1.2,
        flickerAmt: 0.14,
      });
    } else {
      const bTex = makeDetailSign(res, 192, 64, '#080c1a', floorCols[f], [
        { text: floorNames[f], color: floorCols[f], size: 22, y: 34 },
      ], sScale);
      const badge = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.85, 0.62)), res.mat(new THREE.MeshBasicMaterial({ map: bTex, side: THREE.DoubleSide })));
      badge.position.set(4.78, SPIRE_FLOORS[f] + 1.55, SPIRE_CENTER.z - 2.8);
      badge.rotation.y = -Math.PI / 2;
      g.add(badge);
    }
  }

  await breathe();

  // =========================================================================
  // 2. VIGNETTE 1: THE LITTLE PRINCE'S INTERACTIVE LUMINOUS DESERT WELL!
  //    ("What makes the desert beautiful is that somewhere it hides a well.")
  // =========================================================================
  const wellGroup = new THREE.Group();
  wellGroup.name = 'little-prince-desert-well';
  wellGroup.position.set(DESERT_WELL_POS.x, DESERT_WELL_POS.y, DESERT_WELL_POS.z);
  const wellRim = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.66, 0.74, 0.72, 14, 1, true)), pbr.concrete);
  wellRim.position.y = 0.36;
  const wellCap = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.66, 0.08, 8, 16).rotateX(Math.PI / 2)), pbr.concrete);
  wellCap.position.y = 0.72;
  const wellWater = new THREE.Mesh(res.geo(new THREE.CircleGeometry(0.6, 16).rotateX(-Math.PI / 2)), cyanGlow);
  wellWater.position.y = 0.48;
  // Wooden roofed winch frame + brass crank + hanging bucket!
  for (const wx of [-0.62, 0.62]) {
    addBox(wellGroup, 0.1, 1.5, 0.1, wx, 1.38, 0, pbr.wood);
  }
  const winchRoller = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.06, 0.06, 1.24, 10).rotateZ(Math.PI / 2)), pbr.wood);
  winchRoller.position.y = 1.62;
  const wellRoofL = addBox(wellGroup, 1.6, 0.08, 0.72, 0, 2.22, -0.26, pbr.wood);
  wellRoofL.rotation.x = 0.42;
  const wellRoofR = addBox(wellGroup, 1.6, 0.08, 0.72, 0, 2.22, 0.26, pbr.wood);
  wellRoofR.rotation.x = -0.42;
  const wellBucket = new THREE.Group();
  wellBucket.position.set(0, 0.85, 0);
  const bBody = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.16, 0.12, 0.24, 10)), pbr.wood);
  const bGlow = new THREE.Mesh(res.geo(new THREE.CircleGeometry(0.13, 10).rotateX(-Math.PI / 2)), goldGlow);
  bGlow.position.y = 0.1;
  const bRope = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.014, 0.014, 0.85, 6)), brassMat);
  bRope.position.y = 0.48;
  wellBucket.add(bBody, bGlow, bRope);
  wellGroup.add(wellRim, wellCap, wellWater, winchRoller, wellBucket);
  g.add(wellGroup);
  solids.cylinders.push({ x: DESERT_WELL_POS.x, z: DESERT_WELL_POS.z, radius: 0.78, minY: 0, maxY: 2.3 });

  // =========================================================================
  // 3. VIGNETTE 2: PARKED & IDLING MIDNIGHT RAMEN DELIVERY SCOOTER (NW Alley!)
  // =========================================================================
  const parkedScooter = assets.scooter.scene.clone(true);
  parkedScooter.position.set(-6.5, stationHeight(-6.5, -14.8), -14.8);
  parkedScooter.rotation.set(0.08, Math.PI * 0.65, 0); // leaning casually on its kickstand!
  g.add(parkedScooter);
  const hazardMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
  const hazardLamp = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.08, 8, 6)), hazardMat);
  hazardLamp.position.set(-6.1, 0.95, -15.3);
  g.add(hazardLamp);
  solids.boxes.push({ minX: -7.4, maxX: -5.6, minZ: -15.7, maxZ: -13.9, minY: 0, maxY: 1.3 });

  // =========================================================================
  // 4. VIGNETTE 3: UMBRELLA REPAIR DRYING RACK & RAIN-CATCHING UMBRELLA (SW Ave!)
  // =========================================================================
  const umbRack = new THREE.Group();
  umbRack.position.set(-6.8, 0.14, 29.5);
  addBox(umbRack, 0.85, 0.55, 0.45, 0, 0.28, 0, pbr.steel);
  const umbCols = [cyanGlow, pinkGlow, goldGlow, emeraldGlow];
  for (let u = 0; u < 4; u++) {
    const shaft = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.025, 0.045, 0.85, 8)), umbCols[u]);
    shaft.position.set(-0.26 + u * 0.18, 0.55, (u % 2 - 0.5) * 0.1);
    shaft.rotation.z = (u - 1.5) * 0.08;
    umbRack.add(shaft);
  }
  // Inverted open neon umbrella pooling shimmering rainwater on the sidewalk!
  const invUmb = new THREE.Mesh(res.geo(new THREE.ConeGeometry(0.48, 0.2, 12, 1, true)), res.mat(new THREE.MeshStandardMaterial({
    color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.7, transparent: true, opacity: 0.55, side: THREE.DoubleSide,
  })));
  invUmb.rotation.x = Math.PI;
  invUmb.position.set(0.82, 0.14, 0.35);
  umbRack.add(invUmb);
  g.add(umbRack);
  solids.boxes.push({ minX: -7.35, maxX: -6.25, minZ: 29.1, maxZ: 29.9, minY: 0, maxY: 1.0 });

  // =========================================================================
  // 5. VIGNETTE 4: ALLEYWAY CARDBOARD CAT SANCTUARY (Behind Gekko 24H SE!)
  // =========================================================================
  const catNook = new THREE.Group();
  catNook.position.set(14.3, 0.14, 14.2);
  addBox(catNook, 0.72, 0.48, 0.58, 0, 0.24, 0, cardboardMat);
  addBox(catNook, 0.62, 0.42, 0.52, 0.08, 0.66, -0.04, cardboardMat);
  const saucer = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.11, 0.09, 0.03, 12)), ceramicMat);
  saucer.position.set(-0.55, 0.02, 0.22);
  const heatLamp = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.11, 8, 6)), amberGlow);
  heatLamp.position.set(-0.2, 1.35, 0.1);
  // Sleeping calico kitten curled up by the warm cardboard shelter!
  const kittenMat = res.mat(new THREE.MeshStandardMaterial({ color: '#fb923c', roughness: 0.85 }));
  const kittenBody = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 10, 8)), kittenMat);
  kittenBody.scale.set(1.2, 0.65, 1.0);
  kittenBody.position.set(-0.48, 0.1, -0.18);
  const kittenTail = new THREE.Mesh(res.geo(new THREE.CapsuleGeometry(0.02, 0.18, 4, 6)), ceramicMat);
  kittenTail.position.set(-0.62, 0.1, -0.14);
  kittenTail.rotation.z = 1.25;
  catNook.add(saucer, heatLamp, kittenBody, kittenTail);
  g.add(catNook);

  // =========================================================================
  // 6. VIGNETTE 5: WEST OVERPASS ESPRESSO CART & OBSERVATION TELESCOPE!
  // =========================================================================
  const cartGroup = new THREE.Group();
  cartGroup.position.set(-12.78, FLOOR_2_Y, -2.8);
  addBox(cartGroup, 0.62, 0.92, 1.45, 0, 0.46, 0, pbr.steel);
  addBox(cartGroup, 0.66, 0.06, 1.5, 0, 0.94, 0, chromeMat);
  // Stainless espresso machine + 2 steaming warm ceramic mugs + glowing menu bar
  addBox(cartGroup, 0.36, 0.42, 0.52, 0.05, 1.16, -0.22, chromeMat);
  addBox(cartGroup, 0.06, 0.12, 0.44, -0.14, 1.26, -0.22, cyanGlow);
  for (const mz of [0.22, 0.44]) {
    const mug = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.055, 0.048, 0.11, 10)), ceramicMat);
    mug.position.set(-0.08, 1.02, mz);
    cartGroup.add(mug);
  }
  if (signAtlas) {
    signAtlas.addSignMesh(cartGroup, {
      width: 192,
      height: 64,
      bg: '#140b08',
      border: '#fbbf24',
      accent: '#fde047',
      style: 'menu-board',
      lines: [{ text: '☕ TRAM ESPRESSO', color: '#fde047', size: 20, y: 34 }],
    }, { worldW: 1.1, worldH: 0.36, x: -0.34, y: 0.62, z: 0, ry: -Math.PI / 2, emissive: 1.15, flickerAmt: 0.08 });
  } else {
    const cartSignTex = makeDetailSign(res, 192, 64, '#140b08', '#fbbf24', [
      { text: '☕ TRAM ESPRESSO', color: '#fde047', size: 20, y: 34 },
    ], sScale);
    const cartSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.1, 0.36)), res.mat(new THREE.MeshBasicMaterial({ map: cartSignTex, side: THREE.DoubleSide })));
    cartSign.position.set(-0.34, 0.62, 0);
    cartSign.rotation.y = -Math.PI / 2;
    cartGroup.add(cartSign);
  }
  g.add(cartGroup);

  // Brass Coin-Op Observation Telescope on West Overpass overlooking the Shibuya Crosswalk!
  const makeTelescope = (tx: number, ty: number, tz: number, yaw: number, pitch: number) => {
    const tg = new THREE.Group();
    tg.position.set(tx, ty, tz);
    tg.rotation.y = yaw;
    const stand = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.04, 0.07, 1.15, 10)), pbr.steel);
    stand.position.y = 0.58;
    const base = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.22, 0.26, 0.08, 12)), pbr.steel);
    base.position.y = 0.04;
    const tube = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.085, 0.06, 0.68, 14).rotateZ(Math.PI / 2)), brassMat);
    tube.position.set(0.06, 1.24, 0);
    tube.rotation.z = pitch;
    const lens = new THREE.Mesh(res.geo(new THREE.CircleGeometry(0.075, 12).rotateY(Math.PI / 2)), cyanGlow);
    lens.position.set(0.41, 1.24 + Math.sin(pitch) * 0.34, 0);
    tg.add(stand, base, tube, lens);
    g.add(tg);
    return tg;
  };
  makeTelescope(-12.72, FLOOR_2_Y, 3.6, -0.15, -0.18);

  // =========================================================================
  // 7. VIGNETTE 6: STOREFRONT A-FRAME CHALKBOARDS & POTTED BAMBOO PLANTERS
  // =========================================================================
  const aFrames: Array<{ x: number; z: number; rotY: number; col: string; l1: string; l2: string; icon: SignIcon }> = [
    { x: -6.2, z: -8.6, rotY: 0.4, col: '#fb7185', l1: 'RAMEN SPECIAL', l2: 'SPICY MISO ¥880', icon: 'ramen' },
    { x: 6.2, z: 9.2, rotY: -0.35, col: '#fde047', l1: 'GEKKO 24H', l2: 'HOT MATCHA & BAO', icon: 'lantern' },
    { x: 6.0, z: -11.5, rotY: -0.5, col: '#22d3ee', l1: 'BIO-OPTICS', l2: 'FREE EYE SCAN', icon: 'eye' },
    { x: 5.5, z: 20.0, rotY: -0.25, col: '#fde047', l1: '★ CLOUD NINE ★', l2: 'ENTER CASINO ▲', icon: 'moon-cloud' },
  ];
  for (const af of aFrames) {
    const ay = stationHeight(af.x, af.z);
    const ag = new THREE.Group();
    ag.position.set(af.x, ay, af.z);
    ag.rotation.y = af.rotY;
    const boardA = addBox(ag, 0.62, 0.88, 0.05, 0, 0.44, 0.14, pbr.wood);
    boardA.rotation.x = -0.18;
    const boardB = addBox(ag, 0.62, 0.88, 0.05, 0, 0.44, -0.14, pbr.wood);
    boardB.rotation.x = 0.18;
    if (signAtlas) {
      signAtlas.addSignMesh(ag, {
        width: 160,
        height: 224,
        bg: '#0c101b',
        border: af.col,
        accent: af.col,
        style: 'art-poster',
        icon: af.icon,
        lines: [
          { text: af.l1, color: af.col, size: 17, y: 76 },
          { text: af.l2, color: '#f8fafc', size: 15, y: 142 },
        ],
      }, { worldW: 0.54, worldH: 0.76, x: 0, y: 0.45, z: 0.175, rx: -0.18, emissive: 1.15, flickerAmt: 0.06 });
    } else {
      const afTex = makeDetailSign(res, 160, 224, '#0c101b', af.col, [
        { text: af.l1, color: af.col, size: 17, y: 76 },
        { text: af.l2, color: '#f8fafc', size: 15, y: 142 },
      ], sScale);
      const face = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(0.54, 0.76)), res.mat(new THREE.MeshBasicMaterial({ map: afTex })));
      face.position.set(0, 0.45, 0.175);
      face.rotation.x = -0.18;
      ag.add(face);
    }
    g.add(ag);
  }

  // Potted Bamboo Planters flanking entrances!
  const planterCoords: Array<[number, number]> = [
    [-6.1, -13.9], [6.1, -16.8], [-6.1, 14.5], [6.1, 14.5], [5.8, 24.4], [5.8, 20.6],
  ];
  for (const [px, pz] of planterCoords) {
    const py = stationHeight(px, pz);
    addBox(g, 0.56, 0.48, 0.56, px, py + 0.24, pz, pbr.concrete);
    for (let s = 0; s < 3; s++) {
      const stalk = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.025, 0.032, 1.35 + s * 0.25, 6)), bambooMat);
      stalk.position.set(px + (s - 1) * 0.12, py + 0.95 + s * 0.1, pz + ((s % 2) - 0.5) * 0.1);
      g.add(stalk);
    }
  }

  await breathe();

  // =========================================================================
  // 8. VIGNETTES 7 & 8: LITTLE PRINCE SPIRE BIOME DETAILS (2F Baobabs + 5F Geographer Globe!)
  // =========================================================================
  // 2F Moss Balcony: Baobab Sprouts Warning Planter!
  const y2 = SPIRE_FLOORS[1];
  const baobabPlanter = new THREE.Group();
  baobabPlanter.position.set(8.0, y2, 24.6);
  addBox(baobabPlanter, 1.2, 0.42, 0.9, 0, 0.21, 0, pbr.wood);
  for (const bx of [-0.32, 0.0, 0.32]) {
    const trunk = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.04, 0.09, 0.52, 7)), pbr.wood);
    trunk.position.set(bx, 0.64, 0);
    const crown = new THREE.Mesh(res.geo(new THREE.DodecahedronGeometry(0.18, 0)), emeraldGlow);
    crown.position.set(bx, 0.96, 0);
    baobabPlanter.add(trunk, crown);
  }
  if (signAtlas) {
    signAtlas.addSignMesh(baobabPlanter, {
      width: 224,
      height: 96,
      bg: '#142012',
      border: '#fde047',
      accent: '#a7f3d0',
      style: 'art-poster',
      icon: 'asteroid',
      lines: [
        { text: '⚠ BAOBAB SPROUTS', color: '#fde047', size: 18, y: 34 },
        { text: 'PULL EARLY! — B-612', color: '#a7f3d0', size: 15, y: 68 },
      ],
    }, { worldW: 1.1, worldH: 0.48, x: 0, y: 1.38, z: 0.25, emissive: 1.15, flickerAmt: 0.08 });
  } else {
    const baoSignTex = makeDetailSign(res, 224, 96, '#142012', '#fde047', [
      { text: '⚠ BAOBAB SPROUTS', color: '#fde047', size: 19, y: 34 },
      { text: 'PULL EARLY! — B-612', color: '#a7f3d0', size: 16, y: 68 },
    ], sScale);
    const baoSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.1, 0.48)), res.mat(new THREE.MeshBasicMaterial({ map: baoSignTex, side: THREE.DoubleSide })));
    baoSign.position.set(0, 1.38, 0.25);
    baobabPlanter.add(baoSign);
  }
  g.add(baobabPlanter);

  // 5F Midnight Vinyl Library: The Geographer's Rotating Antique Brass Celestial Globe & Desk!
  const y5 = SPIRE_FLOORS[4];
  const geoDesk = new THREE.Group();
  geoDesk.position.set(SPIRE_CENTER.x + 2.8, y5, SPIRE_CENTER.z - 2.6);
  addBox(geoDesk, 1.4, 0.84, 0.85, 0, 0.42, 0, pbr.wood);
  const geoGlobe = new THREE.Group();
  geoGlobe.position.set(-0.25, 1.28, 0);
  const globeSphere = new THREE.Mesh(res.geo(new THREE.IcosahedronGeometry(0.28, 2)), res.mat(new THREE.MeshStandardMaterial({
    color: '#1e3a8a', emissive: '#38bdf8', emissiveIntensity: 0.45, roughness: 0.32, metalness: 0.4,
  })));
  const globeRing = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.35, 0.024, 8, 20)), brassMat);
  geoGlobe.add(globeSphere, globeRing);
  // Stacked leather star-atlases beside the globe
  addBox(geoDesk, 0.34, 0.08, 0.26, 0.34, 0.88, 0.08, res.mat(new THREE.MeshStandardMaterial({ color: '#7f1d1d', roughness: 0.7 })));
  addBox(geoDesk, 0.3, 0.07, 0.24, 0.36, 0.96, 0.06, res.mat(new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.7 })));
  geoDesk.add(geoGlobe);
  g.add(geoDesk);

  // =========================================================================
  // 9. VIGNETTE 9: 7F CLOUD NINE CHILL ROOFTOP SUPER-UPGRADE!
  //    (44-Sunsets Chair, B-612 Telescope, Tetsubin Tea Table, Acoustic Guitar & Rising Sky Lanterns!)
  // =========================================================================
  const y7 = SPIRE_FLOORS[6];
  // 1) "44 Sunsets in One Day" Angled Cedar Horizon Chair facing West over the neon skyline!
  const chair = new THREE.Group();
  chair.position.set(6.7, y7, 23.6);
  chair.rotation.y = -Math.PI / 2;
  addBox(chair, 0.82, 0.12, 0.86, 0, 0.36, 0, pbr.wood);
  const cBack = addBox(chair, 0.82, 0.85, 0.1, 0, 0.76, -0.44, pbr.wood);
  cBack.rotation.x = -0.34;
  for (const ax of [-0.38, 0.38]) addBox(chair, 0.08, 0.46, 0.82, ax, 0.32, 0, pbr.wood);
  if (signAtlas) {
    signAtlas.addSignMesh(chair, {
      width: 224,
      height: 84,
      bg: '#1a0c12',
      border: '#fbbf24',
      accent: '#fda4af',
      style: 'cloud-nine',
      icon: 'moon-cloud',
      lines: [
        { text: '44 SUNSETS IN ONE DAY', color: '#fde047', size: 16, y: 28 },
        { text: 'PULL UP A CHAIR — B-612', color: '#fda4af', size: 14, y: 58 },
      ],
    }, { worldW: 1.05, worldH: 0.38, x: 0, y: 1.38, z: -0.5, emissive: 1.2, flickerAmt: 0.06 });
  } else {
    const sunsetTex = makeDetailSign(res, 224, 84, '#1a0c12', '#fbbf24', [
      { text: '44 SUNSETS IN ONE DAY', color: '#fde047', size: 17, y: 28 },
      { text: 'PULL UP A CHAIR — B-612', color: '#fda4af', size: 14, y: 58 },
    ], sScale);
    const sunsetSign = new THREE.Mesh(res.geo(new THREE.PlaneGeometry(1.05, 0.38)), res.mat(new THREE.MeshBasicMaterial({ map: sunsetTex, side: THREE.DoubleSide })));
    sunsetSign.position.set(0, 1.38, -0.5);
    chair.add(sunsetSign);
  }
  g.add(chair);

  // 2) Brass Observatory Telescope on Cloud Nine aimed right up at Asteroid B-612!
  makeTelescope(15.6, y7, 22.8, Math.PI * 0.72, 0.52);

  // 3) Low Cedar Tea Table with Steaming Cast-Iron Tetsubin Kettle & Ceramic Teacups by the Fire-Pit!
  const teaTable = new THREE.Group();
  teaTable.position.set(SPIRE_CENTER.x + 1.9, y7, SPIRE_CENTER.z + 1.2);
  addBox(teaTable, 1.1, 0.32, 0.72, 0, 0.16, 0, pbr.wood);
  const kettle = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.16, 12, 8)), pbr.steel);
  kettle.scale.set(1.0, 0.72, 1.0);
  kettle.position.set(0, 0.42, 0);
  const kHandle = new THREE.Mesh(res.geo(new THREE.TorusGeometry(0.14, 0.018, 6, 14, Math.PI)), brassMat);
  kHandle.position.set(0, 0.48, 0);
  teaTable.add(kettle, kHandle);
  for (const [cx, cz] of [[-0.32, 0.12], [0.34, -0.1], [0.22, 0.22]]) {
    const cup = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.045, 0.036, 0.08, 8)), ceramicMat);
    cup.position.set(cx, 0.36, cz);
    teaTable.add(cup);
  }
  g.add(teaTable);

  // 4) Leaning Acoustic Guitar & Lo-Fi Boombox beside DJ Lumi!
  const guitar = new THREE.Group();
  guitar.position.set(SPIRE_CENTER.x + 2.8, y7 + 0.45, SPIRE_CENTER.z - 2.6);
  guitar.rotation.set(0.22, -0.5, 0.12);
  const gBodyLow = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14).rotateX(Math.PI / 2)), pbr.wood);
  const gBodyHi = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.15, 0.15, 0.1, 14).rotateX(Math.PI / 2)), pbr.wood);
  gBodyHi.position.y = 0.22;
  const gNeck = addBox(guitar, 0.06, 0.56, 0.04, 0, 0.56, 0, brassMat);
  gNeck.position.y = 0.56;
  guitar.add(gBodyLow, gBodyHi);
  g.add(guitar);

  // 5) Floating Rising Warm Paper Sky-Lanterns ascending gently from Cloud Nine into the star-lit static sky!
  const skyLanternCount = perf.isIPhone ? 6 : 12;
  const skyLanternGeo = res.geo(new THREE.CylinderGeometry(0.18, 0.13, 0.34, 8));
  const skyLanternMat = res.mat(new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.78 }));
  const skyLanternMesh = new THREE.InstancedMesh(skyLanternGeo, skyLanternMat, skyLanternCount);
  skyLanternMesh.frustumCulled = false;
  const skyLanterns = Array.from({ length: skyLanternCount }, (_, i) => ({
    bx: SPIRE_CENTER.x + (rand() - 0.5) * 14,
    bz: SPIRE_CENTER.z + (rand() - 0.5) * 14,
    phase: i / skyLanternCount,
    speed: 0.055 + rand() * 0.035,
  }));
  g.add(skyLanternMesh);

  // =========================================================================
  // 10. VIGNETTE 10 & 11: INSTANCED URBAN CLUTTER, SPINNING AC FANS & WIRE SPARROWS!
  // =========================================================================
  // Instanced Orange Traffic Cones along street corners & construction work zones
  const conePositions: Array<[number, number]> = [
    [-5.3, -5.9], [5.3, -5.9], [-5.3, 5.9], [5.3, 5.9],
    [-14.5, 6.2], [14.5, 6.2], [-16.2, -6.2], [16.2, -6.2],
  ];
  const coneMesh = new THREE.InstancedMesh(res.geo(new THREE.ConeGeometry(0.18, 0.58, 10)), coneOrangeMat, conePositions.length);
  conePositions.forEach(([cx, cz], i) => {
    dummy.position.set(cx, stationHeight(cx, cz) + 0.29, cz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    coneMesh.setMatrixAt(i, dummy.matrix);
  });
  coneMesh.instanceMatrix.needsUpdate = true;
  g.add(coneMesh);

  // Instanced Plastic Sake/Soda Crates stacked along shop walls & alleys
  const cratePositions: Array<[number, number, number]> = [
    [-13.5, 0.2, -13.6], [-13.5, 0.62, -13.6], [-13.0, 0.2, -13.4],
    [13.8, 0.2, 15.0], [13.8, 0.62, 15.0], [14.2, 0.2, 15.1],
    [-13.8, 0.2, 15.2], [-13.8, 0.62, 15.2], [14.2, 0.2, -10.5],
    [-7.1, 0.2, 22.0], [-7.1, 0.62, 22.0], [6.4, 0.2, -22.2],
  ];
  const crateGeo = res.geo(new THREE.BoxGeometry(0.46, 0.4, 0.36));
  const greenCrates = new THREE.InstancedMesh(crateGeo, crateGreenMat, 6);
  const blueCrates = new THREE.InstancedMesh(crateGeo, crateBlueMat, 6);
  cratePositions.forEach(([cx, cy, cz], i) => {
    const gy = stationHeight(cx, cz);
    dummy.position.set(cx, gy + cy, cz);
    dummy.rotation.set(0, (i % 3) * 0.22, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    if (i % 2 === 0) greenCrates.setMatrixAt(Math.floor(i / 2), dummy.matrix);
    else blueCrates.setMatrixAt(Math.floor(i / 2), dummy.matrix);
  });
  greenCrates.instanceMatrix.needsUpdate = true;
  blueCrates.instanceMatrix.needsUpdate = true;
  g.add(greenCrates, blueCrates);

  // 3 Retro Japanese Red Fire Hydrants on intersection corners
  for (const [hx, hz] of [[-5.2, -9.8], [5.2, 9.8], [5.2, -18.5]] as const) {
    const hy = stationHeight(hx, hz);
    const body = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.14, 0.16, 0.68, 10)), hydrantRedMat);
    body.position.set(hx, hy + 0.34, hz);
    const cap = new THREE.Mesh(res.geo(new THREE.SphereGeometry(0.14, 10, 6)), hydrantRedMat);
    cap.position.set(hx, hy + 0.70, hz);
    const nozzle = new THREE.Mesh(res.geo(new THREE.CylinderGeometry(0.05, 0.05, 0.38, 8).rotateZ(Math.PI / 2)), chromeMat);
    nozzle.position.set(hx, hy + 0.48, hz);
    g.add(body, cap, nozzle);
  }

  // Spinning Exterior Wall-Mounted AC Condenser Fans around shop walls!
  const acFans: THREE.Mesh[] = [];
  const fanBladeGeo = res.geo(new THREE.BoxGeometry(0.42, 0.08, 0.04));
  const acLocs: Array<[number, number, number, number]> = [
    [-13.8, 2.8, 11.2, Math.PI / 2],
    [13.9, 2.9, 10.6, -Math.PI / 2],
    [14.2, 2.7, -14.8, -Math.PI / 2],
    [-13.8, 2.8, -14.0, Math.PI / 2],
  ];
  for (const [ax, ay, az, rotY] of acLocs) {
    const unit = new THREE.Group();
    unit.position.set(ax, ay, az);
    unit.rotation.y = rotY;
    addBox(unit, 0.85, 0.62, 0.36, 0, 0, 0, pbr.steel);
    const fan = new THREE.Mesh(fanBladeGeo, chromeMat);
    fan.position.set(-0.12, 0, 0.19);
    unit.add(fan);
    acFans.push(fan);
    g.add(unit);
  }

  // 10 Perched Neo-Tokyo Rain Sparrows bobbing along the overhead cross-street utility wires!
  const birdCount = perf.isIPhone ? 5 : 10;
  const birdGeo = res.geo(new THREE.SphereGeometry(0.085, 6, 5));
  birdGeo.scale(0.8, 0.85, 1.45);
  const birdMat = res.mat(new THREE.MeshStandardMaterial({ color: '#1e293b', roughness: 0.75 }));
  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  const birds = Array.from({ length: birdCount }, (_, i) => {
    const wireZ = [-12, -6, 6, 12][i % 4];
    const t = 0.2 + ((i * 0.23) % 0.6);
    const bx = -12 + t * 24;
    // Approximate catenary sag matching city.ts overhead cables!
    const by = 7.6 - Math.sin(t * Math.PI) * 0.7 + 0.09;
    return { x: bx, y: by, z: wireZ + Math.sin(t * Math.PI) * 0.6, phase: i * 1.17 };
  });
  g.add(birdMesh);

  // Batch all static micro-vignette & archway meshes by material + fold solid colors!
  const skipMats = new Set<THREE.Material>([dotMat]);
  if (signAtlas) skipMats.add(signAtlas.material);
  mergeStaticMeshesInGroup(g, res, {
    skipObjects: new Set<THREE.Object3D>([
      wellBucket,
      winchRoller,
      hazardLamp,
      kittenTail,
      geoGlobe,
      ...acFans,
    ]),
    skipMaterials: skipMats,
    foldSolidColors: true,
  });

  let wellLift = 0;

  return {
    triggerDrawWellWater() {
      wellLift = 1.0;
      return '🪣 You drew shimmering star-water from the Desert Well — "What makes the desert beautiful is that somewhere it hides a well."';
    },
    update(dt, elapsed) {
      const safeDt = Math.min(dt, 0.1);
      if (wellLift > 0) wellLift = Math.max(0, wellLift - safeDt * 0.22);

      // Animate Desert Well winch & bucket
      const liftY = 0.78 + Math.sin(wellLift * Math.PI) * 0.65;
      wellBucket.position.y = liftY;
      winchRoller.rotation.x = wellLift * Math.PI * 5;

      // Pulse Golden Starlight Floor Trail sequentially toward Cloud Nine!
      dotMat.opacity = 0.56 + Math.sin(elapsed * 3.4) * 0.26;

      // Blinking amber hazard lamp on parked noodle delivery scooter
      hazardLamp.visible = Math.floor(elapsed * 2.5) % 2 === 0;

      // Sleeping calico kitten gentle breathing & tail twitch
      kittenTail.rotation.y = Math.sin(elapsed * 2.4) * 0.32;

      // 5F Geographer's Brass Celestial Globe slow rotation
      geoGlobe.rotation.y = elapsed * 0.45;
      geoGlobe.rotation.z = 0.24;

      // Spinning AC condenser fans
      for (let i = 0; i < acFans.length; i++) {
        acFans[i].rotation.z = elapsed * (8.5 + i * 1.3);
      }

      // Bobbing rain sparrows perched on overhead cross-street wires
      for (let i = 0; i < birds.length; i++) {
        const b = birds[i];
        dummy.position.set(b.x, b.y + Math.abs(Math.sin(elapsed * 3.2 + b.phase)) * 0.04, b.z);
        dummy.rotation.set(0, Math.sin(elapsed * 1.2 + b.phase) * 0.55, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        birdMesh.setMatrixAt(i, dummy.matrix);
      }
      birdMesh.instanceMatrix.needsUpdate = true;

      // Floating warm paper Sky-Lanterns rising from 7F Cloud Nine into the star-lit static sky!
      for (let i = 0; i < skyLanterns.length; i++) {
        const sl = skyLanterns[i];
        const cyc = (elapsed * sl.speed + sl.phase) % 1;
        dummy.position.set(
          sl.bx + Math.sin(elapsed * 0.7 + i) * 1.2,
          y7 + 1.8 + cyc * 14.0,
          sl.bz + Math.cos(elapsed * 0.6 + i) * 1.2,
        );
        dummy.rotation.set(0, elapsed * 0.4 + i, Math.sin(elapsed + i) * 0.06);
        const fadeScale = Math.sin(cyc * Math.PI);
        dummy.scale.setScalar(0.45 + fadeScale * 0.75);
        dummy.updateMatrix();
        skyLanternMesh.setMatrixAt(i, dummy.matrix);
      }
      skyLanternMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
