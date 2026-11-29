/**
 * THE LAMPLIGHT LIMITED (`jp-night-train`), designed by Claude for JP.
 *
 * A steam-age luxury express on a night run: three open saloon cars, VESPER, AURORA and SELENE, coupled by articulated
 * leather gangways, with an observation platform at each end. Each car is an open saloon (no compartments): bays of
 * facing benches in deep-buttoned claret velvet down both sides of a clear carpeted aisle, a mahogany table and a
 * silk-shaded lamp at every window, figured mahogany panelling with satinwood inlays, brass luggage racks and sconces,
 * a coved ivory ceiling with a gilt-lined clerestory and an alabaster pendant over each bay.
 *
 * Outside is a dark quiet countryside night (fields, low hills, moon, stars) where occasional wayside arc lamps sweep
 * past through the windows and haze, while the three coupled cars bank and angle around sweeping track bends and sway
 * over rail joints with traveling-wave suspension motion.
 */
import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, cameraProjectionMatrixInverse, dot, float, instancedBufferAttribute, length,
  modelWorldMatrixInverse, normalLocal, normalWorld, normalize, positionLocal, positionWorld, pow, screenCoordinate,
  screenUV, uniform, uv, vec2, vec3, vec4, viewportDepthTexture, viewportUV,
} from 'three/tsl';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import {
  BAYS, BODY, CAR_LEN, CAR_NAMES, CAR_PITCH, CARS, DOOR, END_T, GROUND_Y, LAMP, LAMP_POSTS, PLATFORM, SPAWN,
  WINDOW, bayCentre, carLocal, lampPhases, nearestBay, trainCollider,
} from './layout';
import { LIGHTS, MAT, groundFn, skyFn, surfaceFn, volumeFn, type MatName, type NodeCall } from './shaders';
import { geometryOf, postParts, trainKit, type PartName, type TrainParts } from './geometry';
import { curvedTrackPoint, evaluateTrainMotion } from './motion';

const call = (fn: unknown) => fn as NodeCall;

/** max haze march steps per overlapping passing-lamp Z-slab: active room vs portal preview */
const STEPS_ACTIVE = 14;
const STEPS_PREVIEW = 7;
/** the passing lamps' brightness, the haze's density */
const PASSING = 115;
const HAZE = 0.055;
/** upper bound of the lamp-lit haze box (above window head, downward shafts cannot reach) */
const VOL_HEIGHT = WINDOW.head + 0.12;
/** parts that are genuinely single-sided open shells and need DoubleSide */
const DOUBLE_SIDED = new Set<PartName>(['curtain', 'glass', 'shadeWarm']);

