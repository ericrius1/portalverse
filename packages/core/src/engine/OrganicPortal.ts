import * as THREE from 'three/webgpu';
import { PortalMetaballs } from './portalMetaballs';
import { LayeredSpiralPortal } from './LayeredSpiralPortal';
import { observeOrganicPortalSettings, organicPortalDefaults } from './organicPortalTuning';
import type { PortalDefinition, PortalVisualHandle } from '../types';
import { PORTAL_CENTER_Y, PORTAL_RADIUS } from '../portal/roomLayout';

const SEGMENTS = 160;
const RADIUS = PORTAL_RADIUS - .08;
const BOUND = PORTAL_RADIUS + .3;
export const ORGANIC_PORTAL_SCALE = .8;
const CENTER_Y = PORTAL_CENTER_Y * ORGANIC_PORTAL_SCALE;

/** A gently breathing radial opening, free to extend below the transparent floor. */
export function organicPortalRadius(angle: number, elapsed: number, phase = 0, wobble = 1): number {
  const t = elapsed * .22;
  const bulge = .11 * Math.sin(2 * angle + t + phase)
    + .075 * Math.sin(3 * angle - t * .73 + phase * 1.7)
    + .035 * Math.sin(5 * angle + t * .47 - phase);
  const base = RADIUS + .08 * (1 - Math.min(wobble, 1));
  return base + bulge * wobble;
}

