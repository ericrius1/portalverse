import * as THREE from 'three/webgpu';
import {
  abs,
  cameraPosition,
  cameraProjectionMatrix,
  clamp,
  dot,
  float,
  max,
  mix,
  positionLocal,
  positionView,
  screenCoordinate,
  texture,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import { sessionCatalog } from '../portal/sessionCatalog';
import type { PortalDefinition, PortalVisualHandle, SpawnPoint, WorldManifest, WorldModule } from '../types';
import {
  PORTAL_CENTER_Y,
  PORTAL_LENS_REF_DIST,
  PORTAL_RADIUS,
  effectivePortalDistance,
} from '../portal/roomLayout';
import { RoomInstance } from './RoomInstance';
import { isOneWay } from './PortalMesh';
import { createSceneTarget } from './sceneTarget';
import { createPortalWindowMaterial } from './portalAtmosphere';
import { roomWindow, type Heading } from './roomWindow';
import { connectedRoomWindow } from '../portal/routeNetwork';

type Aperture = PortalVisualHandle['aperture'];
type LocalLoader = (worldId: string) => Promise<WorldModule> | undefined;

export interface PortalPreviewOptions {
  catalog?: readonly WorldManifest[];
  strictCapture?: boolean;
  portalShapeTime?: (roomId: string, elapsed: number) => number | undefined;
  /** Local room ids in loop order. Defaults to the catalog. */
  order?: readonly string[];
  /** Resolves when there is spare time for the next step of background loading. */
  idle?: () => Promise<void>;
  /** Number of rooms preloaded on each side of the active room (default 2; 1 on mobile). */
  windowRadius?: number;
  /** Maximum live portals rendered per frame (default 4; 1-2 on mobile). */
  maxLivePortals?: number;
  /** Whether to render depth-2 portals visible through near portals (default true; false on mobile). */
  renderFarPortals?: boolean;
  /** Resolution in px for cached portal snapshots (default 512; 256 on mobile). */
  snapshotSize?: number;
  /** Internal resolution scale (0.5..1.0) for live portal render targets. */
  portalResolutionScale?: number;
}

const catalogOrder = sessionCatalog.worlds
  .filter(world => world.kind === 'local')
  .map(world => world.id);

function nextIdle(): Promise<void> {
  return new Promise(resolve => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout: 200 });
    else setTimeout(resolve, 0);
  });
}

export interface TransitAvatarState {
  rig: THREE.Group;
  position: THREE.Vector3;
  yaw: number;
  visible: boolean;
}

/** One-shot wakeup for an idle wait or a superseded trip. */
function wakeup() {
  let wake!: () => void;
  const promise = new Promise<void>(resolve => { wake = resolve; });
  return { promise, wake };
}

interface Destination {
  urgent?: boolean;
  wakeIdle?: () => void;
  discarded?: boolean;
  ready: Promise<RoomInstance>;
  room?: RoomInstance;
  lastSeen: number;
  pinned?: boolean;
  retryAfter?: number;
}

interface PortalSnapshot {
  target: THREE.RenderTarget;
  radius: number;
  refDistance: number;
}

/**
 * A pooled live portal window. Its target matches the drawing buffer, and each
 * frame renders only the portal's on-screen rectangle into the top-left corner at
 * one texel per screen pixel, so the view stays sharp and never reallocates.
 */
interface WindowViewSlot {
  oneWay: boolean;
  target: THREE.RenderTarget;
  material: THREE.MeshBasicNodeMaterial;
  /** On-screen rectangle (x, y, width, height) in physical pixels from the top left. */
  bounds: THREE.Vector4;
  /**
   * Where the material samples: `bounds` relative to the pass that draws this
   * opening. That is the screen for an opening in the active room, or the parent
   * window's target for an opening seen through another portal.
   */
  pixels: THREE.Vector4;
  /** Target size in texels, used to map screen pixels to texture coordinates. */
  targetSize: { value: THREE.Vector2 };
  /** Resolution multiplier from screen pixels to target texels (1.0 on desktop, <1 on mobile). */
  resScale: { value: number };
  liveBlend: { value: number };
  hasSnap: { value: number };
  lens: SnapshotLens;
  snapTexNode: ReturnType<typeof texture>;
}

interface WindowView {
  slot: WindowViewSlot;
  fallback: THREE.Material;
  blendProgress: number;
  fadingToSnapshot: boolean;
}

const SNAPSHOT_SIZE = 512;
const SNAPSHOT_RADIUS = 6.2;
const SNAPSHOT_REF_DISTANCE = PORTAL_LENS_REF_DIST;
const LIVE_FADE_DURATION_S = 0.55;
// Clipped drawing-buffer pixel area. Keep a gap so small camera movements don't toggle a room draw.
const NESTED_SNAPSHOT_AREA = 16 * 16;
const NESTED_LIVE_AREA = 24 * 24;

function updateLiveBlend(view: WindowView, dt: number): void {
  const step = dt / LIVE_FADE_DURATION_S;
  view.blendProgress = THREE.MathUtils.clamp(view.blendProgress + (view.fadingToSnapshot ? -step : step), 0, 1);
  const t = view.blendProgress;
  view.slot.liveBlend.value = t * t * (3 - 2 * t);
}

const up = new THREE.Vector3(0, 1, 0);
const turn = new THREE.Quaternion();
const origin = new THREE.Vector3();
const plane = new THREE.Plane();
const normal = new THREE.Vector3();
const clip = new THREE.Vector4();
const farCorner = new THREE.Vector4();
const corner = new THREE.Vector3();
const pixelQuad = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const pixelBox = Array.from({ length: 8 }, () => new THREE.Vector3());
const BOX_EDGES: readonly [number, number][] = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];
const pixelClip = Array.from({ length: 20 }, () => new THREE.Vector3());
const PIXEL_CLIP_Z = -1e-4;
const fullSrcQuat = new THREE.Quaternion();
const fullSrcInvQuat = new THREE.Quaternion();
const fullDestQuat = new THREE.Quaternion();
const fullDeltaQuat = new THREE.Quaternion();
const fullLocalRel = new THREE.Vector3();
const crop = new THREE.Matrix4();
const lensRel = new THREE.Vector3();
const lensSpawnPos = new THREE.Vector3();
const lensDestNormal = new THREE.Vector3();
const lensProjCam = new THREE.PerspectiveCamera();
const lensMatDestToPortal = new THREE.Matrix4();
const lensMatScaleZ = new THREE.Matrix4();
const lensMatPortalToSource = new THREE.Matrix4();
const lensMatRot = new THREE.Matrix4();
const lensMatTrans = new THREE.Matrix4();
const lensMatVp = new THREE.Matrix4();

const proxyLocal = new THREE.Vector3();
const proxyOrigin = new THREE.Vector3();
const proxyNormal = new THREE.Vector3();
const proxyPlane = new THREE.Plane();
const proxyTurn = new THREE.Quaternion();
const proxyPos = new THREE.Vector3();

function snapshotKey(worldId: string, spawnId?: string): string {
  const normalized = spawnId && spawnId !== 'default' ? spawnId : 'entrance';
  return `${worldId}:${normalized}`;
}

/**
 * Texture coordinates into a portal snapshot with POV parallax: the snapshot slides
 * against the opening as the viewer moves, like looking through a window. Three.js
 * samples render targets top-down in both backends, so v grows downward.
 */
function createSnapshotLens(span: number) {
  const center = uniform(new THREE.Vector3());
  const right = uniform(new THREE.Vector3(1, 0, 0));
  const normal = uniform(new THREE.Vector3(0, 0, 1));
  const spanNode = uniform(span);
  const relCam = cameraPosition.sub(center);
  const cx = dot(relCam, right);
  const cy = relCam.y;
  const cz = max(abs(dot(relCam, normal)), float(1.0));
  const viewShiftX = clamp(cx.div(cz), float(-0.45), float(0.45)).mul(float(2.2));
  const viewShiftY = clamp(cy.div(cz), float(-0.35), float(0.35)).mul(float(1.6));
  const snapU = clamp(float(0.5).add(positionLocal.x.sub(viewShiftX).div(spanNode)), float(0.01), float(0.99));
  const snapV = clamp(float(0.5).sub(positionLocal.y.sub(viewShiftY).div(spanNode)), float(0.01), float(0.99));
  return { center, right, normal, span: spanNode, uv: vec2(snapU, snapV) };
}

type SnapshotLens = ReturnType<typeof createSnapshotLens>;

