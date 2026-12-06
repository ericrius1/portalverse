import type { Vector3 } from 'three/webgpu';

export const PROP_MATERIALS = {
  mug:    { mass: .34, bounce: .17, friction: .64, drag: .12, spinDamping: .5, impulse: 2.7, hardness: 1, glassEnergy: 2.2 },
  plate:  { mass: .42, bounce: .12, friction: .65, drag: .2, spinDamping: .7, impulse: 2.9, hardness: 1, glassEnergy: 2.2 },
  vase:   { mass: .65, bounce: .13, friction: .62, drag: .16, spinDamping: .6, impulse: 3.6, hardness: 1, glassEnergy: 2.5 },
  pot:    { mass: .85, bounce: .1, friction: .72, drag: .35, spinDamping: .9, impulse: 4.0, hardness: 1, glassEnergy: 3 },
  bowl:   { mass: .4, bounce: .15, friction: .65, drag: .15, spinDamping: .6, impulse: 2.9, hardness: 1, glassEnergy: 2.2 },
  book:   { mass: .48, bounce: .06, friction: .76, drag: .45, spinDamping: 1.4, impulse: 3.0, hardness: .3, glassEnergy: Infinity },
  record: { mass: .23, bounce: .04, friction: .7, drag: .65, spinDamping: 1.8, impulse: 1.65, hardness: .25, glassEnergy: Infinity },
  pillow: { mass: .45, bounce: .025, friction: .92, drag: 1.5, spinDamping: 3.8, impulse: 2.3, hardness: 0, glassEnergy: Infinity },
  fruit:  { mass: .16, bounce: .1, friction: .65, drag: .3, spinDamping: 1.1, impulse: 1.1, hardness: .15, glassEnergy: Infinity },
  bottle: { mass: .25, bounce: .09, friction: .7, drag: .3, spinDamping: 1.2, impulse: 1.8, hardness: .25, glassEnergy: Infinity },
  carton: { mass: .6, bounce: .035, friction: .8, drag: .4, spinDamping: 1.8, impulse: 3.2, hardness: .15, glassEnergy: Infinity },
  takeout: { mass: .38, bounce: .025, friction: .8, drag: .6, spinDamping: 2, impulse: 2.3, hardness: .1, glassEnergy: Infinity },
  pencil: { mass: .008, bounce: .12, friction: .55, drag: 1.1, spinDamping: 1.1, impulse: .055, hardness: .4, glassEnergy: Infinity },
} as const;
export type PropKind = keyof typeof PROP_MATERIALS;
export type PropMaterial = typeof PROP_MATERIALS[PropKind];
export function isPropKind(kind: unknown): kind is PropKind { return typeof kind === 'string' && Object.hasOwn(PROP_MATERIALS, kind); }

/** Normal impact energy, not total speed: a grazing ceramic should not smash a pane. */
export function breaksGlass(material: PropMaterial, velocity: Vector3, normal: Vector3) {
  const speed = Math.max(0, -velocity.dot(normal));
  return material.hardness >= .8 && .5 * material.mass * speed * speed >= material.glassEnergy;
}
