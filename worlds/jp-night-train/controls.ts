/**
 * Live atmosphere & lighting controls for night-train (`jp-night-train`).
 *
 * All sliders drive uniforms directly (zero shader recompilation); `treeDensity` coalesces silhouette canvas
 * repaints on requestAnimationFrame so dragging stays smooth. Settings persist in localStorage and include
 * Reset + Copy JSON for locking in tuned presets.
 */
import { DEFAULT_MOON_ELEV_DEG } from './forest';
import { smoothNoise } from './motion';

export type TreeStyle = 'plane' | 'cross' | 'billboarded';
export type CameraViewMode = 'inside' | 'exterior' | 'ahead';

export const TREE_STYLE_OPTIONS: readonly { value: TreeStyle; label: string }[] = [
  { value: 'plane', label: 'Plane' },
  { value: 'cross', label: 'Cross +' },
  { value: 'billboarded', label: 'Billboard' },
] as const;

export const CAMERA_VIEW_OPTIONS: readonly { value: CameraViewMode; label: string }[] = [
  { value: 'inside', label: 'Inside' },
  { value: 'exterior', label: 'Exterior' },
  { value: 'ahead', label: 'Ahead' },
] as const;

export interface TrainControlsState {
  hamletEnabled: boolean;
  hamletSpacing: number;
  hamletRoofStyle: number;
  hamletWindowStyle: number;
  ridgeEnabled: boolean;
  ridgeSpacing: number;
  ridgeRoofStyle: number;
  hamletSizeMin: number;
  hamletSizeMax: number;
  hamletDistanceMin: number;
  hamletDistanceMax: number;
  hamletAngleMin: number;
  hamletAngleMax: number;
  hamletWindowsMin: number;
  hamletWindowsMax: number;
  hamletWindowBrightnessMin: number;
  hamletWindowBrightnessMax: number;
  hamletDepthMin: number;
  hamletDepthMax: number;
  hamletPaintMin: number;
  hamletPaintMax: number;
  hamletRoofMin: number;
  hamletRoofMax: number;
  ridgeSizeMin: number;
  ridgeSizeMax: number;
  ridgeSetbackMin: number;
  ridgeSetbackMax: number;
  ridgeScatterMin: number;
  ridgeScatterMax: number;
  ridgeAngleMin: number;
  ridgeAngleMax: number;
  ridgeWindowsMin: number;
  ridgeWindowsMax: number;
  ridgeWindowBrightnessMin: number;
  ridgeWindowBrightnessMax: number;
  ridgePaintMin: number;
  ridgePaintMax: number;
  ridgeRoofMin: number;
  ridgeRoofMax: number;
  /** Cabin lamp color temperature in Kelvin (1800 K candlelight amber -> 6500 K crisp daylight). */
  colorTempK: number;
  /** Cabin dimness in [0, 1] (0 = bright full lamps, 1 = lights out / pure moonlight). */
  dimness: number;
  /** Minimum lamp flicker multiplier in [0, 1]. */
  flickerMin: number;
  /** Maximum lamp flicker multiplier in [0, 1]. */
  flickerMax: number;
  /** Forest silhouette copse density in [0, 2] (0 = open meadow, 1 = default copses, 2 = dense woods). */
  treeDensity: number;
  /** Near silhouette forest distance from track centreline in metres (mid & far layers scale proportionally). */
  treeDistance: number;
  /** How far ahead & behind along the curved track trees spawn (80..320 m). */
  treeRange: number;
  /** Moon elevation angle above the horizon in degrees (6° low raking -> 60° steep). */
  moonHeightDeg: number;
  /** Moonlight surface & volumetric beam brightness multiplier in [0, 3]. */
  moonBeamBrightness: number;
  /** Valley terrain moonlight & ambient illumination multiplier in [0, 3]. */
  terrainLight: number;
  /** Unified atmospheric horizon mist amount in [0, 1] shared across terrain, trees, and ridge. */
  terrainMist: number;
  horizonBrightness: number;
  horizonHue: number;
  horizonSaturation: number;
  spineReliefMm: number;
  grainSize: number;
  /** Silhouette geometry mode for outside trees: flat plane, top-down `+` cross, or camera-facing billboard. */
  treeStyle: TreeStyle;
  /** Active camera vantage: normal player inside train, exterior orbit chase, or low trackside ahead. */
  cameraView: CameraViewMode;
}