/** Point a snapshot lens at an aperture's current world placement. */
function aimSnapshotLens(lens: SnapshotLens, aperture: Aperture): void {
  aperture.updateWorldMatrix(true, false);
  aperture.getWorldPosition(lens.center.value);
  lens.right.value.set(1, 0, 0).transformDirection(aperture.matrixWorld).normalize();
  lens.normal.value.set(0, 0, 1).transformDirection(aperture.matrixWorld).normalize();
}

function bindViewSnapshot(slot: WindowViewSlot, snapshot: PortalSnapshot, aperture: Aperture): void {
  aimSnapshotLens(slot.lens, aperture);
  slot.lens.span.value = snapshot.radius * 2;
  slot.snapTexNode.value = snapshot.target.texture;
  slot.hasSnap.value = 1;
}

/** Build a POV-aware parallax TSL texture lookup for a cached portal snapshot. */
function buildSnapshotColorNode(snapshot: PortalSnapshot, aperture: Aperture) {
  const lens = createSnapshotLens(snapshot.radius * 2.0);
  aimSnapshotLens(lens, aperture);
  return texture(snapshot.target.texture, lens.uv);
}

const mapOrigin = new THREE.Vector3();
const mapNormal = new THREE.Vector3();
const mapPlane = new THREE.Plane();
const mapStep = new THREE.Matrix4();

/**
 * The transform a portal view applies to its destination, matching `framePortal`:
 * destination world → source world. It is rigid within the exact range and, farther
 * away, also stretches depth behind the threshold (the distance-compressed lens).
 * Writes the matrix to `out` and returns the yaw it turns the destination by.
 */
export function portalMapping(viewer: THREE.Vector3, aperture: Aperture, spawn: SpawnPoint,
  sourceFloor: number, sourceYaw: number, out: THREE.Matrix4): number {
  aperture.getWorldPosition(mapOrigin);
  mapNormal.set(0, 0, 1).transformDirection(aperture.matrixWorld);
  const distance = mapPlane.setFromNormalAndCoplanarPoint(mapNormal, mapOrigin).distanceToPoint(viewer);
  const absDist = Math.abs(distance);
  const ratio = absDist > 1e-4 ? effectivePortalDistance(absDist) / absDist : 1;
  const sourceYawEff = sourceYaw + (distance < 0 ? Math.PI : 0);
  out.makeTranslation(-spawn.position[0], -spawn.position[1], -spawn.position[2])
    .premultiply(mapStep.makeRotationY(-spawn.yaw))
    .premultiply(mapStep.makeScale(1, 1, ratio < 0.9999 ? 1 / ratio : 1))
    .premultiply(mapStep.makeRotationY(sourceYawEff))
    .premultiply(mapStep.makeTranslation(mapOrigin.x, sourceFloor, mapOrigin.z));
  return sourceYawEff - spawn.yaw;
}

/** Visible aperture bounds in physical pixels, measured from the top left. */
export function portalPixels(aperture: Aperture, viewer: THREE.PerspectiveCamera, size: THREE.Vector2, out: THREE.Vector4) {
  if (!aperture.geometry.boundingBox) aperture.geometry.computeBoundingBox();
  const { min, max: maxB } = aperture.geometry.boundingBox!;
  let clipCount = 0;

  if (maxB.z - min.z > 1e-4) {
    // 3D aperture (e.g. a curved dome vault): clip all 12 bounding-box edges against the eye plane.
    for (let i = 0; i < 8; i++) {
      pixelBox[i]
        .set(i & 1 ? maxB.x : min.x, i & 2 ? maxB.y : min.y, i & 4 ? maxB.z : min.z)
        .applyMatrix4(aperture.matrixWorld)
        .applyMatrix4(viewer.matrixWorldInverse);
      if (pixelBox[i].z < PIXEL_CLIP_Z) pixelClip[clipCount++].copy(pixelBox[i]);
    }
    for (const [ia, ib] of BOX_EDGES) {
      const a = pixelBox[ia];
      const b = pixelBox[ib];
      if ((a.z < PIXEL_CLIP_Z) !== (b.z < PIXEL_CLIP_Z)) {
        const t = (PIXEL_CLIP_Z - a.z) / (b.z - a.z);
        pixelClip[clipCount++].lerpVectors(a, b, t);
      }
    }
  } else {
    // Planar aperture: transform the 4 bounding corners in winding order and clip against the eye plane.
    pixelQuad[0].set(min.x, min.y, min.z).applyMatrix4(aperture.matrixWorld).applyMatrix4(viewer.matrixWorldInverse);
    pixelQuad[1].set(maxB.x, min.y, min.z).applyMatrix4(aperture.matrixWorld).applyMatrix4(viewer.matrixWorldInverse);
    pixelQuad[2].set(maxB.x, maxB.y, min.z).applyMatrix4(aperture.matrixWorld).applyMatrix4(viewer.matrixWorldInverse);
    pixelQuad[3].set(min.x, maxB.y, min.z).applyMatrix4(aperture.matrixWorld).applyMatrix4(viewer.matrixWorldInverse);

    for (let i = 0; i < 4; i++) {
      const a = pixelQuad[i];
      const b = pixelQuad[(i + 1) & 3];
      const aIn = a.z < PIXEL_CLIP_Z;
      const bIn = b.z < PIXEL_CLIP_Z;
      if (aIn) pixelClip[clipCount++].copy(a);
      if (aIn !== bIn) {
        const t = (PIXEL_CLIP_Z - a.z) / (b.z - a.z);
        pixelClip[clipCount++].lerpVectors(a, b, t);
      }
    }
  }
  if (clipCount === 0) return out.set(0, 0, 0, 0);

  let left = size.x, top = size.y, right = 0, bottom = 0;
  for (let i = 0; i < clipCount; i++) {
    corner.copy(pixelClip[i]).applyMatrix4(viewer.projectionMatrix);
    const px = (1 + corner.x) * size.x / 2;
    const py = (1 - corner.y) * size.y / 2;
    left = Math.min(left, px);
    right = Math.max(right, px);
    top = Math.min(top, py);
    bottom = Math.max(bottom, py);
  }
  // Round outward to whole pixels so the live view covers every pixel of the opening.
  left = Math.max(0, Math.floor(left));
  top = Math.max(0, Math.floor(top));
  right = Math.min(size.x, Math.ceil(right));
  bottom = Math.min(size.y, Math.ceil(bottom));
  if (right <= left || bottom <= top) return out.set(0, 0, 0, 0);
  return out.set(left, top, right - left, bottom - top);
}

/**
 * Transport the viewer through the doorway, preserving the original screen pixel grid
 * on the aperture plane while smoothly widening the far-distance portal lens (d > 12m)
 * to the framing portal snapshots are taken with.
 */
