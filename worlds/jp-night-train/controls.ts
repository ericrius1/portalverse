/**
 * Live atmosphere & lighting controls for The Lamplight Limited (`jp-night-train`).
 *
 * All sliders drive uniforms directly (zero shader recompilation); `treeDensity` coalesces silhouette canvas
 * repaints on requestAnimationFrame so dragging stays smooth. Settings persist in localStorage and include
 * Reset + Copy JSON for locking in tuned presets.
 */
import { DEFAULT_MOON_ELEV_DEG } from './forest';
import { smoothNoise } from './motion';

export type TreeStyle = 'plane' | 'cross' | 'billboarded';

export const TREE_STYLE_OPTIONS: readonly { value: TreeStyle; label: string }[] = [
  { value: 'plane', label: 'Plane' },
  { value: 'cross', label: 'Cross +' },
  { value: 'billboarded', label: 'Billboard' },
] as const;

export interface TrainControlsState {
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
  /** Moon elevation angle above the horizon in degrees (6° low raking -> 60° steep). */
  moonHeightDeg: number;
  /** Moonlight surface & volumetric beam brightness multiplier in [0, 3]. */
  moonBeamBrightness: number;
  /** Silhouette geometry mode for outside trees: flat plane, top-down `+` cross, or camera-facing billboard. */
  treeStyle: TreeStyle;
}

export const DEFAULT_TRAIN_CONTROLS: Readonly<TrainControlsState> = {
  colorTempK: 2700,
  dimness: 0.84,
  flickerMin: 0.95,
  flickerMax: 1.0,
  treeDensity: 1.0,
  treeDistance: 17.9,
  moonHeightDeg: DEFAULT_MOON_ELEV_DEG,
  moonBeamBrightness: 0.5,
  treeStyle: 'cross',
};

const STORAGE_KEY = 'jp-night-train.controls.v2';

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function sanitizeTreeStyle(v: unknown): TreeStyle {
  return v === 'plane' || v === 'cross' || v === 'billboarded' ? v : DEFAULT_TRAIN_CONTROLS.treeStyle;
}

function sanitize(partial: Partial<TrainControlsState>): TrainControlsState {
  const fMin = clamp(Number.isFinite(partial.flickerMin) ? partial.flickerMin! : DEFAULT_TRAIN_CONTROLS.flickerMin, 0, 1);
  const fMax = clamp(Number.isFinite(partial.flickerMax) ? partial.flickerMax! : DEFAULT_TRAIN_CONTROLS.flickerMax, fMin, 1);
  return {
    colorTempK: clamp(Number.isFinite(partial.colorTempK) ? partial.colorTempK! : DEFAULT_TRAIN_CONTROLS.colorTempK, 1800, 6500),
    dimness: clamp(Number.isFinite(partial.dimness) ? partial.dimness! : DEFAULT_TRAIN_CONTROLS.dimness, 0, 1),
    flickerMin: fMin,
    flickerMax: fMax,
    treeDensity: clamp(Number.isFinite(partial.treeDensity) ? partial.treeDensity! : DEFAULT_TRAIN_CONTROLS.treeDensity, 0, 2),
    treeDistance: clamp(Number.isFinite(partial.treeDistance) ? partial.treeDistance! : DEFAULT_TRAIN_CONTROLS.treeDistance, 3.5, 24.0),
    moonHeightDeg: clamp(Number.isFinite(partial.moonHeightDeg) ? partial.moonHeightDeg! : DEFAULT_TRAIN_CONTROLS.moonHeightDeg, 6, 60),
    moonBeamBrightness: clamp(
      Number.isFinite(partial.moonBeamBrightness) ? partial.moonBeamBrightness! : DEFAULT_TRAIN_CONTROLS.moonBeamBrightness,
      0,
      3,
    ),
    treeStyle: sanitizeTreeStyle(partial.treeStyle),
  };
}