export const DEFAULT_TRAIN_CONTROLS: Readonly<TrainControlsState> = {
  hamletEnabled: false, hamletSpacing: 100, hamletWindowStyle: 0, hamletRoofStyle: 0,
  ridgeEnabled: true, ridgeSpacing: 55, ridgeRoofStyle: 0,
  hamletSizeMin: 2, hamletSizeMax: 9,
  hamletDistanceMin: 22, hamletDistanceMax: 250,
  hamletAngleMin: -85, hamletAngleMax: 85,
  hamletWindowsMin: 1, hamletWindowsMax: 3,
  hamletWindowBrightnessMin: 55, hamletWindowBrightnessMax: 100,
  hamletDepthMin: 1, hamletDepthMax: 1,
  hamletPaintMin: 9, hamletPaintMax: 49,
  hamletRoofMin: 20, hamletRoofMax: 55,
  ridgeSizeMin: 1, ridgeSizeMax: 9,
  ridgeSetbackMin: 1, ridgeSetbackMax: 52,
  ridgeScatterMin: 0, ridgeScatterMax: 55,
  ridgeAngleMin: -85, ridgeAngleMax: 85,
  ridgeWindowsMin: 1, ridgeWindowsMax: 3,
  ridgeWindowBrightnessMin: 0, ridgeWindowBrightnessMax: 90,
  ridgePaintMin: 9, ridgePaintMax: 25,
  ridgeRoofMin: 20, ridgeRoofMax: 55,
  colorTempK: 3500,
  dimness: 0.5,
  flickerMin: 0.5,
  flickerMax: 1.0,
  treeDensity: 0.55,
  treeDistance: 24,
  treeRange: 320,
  moonHeightDeg: DEFAULT_MOON_ELEV_DEG,
  moonBeamBrightness: 0.4,
  terrainLight: 0.25,
  terrainMist: 0.36,
  horizonBrightness: 1.18,
  horizonHue: 217,
  horizonSaturation: 0.12,
  spineReliefMm: 2,
  grainSize: 0.48,
  treeStyle: 'billboarded',
  cameraView: 'inside',
};

/** Enable the authoring panel and its saved camera and lighting settings. */
export const TRAIN_TUNING_ENABLED = false;
const STORAGE_KEY = 'jp-night-train.controls.v2';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

type NumericControlKey = Exclude<keyof TrainControlsState, 'treeStyle' | 'cameraView' | 'hamletEnabled' | 'ridgeEnabled'>;

interface SliderSpec {
  key: NumericControlKey;
  label: string;
  ariaLabel: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
  fullWidth?: boolean;
}

const roofName = (value: number) => ['Mixed', 'Gable', 'Hip', 'Saltbox'][value];
const roofShape = { label: 'Roof shape', min: 0, max: 3, step: 1, format: roofName };

const HAMLET_SLIDERS = [
  { key: 'hamletSpacing', label: 'Avg. spacing', ariaLabel: 'Average cluster spacing', min: 100, max: 600, step: 5, format: (v: number) => v + ' m' },
  { key: 'hamletWindowStyle', label: 'Window style', min: 0, max: 3, step: 1, format: (v: number) => ['Mixed', 'Plain', 'Sash', 'Four-pane'][v] },
  { ...roofShape, key: 'hamletRoofStyle' },
] as const;

const RIDGE_SLIDERS = [
  { key: 'ridgeSpacing', label: 'Avg. spacing', ariaLabel: 'Average cluster spacing', min: 10, max: 72, step: 1, format: (v: number) => v + '°' },
  { ...roofShape, key: 'ridgeRoofStyle' },
] as const;

