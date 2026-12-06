/** Room-local controls: never change the shared renderer's exposure. */
export const lightingDefaults = {
  city: 0.92,
  environment: 0.16,
  fill: 0.78,
  lamps: 1.0,
};
export type LoftLighting = typeof lightingDefaults;
type Key = keyof LoftLighting;
const storageKey = 'jp-apartment.lighting.v1';
export const ranges: Record<Key, number> = { city: 2, environment: 2, fill: 1.5, lamps: 3 };
const listeners = new Set<(settings: LoftLighting) => void>();

function load(): LoftLighting {
  const settings = { ...lightingDefaults };
  if (!import.meta.env.DEV) return settings;
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    for (const key of Object.keys(settings) as Key[]) {
      const value = saved?.[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        settings[key] = Math.max(0, Math.min(ranges[key], value));
      }
    }
  } catch { /* Storage may be disabled; controls still work for this visit. */ }
  return settings;
}

export let current = load();

/** Keep active and already-mounted preview instances in agreement. */
export function observeLighting(apply: (settings: LoftLighting) => void): () => void {
  listeners.add(apply);
  apply(current);
  return () => { listeners.delete(apply); };
}

export function update(values: LoftLighting): void {
  current = { ...values };
  for (const apply of listeners) apply(current);
  try { localStorage.setItem(storageKey, JSON.stringify(current)); } catch { /* Optional. */ }
}