/** a name painted on a board (brass plaque inside, gilt on umber outside) */
function nameBoard(text: string, w: number, h: number, brass: boolean): { mesh: THREE.Mesh; dispose: () => void } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const g = canvas.getContext('2d');
  if (!g) return null;
  const grad = g.createLinearGradient(0, 0, 0, canvas.height);
  if (brass) {
    grad.addColorStop(0, '#c9a14e'); grad.addColorStop(0.5, '#f1d48a'); grad.addColorStop(1, '#9c7429');
  } else {
    grad.addColorStop(0, '#2a140a'); grad.addColorStop(1, '#170a05');
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = brass ? '#5c3f12' : '#c9a14e';
  g.lineWidth = 6;
  g.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
  g.fillStyle = brass ? '#24160a' : '#e4c272';
  g.font = `600 ${Math.round(canvas.height * 0.52)}px Georgia, 'Times New Roman', serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const spaced = text.split('').join(String.fromCharCode(8202));
  g.fillText(spaced, canvas.width / 2, canvas.height / 2 + 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(brass ? 0.55 : 0.7, brass ? 0.5 : 0.62, brass ? 0.42 : 0.5) });
  return { mesh: new THREE.Mesh(geo, mat), dispose: () => { geo.dispose(); mat.dispose(); tex.dispose(); } };
}

export default defineRoom('jp-night-train', {
  async mount(ctx) {
    // Keep the train standalone while iterating: no entrance/exit portals or neighbor room preloads.
    ctx.disableRouteGates?.();
    ctx.configureSpawn({ position: SPAWN, yaw: 0, pitch: 0 });
    ctx.setCollider(trainCollider);
    ctx.setWalkBounds({ minX: -BODY.halfW, maxX: BODY.halfW, minZ: -PLATFORM.z1, maxZ: PLATFORM.z1, maxY: 1.7 });

    const disposers: (() => void)[] = [];
    ctx.onDispose(() => { for (const d of disposers.splice(0)) d(); });
    const own = <T extends { dispose: () => void }>(x: T): T => { disposers.push(() => x.dispose()); return x; };

    // ---- this mount's light: the lamps' phases and brightness, the haze's quality, the time
    const lamps = uniform(new THREE.Vector4(0, LAMP.spacing / 2, PASSING, 1));
    const misc = uniform(new THREE.Vector4());
    const haze = uniform(new THREE.Vector4(ctx.mode === 'active' ? STEPS_ACTIVE : STEPS_PREVIEW, 0, HAZE, 0));
    const travelWrapped = uniform(0);
    // Per-object canonical Z offset (-CAR_PITCH, 0, +CAR_PITCH for cars; ±CAR_PITCH/2 for gangways) so all 3 cars
    // and both gangways share one set of materials while patterns, cabin lights and passing shafts ride with each car.
    const carZNode = uniform(0).onObjectUpdate(({ object }, self) => {
      self.value = (object?.userData?.carZ as number) ?? 0;
      return self.value;
    });
    const camLocal = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
    const pCanon = positionLocal.add(vec3(0, 0, carZNode));
    const camCanon = camLocal.add(vec3(0, 0, carZNode));

    const surface = (name: MatName) => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: DOUBLE_SIDED.has(name) ? THREE.DoubleSide : THREE.FrontSide }));
      m.colorNode = vec4(call(surfaceFn)({
        p: pCanon, nIn: normalLocal, cam: camCanon, q: attribute('pat', 'vec3'), matId: float(MAT[name]), lamps, misc,
      }), 1);
      return m;
    };
    const glow = (r: number, g: number, b: number, doubleSided = false) => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: doubleSided ? THREE.DoubleSide : THREE.FrontSide }));
      m.colorNode = vec4(vec3(r, g, b).mul(lamps.w), 1);
      return m;
    };
    const glassMat = () => {
      const m = own(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false }));
      // (at night a window mostly shows the dark, and a faint warm reflection of the room at a glancing angle)
      const fres = pow(float(1).sub(dot(normalize(normalLocal), normalize(camLocal.sub(positionLocal))).abs()), 4);
      m.colorNode = vec4(vec3(0.004, 0.004, 0.006).add(vec3(0.22, 0.15, 0.1).mul(fres)), fres.mul(0.4).add(0.04));
      return m;
    };

    const materials: Partial<Record<PartName, THREE.Material>> = {
      glass: glassMat(),
      shadeWarm: glow(1.7, 1.2, 0.72, true),
      lanternWarm: glow(1.2, 0.72, 0.34, false),
    };
    for (const name of Object.keys(MAT) as MatName[]) materials[name] = surface(name);

    // ---- build shared single-car, platform, and gangway GPU geometries once per mount
    const kit = await trainKit(ctx.breathe);
    const buildGeos = (parts: TrainParts) => {
      const geos: Partial<Record<PartName, THREE.BufferGeometry>> = {};
      for (const [name, data] of Object.entries(parts) as [PartName, NonNullable<TrainParts[PartName]>][]) {
        geos[name] = own(geometryOf(data));
      }
      return geos;
    };
    const carGeos = buildGeos(kit.car);
    const rearPlatGeos = buildGeos(kit.rearPlatform);
    const frontPlatGeos = buildGeos(kit.frontPlatform);
    const gangGeos = buildGeos(kit.gangway);
    await ctx.breathe();

    const addPartMeshes = (parent: THREE.Group, geos: Partial<Record<PartName, THREE.BufferGeometry>>, carZ: number) => {
      for (const [name, geo] of Object.entries(geos) as [PartName, THREE.BufferGeometry][]) {
        const mesh = new THREE.Mesh(geo, materials[name]);
        mesh.userData.carZ = carZ;
        if (name === 'glass') mesh.renderOrder = 5;
        parent.add(mesh);
      }
    };

    // ---- shared pendant halo & volumetric haze materials (all 3 cars share 1 depth copy & 1 volume pipeline)
    const quadGeo = own(new THREE.PlaneGeometry(1, 1));
    const identityMat = new THREE.Matrix4();
    const bayPendantPos = new Float32Array(BAYS * 3);
    for (let k = 0; k < BAYS; k++) {
      bayPendantPos[k * 3] = 0;
      bayPendantPos[k * 3 + 1] = LIGHTS.pendant.y;
      bayPendantPos[k * 3 + 2] = bayCentre(k);
    }
    const bayPendantAttr = new THREE.InstancedBufferAttribute(bayPendantPos, 3);
    const pendantHaloMat = own(new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    }));
    pendantHaloMat.positionNode = instancedBufferAttribute(bayPendantAttr);
    pendantHaloMat.scaleNode = float(2.4);
    {
      const r = length(uv().sub(0.5)).mul(2);
      const fall = float(1).sub(r).max(0);
      const soft = fall.mul(fall).mul(0.28).add(fall.pow(6).mul(0.55));
      pendantHaloMat.colorNode = vec4(vec3(1.0, 0.70, 0.42).mul(soft).mul(lamps.w).mul(haze.z).mul(7.0), 1);
    }

    const carVolGeo = own(new THREE.BoxGeometry(BODY.halfW * 2, VOL_HEIGHT, CAR_LEN).translate(0, VOL_HEIGHT / 2, 0));
    const volumeMat = own(new THREE.MeshBasicNodeMaterial({
      side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    {
      // Shared ViewportDepthTextureNode ensures Three.js performs only ONE depth copy per frame across all 3 cars.
      const depth = viewportDepthTexture(screenUV).r;
      const ndc = viewportUV.mul(vec2(2, -2)).add(vec2(-1, 1));
      const view = cameraProjectionMatrixInverse.mul(vec4(ndc, depth, 1));
      const tScene = length(view.xyz.div(view.w));
      volumeMat.colorNode = vec4(call(volumeFn)({
        ro: camCanon, pw: pCanon, tScene, px: screenCoordinate.xy, lamps, q: haze, carZ: carZNode,
      }), 1);
    }

    // ---- assemble 3 articulated car groups (-1 SELENE front, 0 AURORA middle, +1 VESPER rear)
    const carGroups: [THREE.Group, THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
    for (let idx = 0; idx < CARS.length; idx++) {
      const car = CARS[idx];
      const carZ = car * CAR_PITCH;
      const group = carGroups[idx];
      group.rotation.order = 'YXZ';
      group.position.set(0, 0, carZ);
      addPartMeshes(group, carGeos, carZ);
      if (car === 1) addPartMeshes(group, rearPlatGeos, carZ);
      if (car === -1) addPartMeshes(group, frontPlatGeos, carZ);

      // 8 warm ceiling pendant halos riding rigidly with this car
      const halos = own(new THREE.InstancedMesh(quadGeo, pendantHaloMat, BAYS));
      halos.frustumCulled = false;
      halos.renderOrder = 10;
      for (let k = 0; k < BAYS; k++) halos.setMatrixAt(k, identityMat);
      halos.instanceMatrix.needsUpdate = true;
      group.add(halos);

      // Per-car volumetric haze box (rotates & banks with the car so shafts shine through angled windows)
      const vol = new THREE.Mesh(carVolGeo, volumeMat);
      vol.userData.carZ = carZ;
      vol.renderOrder = 1000;
      vol.frustumCulled = true;
      group.add(vol);

      // Brass car-name plaques over both interior doorways (CAR_NAMES ordered rear +1 to front -1; 1 cm proud to prevent distant Z-fighting)
      const carName = CAR_NAMES[1 - car];
      for (const e of [-1, 1]) {
        const board = nameBoard(carName, 0.86, 0.17, true);
        if (!board) continue;
        board.mesh.position.set(0, DOOR.h + 0.17, e * (CAR_LEN / 2 - 0.01));
        board.mesh.rotation.y = e > 0 ? Math.PI : 0;
        group.add(board.mesh);
        disposers.push(board.dispose);
      }
      // Exterior train-name plaque on the two observation-platform ends
      if (car === 1 || car === -1) {
        const board = nameBoard('THE LAMPLIGHT LIMITED', 1.9, 0.2, false);
        if (board) {
          board.mesh.position.set(0, DOOR.h + 0.16, car * (CAR_LEN / 2 + END_T + 0.01));
          board.mesh.rotation.y = car > 0 ? 0 : Math.PI;
          group.add(board.mesh);
          disposers.push(board.dispose);
        }
      }

      ctx.scene.add(group);
      await ctx.breathe();
    }

    // ---- assemble 2 articulated leather gangways (-1 between SELENE & AURORA, +1 between AURORA & VESPER)
    const gangwayGroups: [THREE.Group, THREE.Group] = [new THREE.Group(), new THREE.Group()];
    for (let gi = 0; gi < 2; gi++) {
      const g = gi === 0 ? -1 : 1;
      const gangZ = g * (CAR_PITCH / 2);
      const group = gangwayGroups[gi];
      group.rotation.order = 'YXZ';
      group.position.set(0, 0, gangZ);
      addPartMeshes(group, gangGeos, gangZ);
      ctx.scene.add(group);
    }

    // ---- the night: ground, rotating sky (drawn after opaque train so Early-Z skips ~90% of sky pixels), sparse posts
    const sky = new THREE.Mesh(
      own(new THREE.SphereGeometry(330, 32, 16)),
      own(new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthTest: true, depthWrite: false })),
    );
    (sky.material as THREE.MeshBasicNodeMaterial).colorNode = vec4(
      call(skyFn)({ dIn: positionLocal.sub(camLocal), t: misc.x }),
      1,
    );
    sky.renderOrder = 2;
    const ground = new THREE.Mesh(own(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2)), own(new THREE.MeshBasicNodeMaterial()));
    ground.position.y = GROUND_Y;
    (ground.material as THREE.MeshBasicNodeMaterial).colorNode = vec4(call(groundFn)({ p: positionWorld, cam: cameraPosition, lamps, travel: travelWrapped }), 1);
    ctx.scene.add(ground, sky);

    const post = postParts();
    const postIronGeo = own(geometryOf(post.iron));
    const postGlassGeo = own(geometryOf(post.glass));
    const postIronMat = own(new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide }));
    {
      const up = normalize(normalWorld).y.mul(0.5).add(0.5);
      postIronMat.colorNode = vec4(vec3(0.012, 0.014, 0.018).add(vec3(0.035, 0.04, 0.05).mul(up)), 1);
    }
    const lanternGlass = glow(3.2, 3.5, 3.8, false);

    const postCount = LAMP_POSTS * 2;
    const postIronInst = own(new THREE.InstancedMesh(postIronGeo, postIronMat, postCount));
    const postGlassInst = own(new THREE.InstancedMesh(postGlassGeo, lanternGlass, postCount));
    postIronInst.frustumCulled = false;
    postGlassInst.frustumCulled = false;

    const postHaloPos = new Float32Array(postCount * 3);
    const postHaloAttr = new THREE.InstancedBufferAttribute(postHaloPos, 3);
    const postHaloMat = own(new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    postHaloMat.positionNode = instancedBufferAttribute(postHaloAttr);
    postHaloMat.scaleNode = float(2.6);
    {
      const r = length(uv().sub(0.5)).mul(2);
      const fall = float(1).sub(r).max(0);
      postHaloMat.colorNode = vec4(vec3(0.8, 0.9, 1.0).mul(fall.mul(fall).mul(0.5).add(fall.pow(8).mul(1.5))), 1);
    }
    const postHalos = own(new THREE.InstancedMesh(quadGeo, postHaloMat, postCount));
    postHalos.frustumCulled = false;
    postHalos.renderOrder = 6;
    for (let i = 0; i < postCount; i++) postHalos.setMatrixAt(i, identityMat);
    postHalos.instanceMatrix.needsUpdate = true;

    const postMeta: { idx: number; side: number; k: number }[] = [];
    {
      let idx = 0;
      for (const side of [1, -1]) {
        for (let k = 0; k < LAMP_POSTS; k++) {
          postMeta.push({ idx, side, k });
          idx++;
        }
      }
    }
    ctx.scene.add(postIronInst, postGlassInst, postHalos);

    // ---- three.js lights for the players, to match: the cabin's warmth, the passing lamps
    const fill = own(new THREE.HemisphereLight('#7a5a3c', '#1c120c', 0.7));
    const cabin = own(new THREE.PointLight('#ffb571', 4, 7, 1.6));
    cabin.position.set(0, 2.9, SPAWN[2] - 3);
    const passing = [own(new THREE.PointLight('#cfe0ff', 0, 14, 1.8)), own(new THREE.PointLight('#cfe0ff', 0, 14, 1.8))];
    ctx.scene.add(fill, cabin, ...passing);

    // ---- the run: sparse lamps slide past, cars curve around bends & jiggle over rail joints, sky turns with the line
    // Start travel near a wayside lamp so a first sweep passes within ~2 seconds, then settles into quiet countryside gaps.
    let travel = 18;
    let worldHeading = 0;
    let frame = 0;
    const span = LAMP_POSTS * LAMP.spacing;
    const tmpPos = new THREE.Vector3();
    const tmpScale = new THREE.Vector3(1, 1, 1);
    const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    const tmpQuat = new THREE.Quaternion();
    const tmpMat = new THREE.Matrix4();

    ctx.onUpdate((dt, elapsed) => {
      const step = Math.min(dt, 0.1);
      const ds = step * LAMP.speed;
      travel += ds;

      const player = ctx.player;
      const pz = player ? player.position.z : 0;

      // Evaluate coupled 3-car curve & Podcat-style per-car suspension motion anchored to the player's current car.
      const motion = evaluateTrainMotion(travel, elapsed, pz);
      worldHeading += motion.curvature * ds;
      sky.rotation.y = -worldHeading;

      for (let i = 0; i < 3; i++) {
        const c = motion.cars[i];
        const g = carGroups[i];
        g.position.set(c.x, c.y, c.z);
        g.rotation.set(c.pitch, c.yaw, c.roll);
      }
      for (let i = 0; i < 2; i++) {
        const gp = motion.gangways[i];
        const g = gangwayGroups[i];
        g.position.set(gp.x, gp.y, gp.z);
        g.rotation.set(gp.pitch, gp.yaw, gp.roll);
      }

      const [pr, pl] = lampPhases(travel);
      lamps.value.x = pr;
      lamps.value.y = pl;
      misc.value.x = elapsed;
      travelWrapped.value = travel % 520;
      frame = (frame + 1) % 64;
      haze.value.y = frame;
      haze.value.w = elapsed;

      // Place the sparse wayside posts along the curved track outside the train.
      const anchorZ = motion.anchorU * CAR_PITCH;
      for (const p of postMeta) {
        const z = (p.side > 0 ? pr : pl) + p.k * LAMP.spacing;
        const wz = ((((z + span / 2) % span) + span) % span) - span / 2;
        const track = curvedTrackPoint(wz - anchorZ, motion.curvature);
        const worldZ = anchorZ + track.z;
        tmpPos.set(track.x, 0, worldZ);
        tmpEuler.set(0, track.yaw + (p.side > 0 ? 0 : Math.PI), 0);
        tmpQuat.setFromEuler(tmpEuler);
        tmpMat.compose(tmpPos, tmpQuat, tmpScale);
        postIronInst.setMatrixAt(p.idx, tmpMat);
        postGlassInst.setMatrixAt(p.idx, tmpMat);
        // Halo sits at local (side * LAMP.x, LAMP.y, 0) rotated by track.yaw around track centerline.
        const lat = p.side * LAMP.x;
        postHaloPos[p.idx * 3] = track.x + Math.cos(track.yaw) * lat;
        postHaloPos[p.idx * 3 + 1] = LAMP.y;
        postHaloPos[p.idx * 3 + 2] = worldZ - Math.sin(track.yaw) * lat;
      }
      postIronInst.instanceMatrix.needsUpdate = true;
      postGlassInst.instanceMatrix.needsUpdate = true;
      postHaloAttr.needsUpdate = true;

      // the cabin light hangs at the pendant nearest the player; the passing lights at each side's nearest lamp
      const { car, zl } = carLocal(pz);
      cabin.position.z = car * CAR_PITCH + bayCentre(nearestBay(zl).k);
      for (let s = 0; s < 2; s++) {
        const phase = s === 0 ? pr : pl;
        const lz = phase + Math.round((pz - phase) / LAMP.spacing) * LAMP.spacing;
        passing[s].position.set((s === 0 ? 1 : -1) * LAMP.x, LAMP.y, lz);
        passing[s].intensity = 14 * Math.max(0, 1 - Math.abs(lz - pz) / 9);
      }
    });

    ctx.onActivate(() => {
      haze.value.x = STEPS_ACTIVE;
      return () => { haze.value.x = STEPS_PREVIEW; };
    });
  },
});