const HAMLET_RANGES = [
  { group: 'hamlets', label: 'Houses per cluster', low: 'hamletSizeMin', high: 'hamletSizeMax', min: 0, max: 9, step: 1, unit: '' },
  { group: 'hamlets', label: 'Track setback', low: 'hamletDistanceMin', high: 'hamletDistanceMax', min: 22, max: 250, step: 1, unit: ' m' },
  { group: 'hamlets', label: 'House angle', low: 'hamletAngleMin', high: 'hamletAngleMax', min: -85, max: 85, step: 1, unit: '°' },
  { group: 'hamlets', label: 'Window count per floor', low: 'hamletWindowsMin', high: 'hamletWindowsMax', min: 0, max: 5, step: 1, unit: '' },
  { group: 'hamlets', label: 'Window brightness', low: 'hamletWindowBrightnessMin', high: 'hamletWindowBrightnessMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'hamlets', label: 'Interior depth', low: 'hamletDepthMin', high: 'hamletDepthMax', min: 0.15, max: 2.5, step: .05, unit: '×' },
  { group: 'hamlets', label: 'Paint lightness', low: 'hamletPaintMin', high: 'hamletPaintMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'hamlets', label: 'Roof lightness', low: 'hamletRoofMin', high: 'hamletRoofMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'ridge', label: 'Houses per cluster', low: 'ridgeSizeMin', high: 'ridgeSizeMax', min: 0, max: 9, step: 1, unit: '' },
  { group: 'ridge', label: 'Below crest', low: 'ridgeSetbackMin', high: 'ridgeSetbackMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'ridge', label: 'Hillside scatter', low: 'ridgeScatterMin', high: 'ridgeScatterMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'ridge', label: 'House angle', low: 'ridgeAngleMin', high: 'ridgeAngleMax', min: -85, max: 85, step: 1, unit: '°' },
  { group: 'ridge', label: 'Window count per floor', low: 'ridgeWindowsMin', high: 'ridgeWindowsMax', min: 0, max: 5, step: 1, unit: '' },
  { group: 'ridge', label: 'Window brightness', low: 'ridgeWindowBrightnessMin', high: 'ridgeWindowBrightnessMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'ridge', label: 'Paint lightness', low: 'ridgePaintMin', high: 'ridgePaintMax', min: 0, max: 100, step: 1, unit: '%' },
  { group: 'ridge', label: 'Roof lightness', low: 'ridgeRoofMin', high: 'ridgeRoofMax', min: 0, max: 100, step: 1, unit: '%' },
] as const;

type HamletRange = typeof HAMLET_RANGES[number];
type HamletKey = (typeof HAMLET_SLIDERS | typeof RIDGE_SLIDERS)[number]['key'] | HamletRange['low' | 'high'];

function snap(value: number, min: number, max: number, step: number) {
  return Number(clamp(min + Math.round((value - min) / step) * step, min, max).toFixed(2));
}

function hamletSettings(partial: Partial<TrainControlsState>) {
  const result = {} as Record<HamletKey, number>;
  const value = (key: HamletKey) => Number.isFinite(partial[key]) ? partial[key]! : DEFAULT_TRAIN_CONTROLS[key];
  for (const { key, min, max, step } of [...HAMLET_SLIDERS, ...RIDGE_SLIDERS]) {
    result[key] = snap(value(key), min, max, step);
  }
  for (const { low, high, min, max, step } of HAMLET_RANGES) {
    result[low] = snap(value(low), min, max, step);
    result[high] = Math.max(result[low], snap(value(high), min, max, step));
  }
  return {
    ...result,
    hamletEnabled: partial.hamletEnabled ?? DEFAULT_TRAIN_CONTROLS.hamletEnabled,
    ridgeEnabled: partial.ridgeEnabled ?? DEFAULT_TRAIN_CONTROLS.ridgeEnabled,
  };
}

type OldKnob = 'hamletSize' | 'ridgeSize' | 'hamletDistance' | 'hamletAngle' | 'ridgeAngle'
  | 'hamletWindows' | 'ridgeWindows' | 'hamletDepth' | 'ridgeSetback' | 'ridgeScatter' | 'hamletPaintLightness';
type SavedControls = Partial<TrainControlsState> & Partial<Record<OldKnob, number>>;

export function restoreHamletSettings(saved: SavedControls) {
  const restored = { ...saved };
  function migrate(key: OldKnob, low: HamletRange['low'], high: HamletRange['high'], bounds: (v: number) => [number, number]) {
    const v = restored[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) return;
    const [lo, hi] = bounds(v);
    restored[low] ??= lo;
    restored[high] ??= hi;
  }
  // The first version shared the trackside knobs with the hillside.
  restored.ridgeSize ??= saved.hamletSize;
  restored.ridgeWindows ??= saved.hamletWindows;
  if (saved.ridgeSpacing === undefined && saved.hamletSpacing) restored.ridgeSpacing = 360 / Math.round(3200 / saved.hamletSpacing);
  const count = (v: number): [number, number] => [Math.round(v * .55), v];
  const angle = (v: number): [number, number] => [-v, v];
  const fixed = (v: number): [number, number] => [v, v];
  migrate('hamletSize', 'hamletSizeMin', 'hamletSizeMax', count);
  migrate('ridgeSize', 'ridgeSizeMin', 'ridgeSizeMax', count);
  migrate('hamletDistance', 'hamletDistanceMin', 'hamletDistanceMax', v => [v * .86, v * 2.7]);
  migrate('hamletAngle', 'hamletAngleMin', 'hamletAngleMax', angle);
  migrate('ridgeAngle', 'ridgeAngleMin', 'ridgeAngleMax', angle);
  migrate('hamletWindows', 'hamletWindowsMin', 'hamletWindowsMax', fixed);
  migrate('ridgeWindows', 'ridgeWindowsMin', 'ridgeWindowsMax', fixed);
  migrate('hamletDepth', 'hamletDepthMin', 'hamletDepthMax', fixed);
  migrate('ridgeSetback', 'ridgeSetbackMin', 'ridgeSetbackMax', v => [0, v]);
  migrate('ridgeScatter', 'ridgeScatterMin', 'ridgeScatterMax', v => [0, v]);
  migrate('hamletPaintLightness', 'hamletPaintMin', 'hamletPaintMax', v => [v - 20, v + 20]);
  migrate('hamletPaintLightness', 'ridgePaintMin', 'ridgePaintMax', v => [v - 20, v + 20]);
  if (saved.hamletEnabled === undefined && saved.hamletSize !== undefined) restored.hamletEnabled = true;
  return hamletSettings(restored);
}

function sanitizeTreeStyle(v: unknown): TreeStyle {
  return v === 'plane' || v === 'cross' || v === 'billboarded' ? v : DEFAULT_TRAIN_CONTROLS.treeStyle;
}

function sanitizeCameraView(v: unknown): CameraViewMode {
  return v === 'inside' || v === 'exterior' || v === 'ahead' ? v : DEFAULT_TRAIN_CONTROLS.cameraView;
}

function sanitize(partial: Partial<TrainControlsState>): TrainControlsState {
  const fMin = clamp(Number.isFinite(partial.flickerMin) ? partial.flickerMin! : DEFAULT_TRAIN_CONTROLS.flickerMin, 0, 1);
  const fMax = clamp(Number.isFinite(partial.flickerMax) ? partial.flickerMax! : DEFAULT_TRAIN_CONTROLS.flickerMax, fMin, 1);
  return {
    ...hamletSettings(partial),
    colorTempK: clamp(Number.isFinite(partial.colorTempK) ? partial.colorTempK! : DEFAULT_TRAIN_CONTROLS.colorTempK, 1800, 6500),
    dimness: clamp(Number.isFinite(partial.dimness) ? partial.dimness! : DEFAULT_TRAIN_CONTROLS.dimness, 0, 1),
    flickerMin: fMin,
    flickerMax: fMax,
    treeDensity: clamp(Number.isFinite(partial.treeDensity) ? partial.treeDensity! : DEFAULT_TRAIN_CONTROLS.treeDensity, 0, 2),
    treeDistance: clamp(Number.isFinite(partial.treeDistance) ? partial.treeDistance! : DEFAULT_TRAIN_CONTROLS.treeDistance, 3.5, 24.0),
    treeRange: clamp(Number.isFinite(partial.treeRange) ? partial.treeRange! : DEFAULT_TRAIN_CONTROLS.treeRange, 80, 320),
    moonHeightDeg: clamp(Number.isFinite(partial.moonHeightDeg) ? partial.moonHeightDeg! : DEFAULT_TRAIN_CONTROLS.moonHeightDeg, 6, 60),
    moonBeamBrightness: clamp(
      Number.isFinite(partial.moonBeamBrightness) ? partial.moonBeamBrightness! : DEFAULT_TRAIN_CONTROLS.moonBeamBrightness,
      0,
      3,
    ),
    terrainLight: clamp(Number.isFinite(partial.terrainLight) ? partial.terrainLight! : DEFAULT_TRAIN_CONTROLS.terrainLight, 0, 3),
    terrainMist: clamp(Number.isFinite(partial.terrainMist) ? partial.terrainMist! : DEFAULT_TRAIN_CONTROLS.terrainMist, 0, 1),
    horizonBrightness: clamp(Number.isFinite(partial.horizonBrightness) ? partial.horizonBrightness! : DEFAULT_TRAIN_CONTROLS.horizonBrightness, 0, 2),
    horizonHue: clamp(Number.isFinite(partial.horizonHue) ? partial.horizonHue! : DEFAULT_TRAIN_CONTROLS.horizonHue, 0, 360),
    horizonSaturation: clamp(Number.isFinite(partial.horizonSaturation) ? partial.horizonSaturation! : DEFAULT_TRAIN_CONTROLS.horizonSaturation, 0, 1),
    spineReliefMm: clamp(Number.isFinite(partial.spineReliefMm) ? partial.spineReliefMm! : DEFAULT_TRAIN_CONTROLS.spineReliefMm, 0, 6),
    grainSize: clamp(Number.isFinite(partial.grainSize) ? partial.grainSize! : DEFAULT_TRAIN_CONTROLS.grainSize, 0.25, 1.5),
    treeStyle: sanitizeTreeStyle(partial.treeStyle),
    cameraView: sanitizeCameraView(partial.cameraView),
  };
}

let state: TrainControlsState = { ...DEFAULT_TRAIN_CONTROLS };
if (TRAIN_TUNING_ENABLED && typeof localStorage !== 'undefined') {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as SavedControls;
      const hamlets = restoreHamletSettings(saved);
      state = sanitize({ ...saved, ...hamlets });
    }
  } catch { /* Storage is optional. */ }
}

