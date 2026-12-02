/**
 * Back-and-forth shuttle timetable for rideable trains and streetcars: run from one end of the line
 * to the other stopping at every station, wait, then run back. No wrap-around teleport, so a rider is
 * never dropped off the end of the world. Each leg eases in and out (smoothstep), peaking at `speed`.
 */
export interface ShuttleSpec {
  /** Line ends (x). */
  minX: number;
  maxX: number;
  /** Station x positions strictly between the ends. */
  stops: ReadonlyArray<number>;
  /** Peak speed, m/s. */
  speed: number;
  /** Seconds waiting at each station and at each end. */
  dwell: number;
}

export interface ShuttleSample {
  x: number;
  /** +1 heading toward maxX, -1 toward minX. */
  dir: 1 | -1;
  /** True while stopped at a station or line end. */
  stopped: boolean;
  /** Next stop x (the one it is at, while stopped). */
  nextStop: number;
  /** Seconds until it departs (while stopped) or arrives (while moving). */
  secondsToEvent: number;
}

interface Leg {
  from: number;
  to: number;
  start: number;
  travel: number;
  dwell: number;
}

export interface Shuttle {
  period: number;
  sample: (t: number) => ShuttleSample;
}

export function createShuttle(spec: ShuttleSpec): Shuttle {
  const inner = [...spec.stops].filter((x) => x > spec.minX && x < spec.maxX).sort((a, b) => a - b);
  const forward = [spec.minX, ...inner, spec.maxX];
  const sequence = [...forward, ...forward.slice(0, -1).reverse()];
  const legs: Leg[] = [];
  let t = 0;
  for (let i = 0; i < sequence.length - 1; i++) {
    const from = sequence[i];
    const to = sequence[i + 1];
    // Smoothstep peaks at 1.5x its average speed, so this travel time tops out at `speed`.
    const travel = (1.5 * Math.abs(to - from)) / Math.max(0.1, spec.speed);
    legs.push({ from, to, start: t, travel, dwell: spec.dwell });
    t += travel + spec.dwell;
  }
  const period = t;

  const sample = (time: number): ShuttleSample => {
    const tt = ((time % period) + period) % period;
    let leg = legs[legs.length - 1];
    for (const l of legs) {
      if (tt < l.start + l.travel + l.dwell) {
        leg = l;
        break;
      }
    }
    const local = tt - leg.start;
    const dir: 1 | -1 = leg.to >= leg.from ? 1 : -1;
    if (local >= leg.travel) {
      return { x: leg.to, dir, stopped: true, nextStop: leg.to, secondsToEvent: leg.travel + leg.dwell - local };
    }
    const u = local / leg.travel;
    const e = u * u * (3 - 2 * u);
    return {
      x: leg.from + (leg.to - leg.from) * e,
      dir,
      stopped: false,
      nextStop: leg.to,
      secondsToEvent: leg.travel - local,
    };
  };

  return { period, sample };
}