export function framePortal(camera: THREE.PerspectiveCamera, viewer: THREE.PerspectiveCamera,
  aperture: Aperture, spawn: SpawnPoint, sourceFloor: number, sourceYaw: number,
  size: THREE.Vector2, pixels: THREE.Vector4): void {
  aperture.getWorldPosition(origin);
  if (aperture.userData.useFullOrientation === true) {
    // Full-3D portal (e.g. an overhead dome roof): map the aperture's local frame rigidly into
    // the destination doorway frame so looking up into the dome looks straight into the next room.
    aperture.getWorldQuaternion(fullSrcQuat);
    fullSrcInvQuat.copy(fullSrcQuat).invert();
    fullDestQuat.setFromAxisAngle(up, spawn.yaw);
    fullDeltaQuat.copy(fullDestQuat).multiply(fullSrcInvQuat);

    fullLocalRel.copy(viewer.position).sub(origin).applyQuaternion(fullSrcInvQuat);
    const absDist = Math.abs(fullLocalRel.z);
    const effDist = effectivePortalDistance(absDist);
    const destCenterY = spawn.position[1] + PORTAL_CENTER_Y;
    // Compress lateral/vertical parallax softly so the virtual eye stays inside the destination room's
    // action height (never dipping under its floor or floating above its ceiling/walls).
    const clampedY = THREE.MathUtils.clamp(fullLocalRel.y * 0.22, -1.2, 1.8);
    const clampedX = THREE.MathUtils.clamp(fullLocalRel.x * 0.35, -3.5, 3.5);

    lensRel
      .set(clampedX, clampedY, Math.sign(fullLocalRel.z || 1) * Math.min(effDist, 8.5))
      .applyQuaternion(fullDestQuat);
    camera.position.copy(lensRel).add(lensSpawnPos.set(spawn.position[0], destCenterY, spawn.position[2]));
    camera.quaternion.copy(fullDeltaQuat).multiply(viewer.quaternion);
    camera.coordinateSystem = viewer.coordinateSystem;
    camera.near = viewer.near;
    camera.far = viewer.far;
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    const sx = size.x / pixels.z, sy = size.y / pixels.w;
    crop.makeScale(sx, sy, 1);
    crop.setPosition(sx - 1 - 2 * pixels.x / pixels.z, 1 - sy + 2 * pixels.y / pixels.w, 0);
    camera.projectionMatrix.multiplyMatrices(crop, viewer.projectionMatrix);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    if (fullLocalRel.z > viewer.near && effDist > viewer.near) {
      lensDestNormal.set(-Math.sin(spawn.yaw), 0, -Math.cos(spawn.yaw));
      plane.setFromNormalAndCoplanarPoint(lensDestNormal, lensSpawnPos.fromArray(spawn.position));
      plane.applyMatrix4(camera.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      farCorner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
      const dotVal = clip.dot(farCorner);
      if (dotVal > 0) {
        const webGPU = camera.coordinateSystem === THREE.WebGPUCoordinateSystem;
        clip.multiplyScalar((webGPU ? 1 : 2) / dotVal);
        const m = camera.projectionMatrix.elements;
        m[2] = clip.x - (webGPU ? 0 : m[3]);
        m[6] = clip.y - (webGPU ? 0 : m[7]);
        m[10] = clip.z - (webGPU ? 0 : m[11]);
        m[14] = clip.w - (webGPU ? 0 : m[15]);
        camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      }
    }
    return;
  }
  normal.set(0, 0, 1).transformDirection(aperture.matrixWorld);
  plane.setFromNormalAndCoplanarPoint(normal, origin);
  const distance = plane.distanceToPoint(viewer.position);
  const absDist = Math.abs(distance);
  const effDist = effectivePortalDistance(absDist);
  const ratio = absDist > 1e-4 ? effDist / absDist : 1;

  const flip = distance < 0 ? Math.PI : 0;
  const sourceYawEff = sourceYaw + flip;
  turn.setFromAxisAngle(up, spawn.yaw - sourceYawEff);

  origin.y = sourceFloor;
  lensSpawnPos.fromArray(spawn.position);

  // Pull the virtual camera closer along the portal normal when far away (ratio < 1)
  // while keeping aperture-plane points fixed to their exact screen pixels.
  lensRel.copy(viewer.position).sub(origin);
  if (ratio < 0.9999) {
    lensRel.applyAxisAngle(up, -sourceYawEff);
    lensRel.z *= ratio;
    lensRel.applyAxisAngle(up, spawn.yaw);
    camera.position.copy(lensRel).add(lensSpawnPos);
  } else {
    camera.position.copy(lensRel).applyQuaternion(turn).add(lensSpawnPos);
  }

  camera.quaternion.copy(turn).multiply(viewer.quaternion);
  camera.coordinateSystem = viewer.coordinateSystem;
  camera.near = viewer.near;
  camera.far = viewer.far / Math.max(0.05, ratio);
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  const sx = size.x / pixels.z, sy = size.y / pixels.w;
  crop.makeScale(sx, sy, 1);
  crop.setPosition(sx - 1 - 2 * pixels.x / pixels.z, 1 - sy + 2 * pixels.y / pixels.w, 0);

  if (ratio < 0.9999) {
    lensProjCam.fov = viewer.fov;
    lensProjCam.aspect = viewer.aspect;
    lensProjCam.near = viewer.near;
    lensProjCam.far = camera.far;
    lensProjCam.coordinateSystem = viewer.coordinateSystem;
    lensProjCam.updateProjectionMatrix();

    // M_destToPortal = R(-spawn.yaw) * T(-spawn.position)
    lensMatRot.makeRotationY(-spawn.yaw);
    lensMatTrans.makeTranslation(-lensSpawnPos.x, -lensSpawnPos.y, -lensSpawnPos.z);
    lensMatDestToPortal.multiplyMatrices(lensMatRot, lensMatTrans);

    // Portal-local Z stretch: preserves z = 0 aperture pixels while widening depth FOV by 1/ratio
    lensMatScaleZ.makeScale(1, 1, 1 / ratio);

    // M_portalToSource = T(origin) * R(sourceYawEff)
    lensMatTrans.makeTranslation(origin.x, origin.y, origin.z);
    lensMatRot.makeRotationY(sourceYawEff);
    lensMatPortalToSource.multiplyMatrices(lensMatTrans, lensMatRot);

    lensMatVp
      .multiplyMatrices(crop, lensProjCam.projectionMatrix)
      .multiply(viewer.matrixWorldInverse)
      .multiply(lensMatPortalToSource)
      .multiply(lensMatScaleZ)
      .multiply(lensMatDestToPortal);

    camera.projectionMatrix.multiplyMatrices(lensMatVp, camera.matrixWorld);
  } else {
    camera.projectionMatrix.multiplyMatrices(crop, viewer.projectionMatrix);
  }
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  // Clip geometry on the viewer's side of the destination threshold. Only
  // change depth; x/y must stay registered with the main scene on every frame.
  if (effDist <= viewer.near) return;
  if (ratio < 0.9999) {
    lensDestNormal.set(-Math.sin(spawn.yaw), 0, -Math.cos(spawn.yaw));
    plane.setFromNormalAndCoplanarPoint(lensDestNormal, lensSpawnPos);
    plane.applyMatrix4(camera.matrixWorldInverse);
  } else {
    if (distance > 0) plane.negate();
    plane.applyMatrix4(viewer.matrixWorldInverse);
  }
  clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  farCorner.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(camera.projectionMatrixInverse);
  const dotVal = clip.dot(farCorner);
  if (dotVal <= 0) return;
  const webGPU = camera.coordinateSystem === THREE.WebGPUCoordinateSystem;
  clip.multiplyScalar((webGPU ? 1 : 2) / dotVal);
  const m = camera.projectionMatrix.elements;
  m[2] = clip.x - (webGPU ? 0 : m[3]);
  m[6] = clip.y - (webGPU ? 0 : m[7]);
  m[10] = clip.z - (webGPU ? 0 : m[11]);
  m[14] = clip.w - (webGPU ? 0 : m[15]);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}

/**
 * Stop a portal drawing while leaving its lights on, and return a function that undoes it.
 * Three.js builds a room's shaders for its set of lights, so a preview must light the
 * room exactly as the active room does, or every shader is rebuilt on the crossing frame.
 * Layers rather than `visible`, which would also hide the lights underneath.
 */
function hidePortal(handle: PortalVisualHandle | undefined): () => void {
  const hidden: Array<[THREE.Object3D, number]> = [];
  handle?.group.traverse(object => {
    if ((object as THREE.Light).isLight) return;
    hidden.push([object, object.layers.mask]);
    object.layers.mask = 0;
  });
  return () => {
    for (const [object, mask] of hidden) object.layers.mask = mask;
  };
}

export class PortalPreviews {
  private readonly destinations = new Map<string, Destination>();
  private readonly views = new Map<Aperture, WindowView>();
  private readonly viewPool: WindowViewSlot[] = [];
  private readonly snapshots = new Map<string, PortalSnapshot>();
  private readonly snapshotMaterials = new Map<Aperture, THREE.MeshBasicNodeMaterial>();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly captureCamera = new THREE.PerspectiveCamera();
  private readonly size = new THREE.Vector2();
  private readonly bounds = new THREE.Vector4();
  private readonly frustum = new THREE.Frustum();
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly hits: THREE.Intersection[] = [];
  private readonly viewProjection = new THREE.Matrix4();
  /** Camera, bounds and stand-in opening for the portal at the far end of a previewed room. */
  private readonly farCamera = new THREE.PerspectiveCamera();
  private readonly farBounds = new THREE.Vector4();
  private readonly nearMapping = new THREE.Matrix4();
  private readonly farProxy: Aperture = new THREE.Mesh();
  private readonly farFloor = new THREE.Vector3();
  /** Remember a displayed snapshot or an interrupted fade across culling and room promotion. */
  private readonly savedBlend = new WeakMap<Aperture, { progress: number; fadingToSnapshot: boolean }>();
  private lastElapsed = 0;
  private readonly idle: () => Promise<void>;
  private readonly order: readonly string[];
  private readonly useRouteNetwork: boolean;
  private windowRadius: number;
  private maxLivePortals: number;
  private renderFarPortalsEnabled: boolean;
  private snapshotSize: number;
  private portalResolutionScale: number;
  /** Outer rooms of the window still waiting to load, in order. */
  private queue: string[] = [];
  private queueVersion = 0;
  private generation = 0;
  private windowIds = new Set<string>();
  private trip?: { id: string; done: ReturnType<typeof wakeup> };
  /** The room the player is in, which this cache doesn't own but keeps supplied with snapshots. */
  private activeRoom?: RoomInstance;
  private readonly compileCamera = new THREE.PerspectiveCamera();
  private compileTarget?: THREE.RenderTarget;
  /** Compiles run one after another; three.js shares precompile state between calls. */
  private compiling?: Promise<void>;

  constructor(
    private readonly renderer: THREE.WebGPURenderer,
    private readonly load: LocalLoader,
    private readonly options: PortalPreviewOptions = {},
  ) {
    this.idle = options.idle ?? nextIdle;
    this.order = options.order ?? options.catalog?.map(room => room.id) ?? catalogOrder;
    this.useRouteNetwork = !options.catalog && !options.order && sessionCatalog.worlds.some(room => room.routeLinks || room.warpJunction);
    this.windowRadius = options.windowRadius ?? 2;
    this.maxLivePortals = options.maxLivePortals ?? 4;
    this.renderFarPortalsEnabled = options.renderFarPortals ?? true;
    this.snapshotSize = options.snapshotSize ?? SNAPSHOT_SIZE;
    this.portalResolutionScale = THREE.MathUtils.clamp(options.portalResolutionScale ?? 1.0, 0.4, 1.0);
    this.farProxy.matrixAutoUpdate = false;
  }

  /** Update performance knobs at runtime (for switching between mobile & desktop profiles). */
  setPerformanceOptions(opts: {
    windowRadius?: number;
    maxLivePortals?: number;
    renderFarPortals?: boolean;
    snapshotSize?: number;
    portalResolutionScale?: number;
  }): void {
    if (opts.windowRadius !== undefined) this.windowRadius = Math.max(1, opts.windowRadius);
    if (opts.maxLivePortals !== undefined) this.maxLivePortals = Math.max(1, opts.maxLivePortals);
    if (opts.renderFarPortals !== undefined) this.renderFarPortalsEnabled = opts.renderFarPortals;
    if (opts.snapshotSize !== undefined) this.snapshotSize = Math.max(128, opts.snapshotSize);
    if (opts.portalResolutionScale !== undefined) {
      this.portalResolutionScale = THREE.MathUtils.clamp(opts.portalResolutionScale, 0.4, 1.0);
    }
  }

  private destination(id: string, elapsed: number, forceRetry = false): Destination | undefined {
    const existing = this.destinations.get(id);
    if (existing && !(existing.retryAfter && (forceRetry || performance.now() >= existing.retryAfter))) {
      existing.lastSeen = elapsed;
      return existing;
    }
    const module = this.load(id);
    if (!module) return;
    const generation = this.generation;
    const current = () => generation === this.generation && !entry.discarded;
    const ready = module
      .then(mod => RoomInstance.mount(mod, this.renderer, this.options.catalog))
      .then(room => this.prepareRoom(room, id, entry, current));
    const entry: Destination = {
      ready, lastSeen: elapsed, pinned: this.windowIds.has(id),
    };
    this.destinations.set(id, entry);
    void ready.then(room => {
      if (!current()) return;
      entry.room = room;
      this.applySnapshotsToRoom(room);
    }).catch(error => {
      if (this.options.strictCapture) return; // The capture barrier observes the rejected ready promise.
      entry.retryAfter = performance.now() + 5000;
      console.warn(`Portal preview unavailable for "${id}"`, error);
    });
    return entry;
  }

  /**
   * Do a new room's GPU work before it counts as ready: compile its shaders and
   * photograph both ends, a step per idle slot. A failed step leaves the room usable.
   */
  private async prepareRoom(
    room: RoomInstance, id: string, entry: Destination, current: () => boolean,
  ): Promise<RoomInstance> {
    if (!current()) return room;
    const steps = [
      () => this.compile(room, id, current),
      ...this.snapshotSpawnIds(room).map(spawnId => () => this.captureSnapshot(room, spawnId)),
    ];
    for (const step of steps) {
      if (!entry.urgent) {
        const slot = wakeup();
        entry.wakeIdle = slot.wake;
        await Promise.race([this.idle(), slot.promise]);
        entry.wakeIdle = undefined;
      }
      // Give a selected destination the next available GPU work slot.
      while (current() && this.trip && this.trip.id !== id) await this.trip.done.promise;
      if (!current()) return room;
      try {
        await step();
      } catch (error) {
        if (this.options.strictCapture) {
          this.disposeRoom(room);
          throw error;
        }
        console.warn('Room preparation step failed', error);
      }
    }
    this.applySnapshotsToMounted();
    return room;
  }

  private async compile(room: RoomInstance, id: string, current: () => boolean): Promise<void> {
    // Three.js shares compilation state. A running compile can finish, but waiters
    // must recheck the destination before claiming the renderer.
    while (current()) {
      if (this.trip && this.trip.id !== id) await this.trip.done.promise;
      else if (this.compiling) await this.compiling;
      else break;
    }
    if (!current()) return;
    const work = this.compileScene(room, current);
    this.compiling = work.catch(() => {});
    try {
      await work;
    } finally {
      this.compiling = undefined;
    }
  }

  private async compileScene(room: RoomInstance, current: () => boolean): Promise<void> {
    this.applySnapshotsToRoom(room);
    // Compile everything, not just what one camera happens to see.
    const culled: THREE.Object3D[] = [];
    room.scene.traverse(object => {
      if (!object.frustumCulled) return;
      object.frustumCulled = false;
      culled.push(object);
    });
    this.compileTarget ??= createSceneTarget(1, 1);
    const target = this.renderer.getRenderTarget();
    const previous = target === this.compileTarget ? null : target;
    try {
      this.compileCamera.coordinateSystem = this.renderer.coordinateSystem;
      this.compileCamera.updateProjectionMatrix();
      this.renderer.setRenderTarget(this.compileTarget);
      const pending = this.renderer.compileAsync(room.scene, this.compileCamera);
      // three.js has recorded the target by now. Frames keep drawing while it compiles.
      this.renderer.setRenderTarget(previous);
      await pending;
    } finally {
      // Each time three.js yields and resumes, it leaves the renderer on the compile target.
      this.renderer.setRenderTarget(previous);
      for (const object of culled) object.frustumCulled = true;
    }
    // Prepare hidden interaction effects under the existing serial compile lock.
    // Both portal/HDR targets and low-profile direct screen rendering need pipelines.
    for (const object of room.precompileObjects) {
      // clear()/discard() can invalidate this room during any compilation await.
      // Finish only the in-flight pass; never recreate a detached compile target.
      if (!current()) return;
      await this.compileObjectNow(object, room.scene, true);
      if (!current()) return;
      await this.compileObjectNow(object, room.scene, false);
    }
  }

  /**
   * Pre-compile a single object subtree (such as the hidden FPS local avatar rig) against
   * `targetScene`'s lighting and environment using the same serialized compile lock as
   * background room precompiles. Restores `object.visible` and render target synchronously
   * before awaiting so an invisible FPS rig never flashes on screen.
   */
  async compileObject(
    object: THREE.Object3D,
    targetScene: THREE.Scene,
    useSceneTarget = true,
  ): Promise<void> {
    while (this.compiling) await this.compiling;
    const work = this.compileObjectNow(object, targetScene, useSceneTarget);
    this.compiling = work.catch(() => {});
    try {
      await work;
    } finally {
      if (this.compiling) this.compiling = undefined;
    }
  }

  private async compileObjectNow(
    object: THREE.Object3D,
    targetScene: THREE.Scene,
    useSceneTarget: boolean,
  ): Promise<void> {
    const prevVisible = object.visible;
    const culled: THREE.Object3D[] = [];
    object.visible = true;
    object.traverse((child) => {
      if (!child.frustumCulled) return;
      child.frustumCulled = false;
      culled.push(child);
    });
    object.updateMatrixWorld(true);

    const compileTarget = useSceneTarget ? (this.compileTarget ??= createSceneTarget(1, 1)) : null;
    const target = this.renderer.getRenderTarget();
    const previous = this.compileTarget && target === this.compileTarget ? null : target;
    let pending: Promise<unknown> | undefined;
    try {
      this.compileCamera.coordinateSystem = this.renderer.coordinateSystem;
      this.compileCamera.updateProjectionMatrix();
      this.renderer.setRenderTarget(compileTarget);
      pending = this.renderer.compileAsync(object, this.compileCamera, targetScene);
    } finally {
      // Projection into Three.js's precompile queue runs synchronously before the first await.
      // Restore visibility, culling, and the active render target immediately so live FPS frames
      // never flash the avatar or draw into the 1x1 compile target while pipelines finish.
      object.visible = prevVisible;
      for (const child of culled) child.frustumCulled = true;
      this.renderer.setRenderTarget(previous);
    }
    try {
      await pending;
    } finally {
      this.renderer.setRenderTarget(previous);
    }
  }

  prepare(id: string, urgent = true): Promise<RoomInstance> | undefined {
    const dest = this.destination(id, this.lastElapsed, urgent);
    if (dest) {
      dest.pinned = true;
      if (urgent) {
        dest.urgent = true;
        dest.wakeIdle?.();
      }
    }
    return dest?.ready;
  }

  /** Prepare exactly the scenes the next draw can see, including nested route gates. */
  async waitForVisibleRooms(room: RoomInstance, elapsed: number): Promise<void> {
    this.lastElapsed = elapsed;
    const destinations = new Map<string, Promise<RoomInstance>>();
    const ready = (id: string) => {
      let promise = destinations.get(id);
      if (!promise) {
        promise = this.prepare(id, true);
        if (!promise) throw new Error(`Missing local preview for "${id}"`);
        destinations.set(id, promise);
      }
      return promise;
    };
    await Promise.all(room.portals.map(async ({ portal }) => {
      if (portal.remoteUrl) return;
      const near = await ready(portal.targetWorldId);
      if (!this.renderFarPortalsEnabled) return;
      if (portal.targetSpawnId !== 'entrance' && portal.targetSpawnId !== 'exit') return;
      const far = near.portals.find(p => p.aperture.userData.routeGate && p.portal.id !== portal.targetSpawnId && !p.portal.remoteUrl);
      if (far) await ready(far.portal.targetWorldId);
    }));
  }

  /** True when `id` is already mounted and prepared in the preview cache. */
  hasReady(id: string): boolean {
    return Boolean(this.destinations.get(id)?.room);
  }

  /**
   * Hand a previously active room back into the preview cache so turning around
   * or stepping back through the entrance portal has zero reload delay. The room
   * goes back to preview mode, so its player-only behavior stops.
   */
  retain(id: string, room: RoomInstance): void {
    room.deactivate();
    const existing = this.destinations.get(id);
    if (existing && existing.room !== room) {
      this.discard(existing);
    }
    this.applySnapshotsToRoom(room);
    this.destinations.set(id, {
      ready: Promise.resolve(room),
      room,
      lastSeen: this.lastElapsed,
      pinned: true,
    });
  }

  /** Prepare the room the player is travelling to, ahead of anything still queued. */
  travelTo(id: string): Promise<RoomInstance> | undefined {
    this.finishTrip();
    const ready = this.prepare(id);
    if (!ready) return;
    const trip = { id, done: wakeup() };
    this.trip = trip;
    const finish = () => {
      if (this.trip === trip) this.finishTrip();
    };
    void ready.then(finish, finish);
    void this.loadQueued(trip.done.promise);
    return ready;
  }

  private finishTrip(): void {
    const trip = this.trip;
    if (!trip) return;
    this.trip = undefined;
    const dest = this.destinations.get(trip.id);
    if (dest) {
      dest.urgent = false;
      dest.pinned = this.windowIds.has(trip.id);
      dest.lastSeen = this.lastElapsed;
    }
    trip.done.wake();
  }

  /**
   * Centre the room window on the player's room. Its neighbours load at once and
   * the outer rooms queue behind them, one at a time. Rooms outside the window are
   * unpinned, so they unload once they've gone unseen for a few seconds.
   * Resolves when the neighbours are ready.
   */
  syncPinnedForRoom(room: RoomInstance, heading: Heading = 1, startup = false): Promise<void> {
    this.finishTrip();
    this.activeRoom = room;
    if (room.routeGatesDisabled && room.portals.length === 0) {
      this.windowIds = new Set();
      this.queue = [];
      for (const dest of this.destinations.values()) {
        if (dest.pinned) {
          dest.pinned = false;
          dest.urgent = false;
          dest.lastSeen = this.lastElapsed;
        }
      }
      return Promise.resolve();
    }
    const center = room.module.manifest.id;
    const window = this.nearbyRooms(center, heading);
    // Include static side links: warp junctions must warm every reachable doorway.
    const neighbours = new Set(window.filter(entry => entry.distance === 1).map(entry => entry.id));
    for (const { portal } of room.portals) {
      if (!portal.remoteUrl) {
        neighbours.add(portal.targetWorldId);
      }
    }
    neighbours.delete(center);

    this.windowIds = new Set([...neighbours, ...window.map(entry => entry.id)]);
    for (const [id, dest] of this.destinations) {
      if (this.windowIds.has(id)) {
        dest.pinned = true;
      } else if (dest.pinned) {
        dest.pinned = false;
        dest.urgent = false;
        dest.lastSeen = this.lastElapsed;
      }
    }

    const pending = [...neighbours].map(id => this.prepare(id, startup)?.catch(() => {}));
    this.queue = window
      .map(entry => entry.id)
      .filter(id => !neighbours.has(id) && this.needsLoad(id));
    const ready = Promise.all(pending).then(() => {});
    if (!this.options.strictCapture) void this.loadQueued(ready);
    return ready;
  }

  /** Whether `id` is one of the rooms kept loaded around `centerId`. */
  keeps(centerId: string, id: string): boolean {
    return this.nearbyRooms(centerId, 1).some(entry => entry.id === id);
  }

  private nearbyRooms(center: string, heading: Heading) {
    return this.useRouteNetwork
      ? connectedRoomWindow(sessionCatalog.worlds, center, heading, this.windowRadius)
      : roomWindow(this.order, center, heading, this.windowRadius);
  }

  private needsLoad(id: string): boolean {
    const dest = this.destinations.get(id);
    return !dest?.room && (!dest?.retryAfter || performance.now() >= dest.retryAfter);
  }

  /** Load queued rooms one after another, each starting when there's spare time. */
  private async loadQueued(ready: Promise<unknown>): Promise<void> {
    const version = ++this.queueVersion;
    await ready;
    while (version === this.queueVersion && this.queue.length) {
      await this.idle();
      if (version !== this.queueVersion) return;
      const id = this.queue.shift()!;
      await this.prepare(id, false)?.catch(() => {});
    }
  }

  /** A destination a portal wants to show. Queued rooms wait their turn. */
  private request(id: string, elapsed: number): Destination | undefined {
    if (this.queue.includes(id) && !this.destinations.get(id)?.room) return;
    return this.destination(id, elapsed);
  }

  /** Synchronously take ownership of an already-mounted preview room (zero-frame-delay promotion). */
  takeReady(id: string): RoomInstance | undefined {
    const dest = this.destinations.get(id);
    if (!dest?.room) return undefined;
    this.destinations.delete(id);
    return dest.room;
  }

  /** Transfer ownership of the actual preview scene, including an in-flight mount. */
  take(id: string): Promise<RoomInstance> | undefined {
    const dest = this.destinations.get(id);
    this.destinations.delete(id);
    return dest?.ready;
  }

  /** Dispose a room this cache no longer tracks, releasing the snapshot materials on its portals. */
  disposeRoom(room: RoomInstance): void {
    if (this.activeRoom === room) this.activeRoom = undefined;
    this.releaseRoomSnapshotMaterials(room);
    room.dispose();
  }

  private getSnapshot(portal: PortalDefinition): PortalSnapshot | undefined {
    if (portal.remoteUrl) return undefined;
    return this.snapshots.get(snapshotKey(portal.targetWorldId, portal.targetSpawnId));
  }

  private snapshotSpawnIds(room: RoomInstance): string[] {
    return [...new Set(['entrance', 'exit', ...Object.keys(room.module.manifest.spawns).filter(id => id !== 'default')])];
  }

  /** Cache each arrival sightline separately, including junction side doors. */
  private captureSnapshot(room: RoomInstance, spawnId: string): void {
    this.applySnapshotsToRoom(room);
    const key = snapshotKey(room.module.manifest.id, spawnId);
    let snap = this.snapshots.get(key);
    if (!snap) {
      const target = createSceneTarget(this.snapshotSize, this.snapshotSize);
      snap = { target, radius: SNAPSHOT_RADIUS, refDistance: SNAPSHOT_REF_DISTANCE };
      this.snapshots.set(key, snap);
    }

    // Photograph a capture frame without advancing the room once per snapshot angle.
    const dt = this.options.strictCapture ? 0 : 0.016;
    const time = this.options.strictCapture ? this.lastElapsed : 1;
    room.update(dt, time);
    const shapeTime = this.options.portalShapeTime?.(room.module.manifest.id, time);
    for (const h of room.portals) h.update?.(dt, time, shapeTime);
    const spawn = room.portalAnchor(spawnId);
    const forward = new THREE.Vector3(-Math.sin(spawn.yaw), 0, -Math.cos(spawn.yaw));
    const center = new THREE.Vector3(
      spawn.position[0],
      spawn.position[1] + PORTAL_CENTER_Y,
      spawn.position[2],
    );

    const fovDeg = 2 * Math.atan(snap.radius / snap.refDistance) * (180 / Math.PI);
    this.captureCamera.coordinateSystem = this.renderer.coordinateSystem;
    this.captureCamera.fov = fovDeg;
    this.captureCamera.aspect = 1;
    this.captureCamera.near = snap.refDistance;
    this.captureCamera.far = snap.refDistance + 260;
    this.captureCamera.position.copy(center).addScaledVector(forward, -snap.refDistance);
    this.captureCamera.lookAt(center);
    this.captureCamera.updateProjectionMatrix();
    this.captureCamera.updateMatrixWorld();

    const receiving = room.portals.find(p => p.portal.id === spawnId);
    const previousTarget = this.renderer.getRenderTarget();
    // Offset linear fog by refDistance during capture so fog starts at the threshold
    // rather than behind the capture camera (prevents washing out sunlit rooms!).
    const sceneFog = room.scene.fog;
    const savedNear = sceneFog instanceof THREE.Fog ? sceneFog.near : 0;
    const savedFar = sceneFog instanceof THREE.Fog ? sceneFog.far : 0;
    if (sceneFog instanceof THREE.Fog) {
      sceneFog.near = savedNear + snap.refDistance;
      sceneFog.far = savedFar + snap.refDistance;
    }
    const showReceiving = hidePortal(receiving);
    try {
      this.renderer.setRenderTarget(snap.target);
      this.renderer.render(room.scene, this.captureCamera);
    } finally {
      if (sceneFog instanceof THREE.Fog) {
        sceneFog.near = savedNear;
        sceneFog.far = savedFar;
      }
      showReceiving();
      this.renderer.setRenderTarget(previousTarget);
    }
  }

  /**
   * Apply POV-aware cached snapshot materials to every local portal inside a room,
   * so portals too far away to draw live never show a swirling placeholder and blend
   * into atmospheric distance fog.
   */
  applySnapshotsToRoom(room: RoomInstance): void {
    if (!room.portals?.length) return;
    for (const handle of room.portals) {
      if (handle.portal.remoteUrl) continue;
      const snap = this.getSnapshot(handle.portal);
      if (!snap) continue;
      if (this.snapshotMaterials.has(handle.aperture)) continue;

      const mat = createPortalWindowMaterial();
      mat.side = isOneWay(handle) ? THREE.FrontSide : THREE.DoubleSide;
      // Same source-room atmosphere as live windows, so promotion cannot pop
      // from a hazy snapshot to a clear live image.
      mat.colorNode = buildSnapshotColorNode(snap, handle.aperture);
      this.snapshotMaterials.set(handle.aperture, mat);

      const activeView = this.views.get(handle.aperture);
      if (activeView) {
        activeView.fallback = mat;
        bindViewSnapshot(activeView.slot, snap, handle.aperture);
      } else {
        handle.aperture.material = mat;
      }
    }
  }

  /**
   * Photograph the active and every mounted room again now that they can see each
   * other's snapshots, so portals inside nearby snapshots show real rooms too.
   */
  async refreshSnapshots(activeRoom: RoomInstance): Promise<void> {
    this.activeRoom = activeRoom;
    if (activeRoom.routeGatesDisabled && activeRoom.portals.length === 0) return;
    this.applySnapshotsToMounted();
    for (const room of this.mountedRooms()) {
      for (const spawnId of this.snapshotSpawnIds(room)) this.captureSnapshot(room, spawnId);
    }
    this.applySnapshotsToMounted();
  }

  private mountedRooms(): RoomInstance[] {
    const rooms = new Set<RoomInstance>();
    if (this.activeRoom) rooms.add(this.activeRoom);
    for (const dest of this.destinations.values()) {
      if (dest.room) rooms.add(dest.room);
    }
    return [...rooms];
  }

  private applySnapshotsToMounted(): void {
    for (const room of this.mountedRooms()) this.applySnapshotsToRoom(room);
  }

  private releaseRoomSnapshotMaterials(room: RoomInstance): void {
    if (!room.portals?.length) return;
    for (const handle of room.portals) {
      const mat = this.snapshotMaterials.get(handle.aperture);
      if (mat) {
        mat.dispose();
        this.snapshotMaterials.delete(handle.aperture);
      }
    }
  }

  private discard(dest: Destination): Promise<void> {
    dest.discarded = true;
    dest.wakeIdle?.();
    return dest.ready.then(room => {
      this.releaseRoomSnapshotMaterials(room);
      room.dispose();
    }, () => {});
  }

  private allocateViewSlot(oneWay: boolean): WindowViewSlot {
    const idx = this.viewPool.findIndex(s => s.oneWay === oneWay);
    if (idx >= 0) {
      return this.viewPool.splice(idx, 1)[0];
    }

    const isWebGPU = this.renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
    const scale = this.portalResolutionScale;
    const targetW = Math.max(1, Math.round(this.size.x * scale));
    const targetH = Math.max(1, Math.round(this.size.y * scale));
    const target = createSceneTarget(targetW, targetH);
    const material = createPortalWindowMaterial();
    material.side = oneWay ? THREE.FrontSide : THREE.DoubleSide;

    const bounds = new THREE.Vector4(0, 0, this.size.x, this.size.y);
    const pixels = bounds.clone();
    const rect = uniform(pixels);
    const targetSize = uniform(new THREE.Vector2(target.width, target.height));
    const resScale = uniform(scale);
    const liveBlend = uniform(1.0);
    const hasSnap = uniform(0.0);
    const lens = createSnapshotLens(SNAPSHOT_RADIUS * 2.0);

    // The live view sits in the target's top-left corner at `resScale` texels per screen pixel.
    // Clamp inside the active sub-viewport so linear filtering never bleeds cleared texels at tiny portal edges.
    const scaledExtent = max(rect.zw.mul(resScale).sub(0.5), vec2(0.5));
    const samplePx = clamp(screenCoordinate.sub(rect.xy).mul(resScale), vec2(0.5), scaledExtent);
    const liveColor = texture(target.texture, samplePx.div(targetSize));
    const snapTexNode = texture(target.texture, lens.uv);
    const blended = mix(snapTexNode, liveColor, liveBlend);
    material.colorNode = mix(liveColor, blended, hasSnap);

    // Preserve aperture silhouette if the plane lies near the eye
    const mvp = cameraProjectionMatrix.mul(vec4(positionView, 1));
    const nearZ = isWebGPU ? 0 : mvp.w.negate();
    material.vertexNode = vec4(mvp.xy, mvp.z.max(nearZ), mvp.w);

    return { oneWay, target, material, bounds, pixels, targetSize, resScale, liveBlend, hasSnap, lens, snapTexNode };
  }

  /**
   * Size a window's target to the scaled drawing buffer (only when size/scale changes)
   * and limit this frame's render to the portal's on-screen rectangle. `origin` is the
   * screen position of the pass that will draw the opening (zero for the main view).
   */
  private fitViewTarget(slot: WindowViewSlot, bounds: THREE.Vector4, originX = 0, originY = 0): void {
    const { target } = slot;
    const scale = this.portalResolutionScale;
    const wantW = Math.max(1, Math.round(this.size.x * scale));
    const wantH = Math.max(1, Math.round(this.size.y * scale));
    if (target.width !== wantW || target.height !== wantH) {
      target.setSize(wantW, wantH);
      slot.targetSize.value.set(wantW, wantH);
    }
    slot.resScale.value = scale;
    slot.bounds.copy(bounds);
    slot.pixels.set(bounds.x - originX, bounds.y - originY, bounds.z, bounds.w);
    target.viewport.set(
      0,
      0,
      Math.max(1, Math.round(bounds.z * scale)),
      Math.max(1, Math.round(bounds.w * scale)),
    );
  }

  private view(
    handle: PortalVisualHandle,
    bounds: THREE.Vector4,
    snapshot?: PortalSnapshot,
    originX = 0,
    originY = 0,
  ): WindowView {
    const aperture = handle.aperture;
    const existing = this.views.get(aperture);
    if (existing) {
      this.fitViewTarget(existing.slot, bounds, originX, originY);
      return existing;
    }

    const slot = this.allocateViewSlot(isOneWay(handle));
    this.fitViewTarget(slot, bounds, originX, originY);

    const saved = this.savedBlend.get(aperture);
    const progress = snapshot ? saved?.progress ?? 1 : 1;
    this.savedBlend.delete(aperture);

    if (snapshot) {
      bindViewSnapshot(slot, snapshot, aperture);
    } else {
      slot.hasSnap.value = 0.0;
    }

    const fallback = this.snapshotMaterials.get(aperture) ?? aperture.material;
    const view: WindowView = {
      slot,
      fallback,
      blendProgress: progress,
      fadingToSnapshot: false,
    };
    this.views.set(aperture, view);
    return view;
  }

  private release(aperture: Aperture, view: WindowView): void {
    aperture.material = view.fallback;
    this.viewPool.push(view.slot);
    this.views.delete(aperture);
  }

  /** Release only active aperture WindowViews (keeping preloaded rooms & snapshots intact). */
  releaseViews(): void {
    for (const [aperture, view] of this.views) {
      this.savedBlend.set(aperture, { progress: view.blendProgress, fadingToSnapshot: view.fadingToSnapshot });
      this.release(aperture, view);
    }
  }

  /** Four corner hits inside a convex opening (or a guaranteed solid core)
   * mean the entire viewport looks through it. Never use a noisy outer contour. */
  fillsView(aperture: Aperture, viewer: THREE.PerspectiveCamera): boolean {
    const coreRadius = aperture.userData.portalCoreRadius as number | undefined;
    const solidCore = typeof coreRadius === 'number' && Number.isFinite(coreRadius) && coreRadius > 0;
    if (!solidCore && !(aperture.geometry instanceof THREE.PlaneGeometry || aperture.geometry instanceof THREE.CircleGeometry)) return false;
    const localZ = aperture.worldToLocal(origin.copy(viewer.position)).z;
    if (aperture.userData.oneWay === true) {
      if (localZ <= 0 || localZ > 0.55) return false;
    } else {
      if (Math.abs(localZ) === 0 || Math.abs(localZ) > 0.55) return false;
    }
    for (const x of [-1, 1]) {
      for (const y of [-1, 1]) {
        this.ray.setFromCamera(this.ndc.set(x, y), viewer);
        if (solidCore) {
          const localRay = this.ray.ray.clone().applyMatrix4(aperture.matrixWorld.clone().invert());
          const hit = localRay.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3());
          if (!hit || Math.hypot(hit.x, hit.y) >= coreRadius!) return false;
          continue;
        }
        this.hits.length = 0;
        aperture.raycast(this.ray, this.hits);
        if (!this.hits.length) return false;
      }
    }
    return true;
  }

  render(handles: PortalVisualHandle[], viewer: THREE.PerspectiveCamera,
    dt: number, elapsed: number, transitAvatar?: TransitAvatarState): boolean {
    this.lastElapsed = elapsed;
    viewer.updateMatrixWorld();
    this.renderer.getDrawingBufferSize(this.size);
    this.camera.coordinateSystem = this.renderer.coordinateSystem;
    this.farCamera.coordinateSystem = this.renderer.coordinateSystem;
    this.viewProjection.multiplyMatrices(viewer.projectionMatrix, viewer.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProjection, viewer.coordinateSystem);

    const inFrustum = handles.filter(({ portal, aperture }) => {
      if (portal.remoteUrl) return false;
      aperture.updateWorldMatrix(true, false);
      return this.frustum.intersectsObject(aperture);
    }).sort((a, b) => a.triggerCenter.distanceToSquared(viewer.position) -
      b.triggerCenter.distanceToSquared(viewer.position));
    const visible = inFrustum.slice(0, this.maxLivePortals);

    const used = new Set<Aperture>();
    const shownAsSnapshot = new Set<Aperture>();
    const animated = new Map<RoomInstance, PortalVisualHandle | undefined>();
    const previous = this.renderer.getRenderTarget();
    let presented = false;
    try {
      for (const handle of visible) {
        const { portal, aperture } = handle;
        const dest = this.request(portal.targetWorldId, elapsed);
        const room = dest?.room;
        if (!room) {
          this.savedBlend.set(aperture, { progress: 0, fadingToSnapshot: true });
          shownAsSnapshot.add(aperture);
          continue;
        }
        portalPixels(aperture, viewer, this.size, this.bounds);
        if (!this.bounds.z || !this.bounds.w) continue;
        const receiving = room.portals.find(p => p.portal.id === portal.targetSpawnId);
        this.animate(room, receiving, dt, elapsed, animated);
        const spawn = room.portalAnchor(portal.targetSpawnId);
        framePortal(this.camera, viewer, aperture, spawn,
          portal.position[1], portal.yaw ?? 0, this.size, this.bounds);
        const direct = this.fillsView(aperture, viewer);

        // Draw the portal at the far end of this room first, so this room's view shows it live.
        if (this.renderFarPortalsEnabled) {
          this.renderFarPortal(handle, room, spawn, viewer, direct, dt, elapsed, animated, used, shownAsSnapshot);
        }

        if (direct) {
          this.camera.projectionMatrix.copy(viewer.projectionMatrix);
          this.camera.projectionMatrixInverse.copy(viewer.projectionMatrixInverse);
          this.renderer.setRenderTarget(previous);
        } else {
          const snap = this.getSnapshot(portal);
          const view = this.view(handle, this.bounds, snap);
          view.fadingToSnapshot = false;
          updateLiveBlend(view, dt);
          aperture.material = view.slot.material;
          used.add(aperture);
          this.renderer.setRenderTarget(view.slot.target);
        }

        // Mirror the local character into the destination room while crossing the threshold
        // so you watch your character step right into the next room as the camera follows!
        let attachedProxy = false;
        if (transitAvatar?.visible && !handle.useFullOrientation) {
          proxyLocal.copy(transitAvatar.position);
          handle.group.worldToLocal(proxyLocal);
          if (Math.abs(proxyLocal.x) < (handle.openingRadius ?? PORTAL_RADIUS) + 1.5 && Math.abs(proxyLocal.z) < 16) {
            aperture.getWorldPosition(proxyOrigin);
            proxyNormal.set(0, 0, 1).transformDirection(aperture.matrixWorld);
            proxyPlane.setFromNormalAndCoplanarPoint(proxyNormal, proxyOrigin);
            const viewerDist = proxyPlane.distanceToPoint(viewer.position);
            const flip = viewerDist < 0 ? Math.PI : 0;
            const deltaYaw = spawn.yaw - (portal.yaw ?? 0) - flip;
            proxyTurn.setFromAxisAngle(up, deltaYaw);
            proxyOrigin.y = portal.position[1];
            proxyPos.copy(transitAvatar.position).sub(proxyOrigin).applyQuaternion(proxyTurn);
            proxyPos.add(proxyOrigin.fromArray(spawn.position));
            transitAvatar.rig.position.copy(proxyPos);
            transitAvatar.rig.rotation.y = transitAvatar.yaw + deltaYaw;
            room.scene.add(transitAvatar.rig);
            attachedProxy = true;
          }
        }

        // Fog starts at the threshold: offset it by the virtual camera's compressed distance.
        const distToPortal = Math.hypot(viewer.position.x - portal.position[0], viewer.position.z - portal.position[2]);
        try {
          this.renderRoom(room, this.camera, receiving, effectivePortalDistance(distToPortal));
        } finally {
          if (attachedProxy && transitAvatar) room.scene.remove(transitAvatar.rig);
        }
        if (direct) {
          presented = true;
          break;
        }
      }
    } finally {
      this.renderer.setRenderTarget(previous);
    }
    if (!presented) {
      for (let i = this.maxLivePortals; i < inFrustum.length; i++) {
        const aperture = inFrustum[i].aperture;
        if (this.snapshotMaterials.has(aperture)) {
          this.savedBlend.set(aperture, { progress: 0, fadingToSnapshot: true });
          shownAsSnapshot.add(aperture);
        }
      }
    }
    for (const [aperture, view] of this.views) {
      if (!used.has(aperture)) {
        if (!shownAsSnapshot.has(aperture)) {
          this.savedBlend.set(aperture, { progress: view.blendProgress, fadingToSnapshot: view.fadingToSnapshot });
        }
        this.release(aperture, view);
      }
    }
    for (const [key, dest] of this.destinations) {
      if (!dest.pinned && elapsed - dest.lastSeen > 4) {
        this.destinations.delete(key);
        this.discard(dest);
      }
    }
    return presented;
  }

  private animate(room: RoomInstance, receiving: PortalVisualHandle | undefined, dt: number, elapsed: number,
    animated: Map<RoomInstance, PortalVisualHandle | undefined>): void {
    const shapeTime = this.options.portalShapeTime?.(room.module.manifest.id, elapsed);
    if (animated.has(room)) {
      // A second view into this room can expose the gate hidden in the first view.
      const deferred = animated.get(room);
      if (deferred && deferred !== receiving) {
        deferred.update?.(0, elapsed, shapeTime);
        animated.set(room, undefined);
      }
      return;
    }
    room.update(dt, elapsed);
    for (const portal of room.portals) {
      if (portal === receiving && portal.advanceWhileHidden) portal.advanceWhileHidden(elapsed, shapeTime);
      else portal.update?.(dt, elapsed, shapeTime);
    }
    animated.set(room, receiving?.advanceWhileHidden ? receiving : undefined);
  }

  /** Render a destination room with its fog starting at the threshold and its receiving portal hidden. */
  private renderRoom(room: RoomInstance, camera: THREE.Camera, receiving: PortalVisualHandle | undefined, fogOffset: number): void {
    const fog = room.scene.fog instanceof THREE.Fog ? room.scene.fog : null;
    const fogNear = fog?.near ?? 0;
    const fogFar = fog?.far ?? 0;
    if (fog) {
      fog.near = fogNear + fogOffset;
      fog.far = fogFar + fogOffset;
    }
    const showReceiving = hidePortal(receiving);
    try {
      this.renderer.render(room.scene, camera);
    } finally {
      if (fog) {
        fog.near = fogNear;
        fog.far = fogFar;
      }
      showReceiving();
    }
  }

  /**
   * Draw the route gate at the far end of a previewed room live, through the same lens
   * it will use once the player walks into that room. Seen from here it sits behind the
   * near portal, so place a stand-in for it in this world with the near portal's mapping
   * and frame it like any other opening. When the player crosses, the gate becomes an
   * opening in the active room and its view simply carries on, so nothing jumps.
   * Other portals in previewed rooms keep their snapshots.
   */
  private renderFarPortal(
    near: PortalVisualHandle,
    room: RoomInstance,
    spawn: SpawnPoint,
    viewer: THREE.PerspectiveCamera,
    direct: boolean,
    dt: number,
    elapsed: number,
    animated: Map<RoomInstance, PortalVisualHandle | undefined>,
    used: Set<Aperture>,
    shownAsSnapshot: Set<Aperture>,
  ): void {
    // The lens stretches depth along the near portal's axis, which only lines up with the
    // far gate when we arrive at one of this room's route thresholds.
    const arrival = near.portal.targetSpawnId;
    if (arrival !== 'entrance' && arrival !== 'exit') return;
    const far = room.portals.find(
      p => p.aperture.userData.routeGate && p.portal.id !== arrival && !p.portal.remoteUrl && !p.useFullOrientation,
    );
    if (!far) return;
    const farRoom = this.request(far.portal.targetWorldId, elapsed)?.room;
    if (!farRoom) {
      this.savedBlend.set(far.aperture, { progress: 0, fadingToSnapshot: true });
      shownAsSnapshot.add(far.aperture);
      return;
    }

    const turn = portalMapping(viewer.position, near.aperture, spawn,
      near.portal.position[1], near.portal.yaw ?? 0, this.nearMapping);
    far.aperture.updateWorldMatrix(true, false);
    this.farProxy.geometry = far.aperture.geometry;
    this.farProxy.matrix.multiplyMatrices(this.nearMapping, far.aperture.matrixWorld);
    this.farProxy.updateMatrixWorld(true);

    // Only the part of the far opening visible through the near opening needs drawing.
    portalPixels(this.farProxy, viewer, this.size, this.farBounds);
    const fb = this.farBounds;
    const nb = this.bounds;
    const left = Math.max(fb.x, nb.x);
    const top = Math.max(fb.y, nb.y);
    const right = Math.min(fb.x + fb.z, nb.x + nb.z);
    const bottom = Math.min(fb.y + fb.w, nb.y + nb.w);
    if (right <= left || bottom <= top) return;
    fb.set(left, top, right - left, bottom - top);

    const area = fb.z * fb.w;
    const snapshotMaterial = this.snapshotMaterials.get(far.aperture);
    const live = this.views.get(far.aperture);
    const alreadyUsed = used.has(far.aperture);
    if (alreadyUsed) {
      // A closer portal already stepped this opening's live blend for the current frame.
      if (snapshotMaterial && area < NESTED_SNAPSHOT_AREA) {
        far.aperture.material = snapshotMaterial;
        return;
      }
    } else {
      const saved = this.savedBlend.get(far.aperture);
      const wasLive = live ? !live.fadingToSnapshot : !!saved && saved.progress > 0 && !saved.fadingToSnapshot;
      const minArea = wasLive ? NESTED_SNAPSHOT_AREA : NESTED_LIVE_AREA;
      const useSnapshot = !!snapshotMaterial && area < minArea;
      if (live) {
        live.fadingToSnapshot = useSnapshot;
        updateLiveBlend(live, dt);
      }
      if (snapshotMaterial && useSnapshot && (!live || live.blendProgress === 0)) {
        // The parent draws next, before end-of-frame cleanup releases any old live slot.
        far.aperture.material = snapshotMaterial;
        this.savedBlend.set(far.aperture, { progress: 0, fadingToSnapshot: true });
        shownAsSnapshot.add(far.aperture);
        return;
      }
    }
    far.group.updateWorldMatrix(true, false);
    this.farFloor.setFromMatrixPosition(far.group.matrixWorld).applyMatrix4(this.nearMapping);
    const receiving = farRoom.portals.find(p => p.portal.id === far.portal.targetSpawnId);
    this.animate(farRoom, receiving, dt, elapsed, animated);
    const farSpawn = farRoom.portalAnchor(far.portal.targetSpawnId);
    framePortal(this.farCamera, viewer, this.farProxy, farSpawn,
      this.farFloor.y, (far.portal.yaw ?? 0) + turn, this.size, fb);

    // The near room is drawn into its own window unless it fills the view, so sample
    // relative to wherever that pass starts on screen.
    const farSnap = this.getSnapshot(far.portal);
    const view = this.view(far, fb, farSnap, direct ? 0 : nb.x, direct ? 0 : nb.y);
    if (!alreadyUsed && !live) updateLiveBlend(view, dt);
    far.aperture.material = view.slot.material;
    used.add(far.aperture);
    this.renderer.setRenderTarget(view.slot.target);
    const farDistance = Math.hypot(viewer.position.x - this.farFloor.x, viewer.position.z - this.farFloor.z);
    this.renderRoom(farRoom, this.farCamera, receiving, effectivePortalDistance(farDistance));
  }

  async clear(): Promise<void> {
    this.queueVersion++;
    this.generation++;
    this.finishTrip();
    this.windowIds.clear();
    this.queue = [];
    this.activeRoom = undefined;
    const target = this.compileTarget;
    this.compileTarget = undefined;
    const compileFinished = this.compiling ?? Promise.resolve();
    this.releaseViews();
    // Detach this generation now. GPU resources that a compile may still be
    // reading stay alive until that compile releases the renderer.
    const slots = this.viewPool.splice(0);
    const materials = [...this.snapshotMaterials.values()];
    const snapshots = [...this.snapshots.values()];
    this.snapshotMaterials.clear();
    this.snapshots.clear();
    const discarded = Array.from(this.destinations.values(), dest => this.discard(dest));
    this.destinations.clear();

    await compileFinished;
    if (this.options.strictCapture) await Promise.all(discarded);
    for (const slot of slots) {
      slot.target.dispose();
      slot.material.dispose();
    }
    for (const mat of materials) mat.dispose();
    for (const snap of snapshots) snap.target.dispose();
    target?.dispose();
  }
}