const listeners = new Set<(next: Readonly<TrainControlsState>) => void>();

export function getTrainControls(): Readonly<TrainControlsState> {
  return state;
}

export function setTrainControls(patch: Partial<TrainControlsState>): void {
  const merged: TrainControlsState = { ...state, ...patch };
  // Keep flickerMin <= flickerMax smoothly when dragging either endpoint
  if (patch.flickerMin !== undefined && patch.flickerMax === undefined && merged.flickerMin > merged.flickerMax) {
    merged.flickerMax = merged.flickerMin;
  } else if (patch.flickerMax !== undefined && patch.flickerMin === undefined && merged.flickerMax < merged.flickerMin) {
    merged.flickerMin = merged.flickerMax;
  }
  state = sanitize(merged);
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* Optional. */ }
  for (const fn of listeners) fn(state);
}

export function subscribeTrainControls(fn: (next: Readonly<TrainControlsState>) => void): () => void {
  listeners.add(fn);
  fn(state);
  return () => { listeners.delete(fn); };
}

/**
 * Convert Kelvin color temperature (1800..5500 K) to a max-normalized linear RGB tint calibrated so
 * 2700 K matches the room's original gas-mantle warm tint (1.0, 0.70, 0.42).
 */
export function kelvinToLinearRgb(kelvin: number): [number, number, number] {
  const k = clamp(kelvin, 1500, 9000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (k <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(k) - 161.1195681661;
    b = k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(k - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(k - 60, -0.0755148492);
    b = 255;
  }
  // Convert sRGB channel estimates toward warm linear ratios & normalize peak to 1.0
  const sr = clamp(r / 255, 0, 1);
  const sg = clamp(g / 255, 0, 1);
  const sb = clamp(b / 255, 0, 1);
  const lr = Math.pow(sr, 1.45);
  const lg = Math.pow(sg, 1.45);
  const lb = Math.pow(sb, 1.45);
  const peak = Math.max(lr, lg, lb, 1e-4);
  return [lr / peak, lg / peak, lb / peak];
}

/**
 * Organic dynamo/gas-mantle lamp flicker in [flickerMin, flickerMax], uniquely seeded per fixture and subtly
 * jolted by rail-joint bumps.
 */
export function evaluateLampFlicker(
  elapsed: number,
  minVal: number,
  maxVal: number,
  railBump = 0,
  seed = 0,
): number {
  if (maxVal - minVal <= 1e-4) return maxVal;
  const s = seed * 37.17;
  const rate = 0.8 + ((Math.sin(seed * 12.9898) * 43758.5453) % 1 + 1) % 1 * 0.44;
  const slow = 0.5 + 0.5 * smoothNoise(elapsed * (2.3 * rate), 41.2 + s);
  const med = 0.5 + 0.5 * smoothNoise(elapsed * (9.2 * rate), 19.7 + s * 1.37);
  const fast = 0.5 + 0.5 * smoothNoise(elapsed * (24.0 * rate), 73.1 + s * 2.13);
  const dip = Math.pow(0.5 + 0.5 * smoothNoise(elapsed * (4.8 * rate), 108.4 + s * 0.79), 4);
  const jolt = Math.min(0.45, Math.abs(railBump) * 0.35);
  const wave = clamp(0.45 * slow + 0.28 * med + 0.15 * fast + 0.12 * (1 - dip) - jolt, 0, 1);
  return minVal + (maxVal - minVal) * wave;
}

const HAMLET_GROUPS = [
  { id: 'hamlets', title: 'Trackside houses', sliders: HAMLET_SLIDERS.map(s => ({ ...s, ariaLabel: 'Trackside ' + ('ariaLabel' in s ? s.ariaLabel : s.label) })) },
  { id: 'ridge', title: 'Far hillside houses', sliders: RIDGE_SLIDERS.map(s => ({ ...s, ariaLabel: 'Far ' + ('ariaLabel' in s ? s.ariaLabel : s.label) })) },
];
const GROUPS: readonly { id: string; title: string; sliders: readonly SliderSpec[] }[] = [
  ...HAMLET_GROUPS,
  {
    id: 'cabin',
    title: 'Cabin Lights',
    sliders: [
      { key: 'colorTempK', label: 'Temp', ariaLabel: 'Color temp', min: 1800, max: 6500, step: 50, format: v => `${Math.round(v)}K` },
      { key: 'dimness', label: 'Dimness', ariaLabel: 'Dimness', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'flickerMin', label: 'Flk min', ariaLabel: 'Flicker min', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'flickerMax', label: 'Flk max', ariaLabel: 'Flicker max', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
    ],
  },
  {
    id: 'forest',
    title: 'Forest Silhouettes',
    sliders: [
      { key: 'treeDensity', label: 'Density', ariaLabel: 'Tree density', min: 0, max: 2, step: 0.05, format: v => `${Math.round(v * 100)}%` },
      { key: 'treeDistance', label: 'Distance', ariaLabel: 'Tree distance', min: 3.5, max: 24.0, step: 0.1, format: v => `${v.toFixed(1)}m` },
      { key: 'treeRange', label: 'Spawn range', ariaLabel: 'Tree range', min: 80, max: 320, step: 10, format: v => `${Math.round(v)} m`, fullWidth: true },
    ],
  },
  {
    id: 'moon',
    title: 'Moon & Terrain',
    sliders: [
      { key: 'moonHeightDeg', label: 'Moon elev', ariaLabel: 'Moon height', min: 6, max: 60, step: 0.5, format: v => `${v.toFixed(1)}°` },
      { key: 'moonBeamBrightness', label: 'Beams', ariaLabel: 'Beam brightness', min: 0, max: 3, step: 0.05, format: v => `${Math.round(v * 100)}%` },
      { key: 'terrainLight', label: 'Terrain', ariaLabel: 'Terrain light', min: 0, max: 3, step: 0.05, format: v => `${Math.round(v * 100)}%` },
      { key: 'terrainMist', label: 'Mist', ariaLabel: 'Horizon mist', min: 0, max: 1, step: 0.02, format: v => `${Math.round(v * 100)}%` },
    ],
  },
  {
    id: 'horizon',
    title: 'Horizon glow',
    sliders: [
      { key: 'horizonBrightness', label: 'Brightness', ariaLabel: 'Horizon brightness', min: 0, max: 2, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'horizonSaturation', label: 'Saturation', ariaLabel: 'Horizon saturation', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'horizonHue', label: 'Hue', ariaLabel: 'Horizon hue', min: 0, max: 360, step: 1, format: v => `${v}°`, fullWidth: true },
    ],
  },
  {
    id: 'book',
    title: 'Book binding',
    sliders: [
      { key: 'spineReliefMm', label: 'Spine relief', ariaLabel: 'Spine relief', min: 0, max: 6, step: 0.25, format: v => `${v} mm` },
      { key: 'grainSize', label: 'Grain size', ariaLabel: 'Leather grain size', min: 0.25, max: 1.5, step: 0.01, format: v => `${Math.round(v * 100)}%` },
    ],
  },
];

function makeRadioRow<T extends string>(
  name: string,
  ariaLabel: string,
  options: readonly { value: T; label: string }[],
  onSelect: (val: T) => void,
): { el: HTMLDivElement; radios: Map<T, { input: HTMLInputElement; pill: HTMLLabelElement }> } {
  const row = document.createElement('div');
  row.setAttribute('role', 'radiogroup');
  row.setAttribute('aria-label', ariaLabel);
  row.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:2px;';
  const radios = new Map<T, { input: HTMLInputElement; pill: HTMLLabelElement }>();
  for (const opt of options) {
    const pill = document.createElement('label');
    pill.style.cssText = [
      'display:flex;align-items:center;justify-content:center;gap:3px;padding:3px 4px;',
      'border:1px solid rgba(220,180,104,0.28);border-radius:6px;cursor:pointer;',
      'font-size:10.5px;line-height:1.15;transition:background 120ms,border-color 120ms,color 120ms;',
    ].join('');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = name;
    radio.value = opt.value;
    radio.style.cssText = 'margin:0;width:11px;height:11px;accent-color:#d9ad5b;cursor:pointer;';
    radio.addEventListener('change', () => {
      if (radio.checked) onSelect(opt.value);
    });
    const span = document.createElement('span');
    span.textContent = opt.label;
    pill.append(radio, span);
    row.append(pill);
    radios.set(opt.value, { input: radio, pill });
  }
  return { el: row, radios };
}

function syncRadioMap<T extends string>(
  radios: Map<T, { input: HTMLInputElement; pill: HTMLLabelElement }>,
  current: T,
): void {
  for (const [val, { input, pill }] of radios) {
    const active = current === val;
    input.checked = active;
    pill.style.background = active ? 'rgba(220,180,104,0.24)' : 'rgba(255,255,255,0.03)';
    pill.style.borderColor = active ? 'rgba(241,212,138,0.72)' : 'rgba(220,180,104,0.22)';
    pill.style.color = active ? '#fff2d2' : '#c8bba4';
  }
}

function rangeControl(spec: HamletRange, groupTitle: string) {
  const row = document.createElement('div');
  row.className = 'nt-finish';
  const heading = document.createElement('div');
  heading.className = 'nt-finish-heading';
  const out = document.createElement('output');
  heading.append(spec.label, out);
  if (spec.low === 'ridgeSetbackMin') row.title = '0% is the crest. Higher values place houses farther down the hill.';
  if (spec.low === 'ridgeScatterMin') row.title = 'Each house draws its own amount of sideways scatter.';
  const rail = document.createElement('div');
  rail.className = 'nt-range';
  row.append(heading, rail);

  const setEndpoint = (key: typeof spec.low | typeof spec.high, value: number) => {
    const current = getTrainControls();
    const bounded = key === spec.low ? Math.min(value, current[spec.high]) : Math.max(value, current[spec.low]);
    setTrainControls({ [key]: bounded });
  };
  function thumb(key: typeof spec.low | typeof spec.high, label: string) {
    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.setAttribute('aria-label', groupTitle + ' ' + spec.label + ' ' + label);
    input.addEventListener('input', () => setEndpoint(key, Number(input.value)));
    rail.append(input);
    return input;
  }
  const low = thumb(spec.low, 'minimum'), high = thumb(spec.high, 'maximum');
  const pointerValue = (e: PointerEvent) => {
    const rect = rail.getBoundingClientRect();
    const fraction = (e.clientX - rect.left) / rect.width;
    return snap(spec.min + fraction * (spec.max - spec.min), spec.min, spec.max, spec.step);
  };
  let active = low;
  let coincident = false;
  rail.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    const v = pointerValue(e), lo = Number(low.value), hi = Number(high.value);
    coincident = lo === hi && Math.abs(v - lo) <= (spec.max - spec.min) * .02;
    active = (lo === hi ? v < lo : v - lo < hi - v) ? low : high;
    rail.setPointerCapture(e.pointerId);
    if (!coincident) setEndpoint(active === low ? spec.low : spec.high, v);
  });
  rail.addEventListener('pointermove', e => {
    if (!rail.hasPointerCapture(e.pointerId)) return;
    const v = pointerValue(e);
    if (coincident) {
      if (v === Number(low.value)) return;
      active = v < Number(low.value) ? low : high;
      coincident = false;
    }
    setEndpoint(active === low ? spec.low : spec.high, v);
  });
  return { row, sync(next: Readonly<TrainControlsState>) {
    const lo = next[spec.low], hi = next[spec.high];
    low.value = String(lo);
    high.value = String(hi);
    low.setAttribute('aria-valuemax', String(hi));
    high.setAttribute('aria-valuemin', String(lo));
    const percent = (v: number) => (v - spec.min) / (spec.max - spec.min) * 100 + '%';
    rail.style.setProperty('--low', percent(lo));
    rail.style.setProperty('--high', percent(hi));
    out.value = lo === hi ? lo + spec.unit : lo + '–' + hi + spec.unit;
  } };
}

/** Mount the floating collapsible tuning panel (active room only). Returns a cleanup callback. */
export function mountTrainControls(): () => void {
  if (typeof document === 'undefined') return () => {};

  void import('./hamletControls.css');
  const panel = document.createElement('aside');
  panel.className = 'nt-controls-panel';
  const titleText = 'night-train controls';
  panel.setAttribute('aria-label', titleText);
  panel.style.cssText = [
    'position:fixed;top:112px;left:16px;z-index:25;width:274px;',
    'max-height:calc(100vh - 295px);overflow-y:auto;color-scheme:dark;scrollbar-width:thin;',
    'padding:8px 11px 9px;border:1px solid rgba(220,180,104,0.34);border-radius:12px;',
    'background:rgba(16,11,9,0.84);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);',
    'color:#f4e8d2;font:11px/1.22 system-ui,-apple-system,sans-serif;',
    'box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;',
  ].join('');

  // Header with collapse toggle
  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;';
  const title = document.createElement('span');
  title.textContent = titleText;
  title.style.cssText = 'font-weight:600;letter-spacing:0.03em;color:#f1d48a;font-size:12px;';
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.textContent = '–';
  toggleBtn.title = 'Train settings';
  toggleBtn.setAttribute('aria-label', toggleBtn.title);
  toggleBtn.style.cssText = [
    'width:20px;height:20px;padding:0;border:1px solid rgba(220,180,104,0.35);border-radius:6px;',
    'background:rgba(255,255,255,0.06);color:#f1d48a;font:600 13px/1 system-ui;cursor:pointer;',
  ].join('');
  header.append(title, toggleBtn);
  panel.append(header);

  const body = document.createElement('div');
  body.style.cssText = 'margin-top:5px;display:flex;flex-direction:column;gap:5px;';
  panel.append(body);

  let collapsed = true;
  const setCollapsed = (next: boolean) => {
    collapsed = next;
    body.style.display = collapsed ? 'none' : 'flex';
    toggleBtn.textContent = collapsed ? '+' : '–';
    panel.style.width = collapsed ? 'fit-content' : '274px';
    toggleBtn.setAttribute('aria-expanded', String(!collapsed));
  };
  setCollapsed(false);
  header.addEventListener('click', () => setCollapsed(!collapsed));

  // Camera view section right at top
  const camSection = document.createElement('div');
  camSection.style.cssText = 'padding-top:4px;border-top:1px solid rgba(220,180,104,0.16);display:flex;flex-direction:column;gap:3px;';
  const camHeader = document.createElement('div');
  camHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;';
  const camTitle = document.createElement('span');
  camTitle.textContent = 'Camera';
  camTitle.style.cssText = 'font-size:9.5px;text-transform:uppercase;letter-spacing:0.08em;color:rgba(241,212,138,0.68);';
  const camHint = document.createElement('span');
  camHint.textContent = 'Drag to orbit · Scroll zoom';
  camHint.style.cssText = 'font-size:9.5px;color:rgba(233,220,197,0.62);display:none;';
  camHeader.append(camTitle, camHint);
  const { el: camRadioEl, radios: camRadios } = makeRadioRow(
    'nt-camera-view',
    'Camera view',
    CAMERA_VIEW_OPTIONS,
    cameraView => setTrainControls({ cameraView }),
  );
  camSection.append(camHeader, camRadioEl);
  body.append(camSection);

  const controls = new Map<NumericControlKey, { input: HTMLInputElement; out: HTMLOutputElement; spec: SliderSpec }>();
  let styleRadios = new Map<TreeStyle, { input: HTMLInputElement; pill: HTMLLabelElement }>();

  const groupUpdates: Array<(state: Readonly<TrainControlsState>) => void> = [];
  for (const group of GROUPS) {
    const section = document.createElement('div');
    section.style.cssText = 'padding-top:4px;border-top:1px solid rgba(220,180,104,0.16);display:flex;flex-direction:column;gap:4px;';
    const heading = document.createElement('div');
    heading.textContent = group.title;
    heading.style.cssText = 'font-size:9.5px;text-transform:uppercase;letter-spacing:0.08em;color:rgba(241,212,138,0.68);';
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px;';
    const isHamletGroup = group.id === 'hamlets' || group.id === 'ridge';
    section.append(heading);
    if (isHamletGroup) {
      const key = group.id === 'hamlets' ? 'hamletEnabled' : 'ridgeEnabled';
      const label = document.createElement('label');
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';
      toggle.style.cssText = 'margin:0 5px 0 0;accent-color:#d9ad5b;vertical-align:middle;';
      toggle.addEventListener('change', () => setTrainControls({ [key]: toggle.checked }));
      label.append(toggle, group.title);
      heading.replaceChildren(label);
      groupUpdates.push(next => {
        toggle.checked = next[key];
        grid.style.display = toggle.checked ? 'grid' : 'none';
      });
    }

    for (const spec of group.sliders) {
      const row = document.createElement('label');
      row.style.cssText = spec.fullWidth ? 'display:block;cursor:pointer;grid-column:1 / -1;' : 'display:block;cursor:pointer;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;gap:4px;margin-bottom:1px;';
      const name = document.createElement('span');
      name.textContent = spec.label;
      name.style.cssText = 'color:#e9dcc5;white-space:nowrap;';
      const out = document.createElement('output');
      out.style.cssText = 'font-variant-numeric:tabular-nums;color:#f1d48a;font-size:10.5px;white-space:nowrap;';
      top.append(name, out);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.setAttribute('aria-label', spec.ariaLabel);
      input.style.cssText = 'display:block;width:100%;margin:0;height:12px;accent-color:#d9ad5b;cursor:pointer;';
      input.addEventListener('input', () => {
        setTrainControls({ [spec.key]: Number(input.value) } as Partial<TrainControlsState>);
      });

      row.append(top, input);
      grid.append(row);
      controls.set(spec.key, { input, out, spec });
    }
    for (const spec of HAMLET_RANGES.filter(range => range.group === group.id)) {
      const range = rangeControl(spec, group.title);
      grid.append(range.row);
      groupUpdates.push(range.sync);
    }
    section.append(grid);

    if (group.id === 'forest') {
      const built = makeRadioRow('nt-tree-style', 'Tree shape', TREE_STYLE_OPTIONS, treeStyle =>
        setTrainControls({ treeStyle }),
      );
      styleRadios = built.radios;
      section.append(built.el);
    }

    body.append(section);
  }

  // Footer actions: Reset + Copy JSON
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;padding-top:5px;border-top:1px solid rgba(220,180,104,0.16);';
  const btnStyle = [
    'flex:1;padding:4px 8px;border:1px solid rgba(220,180,104,0.34);border-radius:7px;',
    'background:rgba(255,255,255,0.06);color:#f1d48a;font:500 11px/1.2 system-ui;cursor:pointer;',
  ].join('');
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.textContent = 'Reset';
  resetBtn.style.cssText = btnStyle;
  resetBtn.addEventListener('click', () => setTrainControls(DEFAULT_TRAIN_CONTROLS));

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy JSON';
  copyBtn.style.cssText = btnStyle;
  let copyTimer: number | null = null;
  copyBtn.addEventListener('click', async () => {
    const values = getTrainControls();
    const changed = Object.entries(values).filter(([key, value]) => value !== DEFAULT_TRAIN_CONTROLS[key as keyof TrainControlsState]);
    const json = JSON.stringify(Object.fromEntries(changed), null, 2);
    let feedback = 'Copied!';
    try {
      await navigator.clipboard.writeText(json);
    } catch {
      feedback = 'Copy failed';
    }
    if (!copyBtn.isConnected) return;
    copyBtn.textContent = feedback;
    if (copyTimer !== null) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => { copyBtn.textContent = 'Copy JSON'; copyTimer = null; }, 1200);
  });
  actions.append(resetBtn, copyBtn);
  body.append(actions);

  const syncUi = (next: Readonly<TrainControlsState>) => {
    for (const update of groupUpdates) update(next);
    for (const [key, { input, out, spec }] of controls) {
      const val = next[key];
      input.value = String(val);
      out.value = spec.format(val);
      if (key === 'horizonHue') input.style.accentColor = `hsl(${val} ${next.horizonSaturation * 100}% 65%)`;
    }
    syncRadioMap(styleRadios, next.treeStyle);
    syncRadioMap(camRadios, next.cameraView);
    camHint.style.display = next.cameraView === 'inside' ? 'none' : 'inline';
  };
  const unsub = subscribeTrainControls(syncUi);

  // Prevent canvas pointer-lock or keyboard movement while interacting with controls,
  // and release focus after pointer interactions so WASD/Space keep working without
  // kicking keyboard Tab/Arrow users off a focused slider or button.
  let lastInputWasPointer = false;
  const blurIfPointer = () => {
    if (!lastInputWasPointer) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && panel.contains(focused)) focused.blur();
  };
  panel.addEventListener('pointerdown', () => { lastInputWasPointer = true; }, true);
  panel.addEventListener('keydown', () => { lastInputWasPointer = false; }, true);
  for (const ev of ['pointerup', 'pointercancel', 'change', 'click'] as const) {
    panel.addEventListener(ev, () => queueMicrotask(blurIfPointer));
  }
  for (const ev of ['pointerdown', 'mousedown', 'click', 'wheel', 'keydown', 'keyup'] as const) {
    panel.addEventListener(ev, event => event.stopPropagation());
  }

  document.body.append(panel);
  return () => {
    unsub();
    if (copyTimer !== null) window.clearTimeout(copyTimer);
    panel.remove();
  };
}