/** CPU geometry keeps live windows, snapshots and ray hits on the same moving edge. */
export function createOrganicPortal(portal: PortalDefinition, options: { passage?: boolean; routeGate?: boolean } = {}): PortalVisualHandle {
  const group = new THREE.Group();
  group.name = 'Organic portal';
  group.position.fromArray(portal.position);
  group.rotation.y = portal.yaw ?? 0;
  let hash = 0;
  for (const char of portal.id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  const phase = hash % 1000 / 1000 * Math.PI * 2;
  let elapsed = 0, previousElapsed: number | undefined;
  let settings = { ...organicPortalDefaults };
  let revealScale = 1;
  const triggerCenter = new THREE.Vector3(portal.position[0], portal.position[1] + CENTER_Y, portal.position[2]);
  let merged: PortalMetaballs | undefined;
  let layered: LayeredSpiralPortal | undefined;
  const geometry = new THREE.BufferGeometry();
  const positions = new Float32Array((SEGMENTS + 2) * 3);
  const uvs = new Float32Array((SEGMENTS + 2) * 2);
  uvs[0] = uvs[1] = .5;
  const indices: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) indices.push(0, i + 1, i + 2);
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2).setUsage(THREE.DynamicDrawUsage));
  const rimGeometry = new THREE.BufferGeometry();
  const rimPositions = new Float32Array((SEGMENTS + 1) * 6);
  const rimIndices: number[] = [];
  for (let i = 0; i < SEGMENTS; i++) {
    const a = i * 2;
    rimIndices.push(a, a + 1, a + 3, a, a + 3, a + 2);
  }
  rimGeometry.setIndex(rimIndices);
  rimGeometry.setAttribute('position', new THREE.BufferAttribute(rimPositions, 3).setUsage(THREE.DynamicDrawUsage));
  const oneWay = options.routeGate === true || portal.oneWay === true;
  const side = oneWay ? THREE.FrontSide : THREE.DoubleSide;
  // Quiet loading surface; the engine replaces it with the live destination material.
  const material = new THREE.MeshBasicMaterial({ color: '#101b2c', side });
  const aperture = new THREE.Mesh(geometry, material);
  aperture.name = 'Organic portal opening';
  aperture.position.y = CENTER_Y;
  aperture.scale.setScalar(ORGANIC_PORTAL_SCALE);
  aperture.userData.portalId = portal.id;
  aperture.userData.oneWay = oneWay;
  if (options.routeGate) aperture.userData.routeGate = true;
  const rimMaterial = new THREE.MeshBasicMaterial({ color: '#b5c8dc', transparent: true, opacity: .52, depthWrite: false, side });
  const rim = new THREE.Mesh(rimGeometry, rimMaterial);
  rim.name = 'Organic portal fine rim';
  rim.position.y = CENTER_Y;
  rim.scale.setScalar(ORGANIC_PORTAL_SCALE);
  // Not a selectable surface or a physical obstacle.
  rim.raycast = () => {};
  group.add(aperture, rim);
  let meshElapsed = 0;
  const reshape = () => {
    meshElapsed = elapsed;
    // Every variant retains the radial base. This inscribed disk is guaranteed
    // solid even when the surrounding noise has holes or detached pieces.
    aperture.userData.portalCoreRadius = RADIUS + .08 * (1 - Math.min(settings.portalWobble, 1)) - .22 * settings.portalWobble;
    rim.visible = settings.portalOutline;
    rimMaterial.color.set(settings.portalOutlineColor);
    rimMaterial.opacity = settings.portalOutlineOpacity;
    if (settings.portalVariation === 'galaxy-spiral') {
      layered ??= new LayeredSpiralPortal();
      layered.update(elapsed, phase, settings.portalWobble, settings,
        (angle, time, layerPhase) => organicPortalRadius(angle, time, layerPhase, settings.portalWobble));
      aperture.geometry = layered.geometry; rim.geometry = layered.rimGeometry;
      return;
    }
    if (settings.portalVariation !== 'plain') {
      merged ??= new PortalMetaballs();
      merged.update(elapsed, phase, settings.portalWobble, settings.portalVariation,
        angle => organicPortalRadius(angle, elapsed, phase, settings.portalWobble), settings);
      aperture.geometry = merged.geometry; rim.geometry = merged.rimGeometry;
      return;
    }
    aperture.geometry = geometry; rim.geometry = rimGeometry;
    for (let i = 0; i <= SEGMENTS; i++) {
      const angle = i / SEGMENTS * Math.PI * 2;
      const radius = organicPortalRadius(angle, elapsed, phase, settings.portalWobble);
      const x = Math.cos(angle), y = Math.sin(angle), j = (i + 1) * 3;
      positions[j] = x * radius; positions[j + 1] = y * radius;
      uvs[(i + 1) * 2] = .5 + x * radius / (BOUND * 2);
      uvs[(i + 1) * 2 + 1] = .5 + y * radius / (BOUND * 2);
      for (let edge = 0; edge < 2; edge++) {
        const k = i * 6 + edge * 3;
        rimPositions[k] = x * (radius + (edge ? .014 : -.008));
        rimPositions[k + 1] = y * (radius + (edge ? .014 : -.008));
        rimPositions[k + 2] = .002;
      }
    }
    geometry.attributes.position.needsUpdate = geometry.attributes.uv.needsUpdate = true;
    rimGeometry.attributes.position.needsUpdate = true;
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    rimGeometry.computeBoundingSphere();
  };
  const unsubscribe = observeOrganicPortalSettings(value => { settings = { ...value }; reshape(); });
  // Crossing uses the same angular boundary as the rendered fan, with a small inset.
  const containsOpeningPoint = (x: number, y: number, inset = .1) =>
    Math.hypot(x, y) < organicPortalRadius(Math.atan2(y, x), elapsed, phase, settings.portalWobble) * ORGANIC_PORTAL_SCALE * revealScale - inset;
  let disposed = false;
  const advanceClock = (seconds: number, shapeTime?: number) => {
    if (disposed || !Number.isFinite(seconds) || (previousElapsed !== undefined && seconds < previousElapsed)) return;
    const delta = previousElapsed === undefined ? Math.max(0, seconds) : seconds - previousElapsed;
    previousElapsed = seconds;
    elapsed = shapeTime === undefined ? elapsed + delta * settings.portalSpeed : shapeTime * settings.portalSpeed;
  };
  return {
    portal, group, aperture, passage: options.passage ?? true,
    triggerCenter,
    get triggerRadius() { return (portal.triggerRadius ?? PORTAL_RADIUS * ORGANIC_PORTAL_SCALE) * revealScale; },
    get openingRadius() { return PORTAL_RADIUS * ORGANIC_PORTAL_SCALE * revealScale; },
    portalCenterY: CENTER_Y,
    containsOpeningPoint,
    setRevealScale(value) {
      revealScale = Number.isFinite(value) ? THREE.MathUtils.clamp(value, .01, 1) : 1;
      aperture.scale.setScalar(ORGANIC_PORTAL_SCALE * revealScale);
      rim.scale.copy(aperture.scale);
      // Reveal about the existing center; only the radius changes.
    },
    advanceWhileHidden: advanceClock,
    update: (_dt, seconds, shapeTime) => {
      advanceClock(seconds, shapeTime);
      if (!disposed && meshElapsed !== elapsed) reshape();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      geometry.dispose(); material.dispose(); rimGeometry.dispose(); rimMaterial.dispose(); merged?.dispose(); layered?.dispose();
    },
  };
}