let state: TrainControlsState = { ...DEFAULT_TRAIN_CONTROLS };
if (typeof localStorage !== 'undefined') {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state = sanitize(JSON.parse(raw) as Partial<TrainControlsState>);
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

type NumericControlKey = Exclude<keyof TrainControlsState, 'treeStyle'>;

interface SliderSpec {
  key: NumericControlKey;
  label: string;
  min: number;
  max: number;
  step: number;
  format: (v: number) => string;
}

const GROUPS: readonly { id: string; title: string; sliders: readonly SliderSpec[] }[] = [
  {
    id: 'cabin',
    title: 'Cabin Lights',
    sliders: [
      { key: 'colorTempK', label: 'Color temp', min: 1800, max: 6500, step: 50, format: v => `${Math.round(v)} K` },
      { key: 'dimness', label: 'Dimness', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'flickerMin', label: 'Flicker min', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
      { key: 'flickerMax', label: 'Flicker max', min: 0, max: 1, step: 0.01, format: v => `${Math.round(v * 100)}%` },
    ],
  },
  {
    id: 'forest',
    title: 'Forest Silhouettes',
    sliders: [
      { key: 'treeDensity', label: 'Tree density', min: 0, max: 2, step: 0.05, format: v => `${Math.round(v * 100)}%` },
      { key: 'treeDistance', label: 'Tree distance', min: 3.5, max: 24.0, step: 0.1, format: v => `${v.toFixed(1)} m` },
    ],
  },
  {
    id: 'moon',
    title: 'Moonlight',
    sliders: [
      { key: 'moonHeightDeg', label: 'Moon height', min: 6, max: 60, step: 0.5, format: v => `${v.toFixed(1)}°` },
      { key: 'moonBeamBrightness', label: 'Beam brightness', min: 0, max: 3, step: 0.05, format: v => `${Math.round(v * 100)}%` },
    ],
  },
];

/** Mount the floating collapsible tuning panel (active room only). Returns a cleanup callback. */
export function mountTrainControls(): () => void {
  if (typeof document === 'undefined') return () => {};

  const panel = document.createElement('aside');
  panel.setAttribute('aria-label', 'Lamplight Limited controls');
  panel.style.cssText = [
    'position:fixed;top:112px;left:16px;z-index:25;width:244px;',
    'max-height:calc(100vh - 295px);overflow-y:auto;color-scheme:dark;scrollbar-width:thin;',
    'padding:8px 12px 10px;border:1px solid rgba(220,180,104,0.34);border-radius:12px;',
    'background:rgba(16,11,9,0.84);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);',
    'color:#f4e8d2;font:11.5px/1.25 system-ui,-apple-system,sans-serif;',
    'box-shadow:0 10px 28px rgba(0,0,0,0.48);user-select:none;',
  ].join('');

  // Header with collapse toggle
  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;';
  const title = document.createElement('span');
  title.textContent = 'Lamplight Controls';
  title.style.cssText = 'font-weight:600;letter-spacing:0.03em;color:#f1d48a;font-size:12px;';
  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.textContent = '–';
  toggleBtn.title = 'Collapse / expand controls';
  toggleBtn.style.cssText = [
    'width:20px;height:20px;padding:0;border:1px solid rgba(220,180,104,0.35);border-radius:6px;',
    'background:rgba(255,255,255,0.06);color:#f1d48a;font:600 13px/1 system-ui;cursor:pointer;',
  ].join('');
  header.append(title, toggleBtn);
  panel.append(header);

  const body = document.createElement('div');
  body.style.cssText = 'margin-top:6px;display:flex;flex-direction:column;gap:6px;';
  panel.append(body);

  let collapsed = false;
  const setCollapsed = (next: boolean) => {
    collapsed = next;
    body.style.display = collapsed ? 'none' : 'flex';
    toggleBtn.textContent = collapsed ? '+' : '–';
    panel.style.width = collapsed ? '170px' : '244px';
  };
  header.addEventListener('click', () => setCollapsed(!collapsed));

  const controls = new Map<NumericControlKey, { input: HTMLInputElement; out: HTMLOutputElement; spec: SliderSpec }>();
  const styleRadios = new Map<TreeStyle, { input: HTMLInputElement; pill: HTMLLabelElement }>();

  for (const group of GROUPS) {
    const section = document.createElement('div');
    section.style.cssText = 'padding-top:4px;border-top:1px solid rgba(220,180,104,0.16);display:flex;flex-direction:column;gap:3px;';
    const heading = document.createElement('div');
    heading.textContent = group.title;
    heading.style.cssText = 'font-size:9.5px;text-transform:uppercase;letter-spacing:0.08em;color:rgba(241,212,138,0.68);';
    section.append(heading);

    for (const spec of group.sliders) {
      const row = document.createElement('label');
      row.style.cssText = 'display:block;cursor:pointer;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;justify-content:space-between;align-items:baseline;margin-bottom:1px;';
      const name = document.createElement('span');
      name.textContent = spec.label;
      name.style.cssText = 'color:#e9dcc5;';
      const out = document.createElement('output');
      out.style.cssText = 'font-variant-numeric:tabular-nums;color:#f1d48a;font-size:11px;';
      top.append(name, out);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.setAttribute('aria-label', spec.label);
      input.style.cssText = 'display:block;width:100%;margin:0;height:12px;accent-color:#d9ad5b;cursor:pointer;';
      input.addEventListener('input', () => {
        setTrainControls({ [spec.key]: Number(input.value) } as Partial<TrainControlsState>);
      });

      row.append(top, input);
      section.append(row);
      controls.set(spec.key, { input, out, spec });
    }

    if (group.id === 'forest') {
      const radioGroup = document.createElement('div');
      radioGroup.setAttribute('role', 'radiogroup');
      radioGroup.setAttribute('aria-label', 'Tree shape');
      radioGroup.style.cssText = 'display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-top:2px;';

      for (const opt of TREE_STYLE_OPTIONS) {
        const pill = document.createElement('label');
        pill.style.cssText = [
          'display:flex;align-items:center;justify-content:center;gap:3px;padding:3px 4px;',
          'border:1px solid rgba(220,180,104,0.28);border-radius:6px;cursor:pointer;',
          'font-size:10.5px;line-height:1.15;transition:background 120ms,border-color 120ms,color 120ms;',
        ].join('');
        const radio = document.createElement('input');
        radio.type = 'radio';
        radio.name = 'nt-tree-style';
        radio.value = opt.value;
        radio.style.cssText = 'margin:0;width:11px;height:11px;accent-color:#d9ad5b;cursor:pointer;';
        radio.addEventListener('change', () => {
          if (radio.checked) setTrainControls({ treeStyle: opt.value });
        });
        const span = document.createElement('span');
        span.textContent = opt.label;
        pill.append(radio, span);
        radioGroup.append(pill);
        styleRadios.set(opt.value, { input: radio, pill });
      }
      section.append(radioGroup);
    }

    body.append(section);
  }

  // Footer actions: Reset + Copy JSON
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;gap:6px;padding-top:6px;border-top:1px solid rgba(220,180,104,0.16);';
  const btnStyle = [
    'flex:1;padding:5px 8px;border:1px solid rgba(220,180,104,0.34);border-radius:7px;',
    'background:rgba(255,255,255,0.06);color:#f1d48a;font:500 11.5px/1.2 system-ui;cursor:pointer;',
  ].join('');
  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.textContent = 'Reset';
  resetBtn.style.cssText = btnStyle;
  resetBtn.addEventListener('click', () => setTrainControls({ ...DEFAULT_TRAIN_CONTROLS }));

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.textContent = 'Copy JSON';
  copyBtn.style.cssText = btnStyle;
  let copyTimer: number | null = null;
  copyBtn.addEventListener('click', () => {
    const json = JSON.stringify(getTrainControls(), null, 2);
    navigator.clipboard?.writeText(json).catch(() => {});
    copyBtn.textContent = 'Copied!';
    if (copyTimer !== null) window.clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => { copyBtn.textContent = 'Copy JSON'; copyTimer = null; }, 1200);
  });
  actions.append(resetBtn, copyBtn);
  body.append(actions);

  const syncUi = (next: Readonly<TrainControlsState>) => {
    for (const [key, { input, out, spec }] of controls) {
      const val = next[key];
      input.value = String(val);
      out.value = spec.format(val);
    }
    for (const [val, { input, pill }] of styleRadios) {
      const active = next.treeStyle === val;
      input.checked = active;
      pill.style.background = active ? 'rgba(220,180,104,0.24)' : 'rgba(255,255,255,0.03)';
      pill.style.borderColor = active ? 'rgba(241,212,138,0.72)' : 'rgba(220,180,104,0.22)';
      pill.style.color = active ? '#fff2d2' : '#c8bba4';
    }
  };
  const unsub = subscribeTrainControls(syncUi);

  // Prevent canvas pointer-lock or keyboard movement while interacting with sliders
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
