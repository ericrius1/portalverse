export const PATH_HALF_WIDTH = 2.45;

/** Straight, level portal landings, with two broad bends in between. */
export function pathCenter(z: number): number {
  const t = Math.max(0, Math.min(1, (z + 33) / 66));
  return 6.7 * Math.sin(t * Math.PI * 3) * Math.sin(t * Math.PI) ** 2;
}

export function pathWidth(z: number): number {
  return PATH_HALF_WIDTH + 0.22 * Math.sin(z * 0.23) ** 2;
}
