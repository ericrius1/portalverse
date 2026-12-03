import registry from '../../../../registry.json';
import type { WorldManifest } from '../types';

export const worlds = (registry.worlds as unknown as WorldManifest[]).filter(w => w.kind === 'local' && !w.comparisonOnly);
export const presets = {
  milestone: ['jp-jungle-path', 'jp-relay'],
  scenic: ['jp-jungle-path', 'jp-abyss', 'jp-night-train'],
  rotation: worlds.filter(w => w.inRotation !== false).map(w => w.id),
  catalog: worlds.map(w => w.id),
};
export const extensions = { h264: '.mp4', prores: '.mov', vp9: '.webm' } as const;
export const maxWalkSpeed = 64;
export const renderScales = [1, 1.5, 2] as const;
export const profiles = ['proxy', 'light', 'standard', 'hq', '4444', '4444-xq'] as const;
export function hardwareCapture(backend: { isWebGPU: boolean; isFallbackAdapter: boolean | null }) {
  return backend.isWebGPU && backend.isFallbackAdapter === false;
}
export function encoderQuality(settings: WalkExportSettings) {
  return settings.codec === 'prores' ? { proResProfile: settings.proresProfile } : { crf: settings.crf };
}
export interface WalkExportSettings {
  preset: keyof typeof presets | 'custom';
  rooms: string[];
  speed: number;
  eyeHeight: number;
  fov: number;
  pathSmoothing: number;
  lookAhead: number;
  headingSmoothing: number;
  surfaceSmoothing: number;
  bobble: { enabled: boolean; wavelength: number; verticalAmplitude: number; lateralAmplitude: number; rollDegrees: number; pitchDegrees: number };
  width: number;
  height: number;
  fps: 24 | 30 | 60;
  renderScale: typeof renderScales[number];
  matchLoopScene: boolean;
  codec: keyof typeof extensions;
  crf: number;
  proresProfile: typeof profiles[number];
  outputFile: string;
}
export const defaults: WalkExportSettings = {
  preset: 'milestone', rooms: presets.milestone, speed: 6, eyeHeight: 1.65, fov: 62,
  pathSmoothing: .35, lookAhead: 10, headingSmoothing: .45, surfaceSmoothing: .55,
  bobble: { enabled: true, wavelength: 16, verticalAmplitude: .05, lateralAmplitude: .025, rollDegrees: .35, pitchDegrees: .35 },
  width: 1920, height: 1080, fps: 30, renderScale: 1, matchLoopScene: true,
  codec: 'h264', crf: 18, proresProfile: 'hq', outputFile: 'portalverse-walk.mp4',
};
function range(name: string, value: number, min: number, max: number, integer = false) {
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`${name} must be between ${min} and ${max}`);
  }
}
export function walkSettings(input: Partial<WalkExportSettings> = {}): WalkExportSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Expected walk settings');
  const s = { ...defaults, ...input, bobble: { ...defaults.bobble, ...input.bobble } };
  if (!Object.hasOwn(extensions, s.codec) || !profiles.includes(s.proresProfile)) throw new Error('Unknown codec or ProRes profile');
  if (s.preset !== 'custom' && !Object.hasOwn(presets, s.preset)) throw new Error('Unknown route preset');
  s.rooms = input.rooms ?? (s.preset === 'custom' ? [] : presets[s.preset]);
  if (!Array.isArray(s.rooms) || s.rooms.length < 2 || new Set(s.rooms).size !== s.rooms.length ||
      !s.rooms.every(id => worlds.some(w => w.id === id))) throw new Error('Choose at least two distinct local rooms');
  s.rooms = [...s.rooms];
  if (!input.outputFile && input.outputFile !== '') s.outputFile = 'portalverse-walk' + extensions[s.codec];
  if (typeof s.outputFile !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)*$/.test(s.outputFile) ||
      s.outputFile.split('/').some(p => p === '.' || p === '..') || !s.outputFile.endsWith(extensions[s.codec])) throw new Error('Choose a relative output filename with the correct extension');
  if (![24, 30, 60].includes(s.fps)) throw new Error('Choose 24, 30 or 60 fps');
  if (!renderScales.includes(s.renderScale)) throw new Error('Choose 1×, 1.5×, or 2× export supersampling');
  if (typeof s.matchLoopScene !== 'boolean') throw new Error('Invalid loop scene setting');
  range('width', s.width, 16, 4096, true); range('height', s.height, 16, 4096, true);
  if (s.width % 2 || s.height % 2) throw new Error('Use even video dimensions');
  range('speed', s.speed, 2, maxWalkSpeed); range('eye height', s.eyeHeight, 1.2, 2.2); range('FOV', s.fov, 50, 80);
  range('look ahead', s.lookAhead, 3, 20);
  for (const k of ['pathSmoothing', 'headingSmoothing', 'surfaceSmoothing'] as const) range(k, s[k], 0, 1);
  range('wavelength', s.bobble.wavelength, 6, 40); range('vertical amplitude', s.bobble.verticalAmplitude, 0, .14);
  range('lateral amplitude', s.bobble.lateralAmplitude, 0, .08); range('roll', s.bobble.rollDegrees, 0, 1.5);
  range('pitch drift', s.bobble.pitchDegrees, 0, 1.5);
  if (typeof s.bobble.enabled !== 'boolean') throw new Error('Invalid bobble toggle');
  range('crf', s.crf, 0, s.codec === 'vp9' ? 63 : 51, true);
  if (s.codec === 'vp9' && input.crf === undefined) s.crf = 24;
  return s;
}

export function buildTourCatalog(ids: string[]) {
  return ids.map(id => {
    const room = worlds.find(w => w.id === id);
    if (!room) throw new Error(`Unknown room ${id}`);
    return { ...room, inRotation: true, routeLinks: undefined, warpJunction: undefined, portals: [] };
  });
}
