import type { CameraDriver, DriverContext } from '../engine/WorldEngine';
import { sampleRoute, sampleSegment, type WalkPlan } from './walkPaths';
import type { WalkExportSettings } from './walkSettings';

export function headBobble(s: number, length: number, settings: WalkExportSettings['bobble'], clearance = 1) {
  const cycles = 2 * Math.max(1, Math.round(length / settings.wavelength / 2));
  const phase = 2 * Math.PI * cycles * (s / length);
  const sway = settings.enabled ? Math.sin(phase / 2) * clearance : 0;
  return {
    vertical: settings.enabled ? Math.sin(phase) * settings.verticalAmplitude : 0,
    lateral: sway * settings.lateralAmplitude,
    roll: sway * settings.rollDegrees * Math.PI / 180,
    pitch: settings.enabled ? Math.cos(phase) * settings.pitchDegrees * Math.PI / 180 : 0,
  };
}

export class WalkCameraDriver implements CameraDriver {
  private eyeSurface?: number;
  constructor(private readonly plan: WalkPlan, private readonly settings: WalkExportSettings, private readonly startTime = 0) {}
  onPortalCrossed() {
    // Surface heights are room-local, including the elevated Palace exit.
    this.eyeSurface = undefined;
  }
  portalShapeTime(roomId: string, elapsed: number) {
    const { totalFrames, durationSec, segments, leadFrames } = this.plan;
    if (!leadFrames || roomId !== segments[0].id) return undefined;
    // Both engines sample by lap frame, including the negative opening pre-roll.
    // The contour moves at its authored speed across the cut and turns smoothly away from it.
    const frame = Math.round((elapsed - this.startTime) * this.settings.fps);
    const phase = ((frame % totalFrames) + totalFrames) % totalFrames / totalFrames;
    return (1 + Math.sin(2 * Math.PI * phase)) * durationSec / (2 * Math.PI);
  }
  step({ elapsed, dt, roomId, sampleSurfaceHeight, exitPortalPosition }: DriverContext) {
    const { plan, settings } = this;
    const travel = (elapsed - this.startTime) * plan.effectiveSpeed;
    const d = plan.startDistance + travel;
    const sample = sampleRoute(plan, d);
    const segment = plan.segments.find(seg => seg.id === roomId)!;
    // On the crossing step the existing room still owns the feet. Walk past its
    // threshold by the residual distance, then let the engine carry them through.
    const s = sample.segment === segment ? sample.s : segment.length + sample.s;
    const p = sampleSegment(segment, s);
    const remaining = segment.length - s;
    if (roomId === 'jp-night-train' && exitPortalPosition) {
      const t = Math.max(0, Math.min(1, 1 - remaining / 3));
      p.x += t * exitPortalPosition[0];
      p.z += t * (exitPortalPosition[2] - segment.points[segment.points.length - 1].z);
    }
    const onPalaceDeck = roomId === 'eric-palace-lagoon';
    const floor = onPalaceDeck ? p.y : sampleSurfaceHeight(p.x, p.z);
    const y = Number.isFinite(floor) ? floor : p.y;
    // The authored deck height is already smooth. Filtering it delays the climb
    // while horizontal motion continues, putting the camera below the planks.
    const damping = onPalaceDeck ? 0 : settings.surfaceSmoothing * .25;
    if (this.eyeSurface === undefined || !damping) this.eyeSurface = y;
    else this.eyeSurface += (y - this.eyeSurface) * -Math.expm1(-dt / damping);
    // Sample recent headings in distance space so initialization, seeks and the
    // loop seam all use the same steady-state filter.
    let dx = 0, dy = 0, forward = 0;
    for (let i = 0; i < 5; i++) {
      const distance = s - i * settings.headingSmoothing * plan.effectiveSpeed * .12;
      const a = sampleSegment(segment, distance);
      const b = sampleSegment(segment, distance + settings.lookAhead);
      const weight = Math.exp(-i * .6);
      dx += weight * (b.x - a.x); dy += weight * (b.y - a.y); forward += weight * (a.z - b.z);
    }
    const clearance = roomId === 'jp-night-train' ? Math.max(0, Math.min(1, Math.min(s, remaining) / 3)) : 1;
    const bob = headBobble(travel, plan.totalDistance, settings.bobble, clearance);
    return { x: p.x, y, z: p.z, yaw: Math.atan2(-dx, forward), pitch: Math.atan2(dy, Math.hypot(dx, forward)),
      offset: { ...bob, vertical: bob.vertical + settings.eyeHeight - 1.65 + this.eyeSurface - y } };
  }
}
