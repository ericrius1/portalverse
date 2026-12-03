import type { HeadPlacement } from './layout';

/** Original avenue coordinates, also used to reproduce the procedural reference in the lab. */
export const STONE_DESIGNS = [
  { name: 'Stone A', location: 'Prayer circle · west side', index: 0, side: -1 },
  { name: 'Stone B', location: 'Prayer circle · east side', index: 0, side: 1 },
  { name: 'Stone C', location: 'Entrance · west side', index: 1, side: -1 },
  { name: 'Stone D', location: 'Exit · east side', index: -1, side: 1 },
] as const;

export function stoneSources(heads: readonly HeadPlacement[]) {
  return STONE_DESIGNS.map(design => {
    const head = heads.find(h => h.index === design.index && h.side === design.side);
    if (!head) throw new Error('Missing original Visage head for ' + design.name);
    return head;
  });
}

// Start at the prayer circle. Each bank keeps its original landmarks and uses
// all four bakes before repeating, including in the sightlines beyond the gates.
const WEST_ROW = [0, 2, 3, 1] as const;
const EAST_ROW = [1, 0, 2, 3] as const;

export function stoneDesignIndex(head: Pick<HeadPlacement, 'index' | 'side'>) {
  const row = head.side < 0 ? WEST_ROW : EAST_ROW;
  const slot = ((head.index % row.length) + row.length) % row.length;
  return row[slot];
}
