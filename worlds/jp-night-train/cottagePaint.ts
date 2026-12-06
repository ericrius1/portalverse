import { Color } from 'three/webgpu';
import { wgsl } from 'three/tsl';

// Limewash, warm gray, weathered timber. Roofs draw from slate, cedar and thatch.
function swatches(hexColors: string[]) {
  return hexColors.map(hex => {
    const rgb = new Color(hex).toArray().map(channel => channel.toFixed(5));
    return `vec3f(${rgb.join(', ')})`;
  }).join(', ');
}

export const COTTAGE_PAINT = `
fn nt_finish(seed: f32, bounds: vec2f, roof: bool) -> vec3f {
  let siding = array<vec3f, 3>(${swatches(['#e1d5b9', '#ada9a0', '#967e66'])});
  let roofing = array<vec3f, 3>(${swatches(['#777777', '#846f59', '#ac9b7d'])});
  let id = select(seed, fract(seed * 83.31 + .23), roof);
  let family = min(u32(id * 3.), 2u);
  let lightness = mix(bounds.x, bounds.y, fract(id * 57.13 + .37));
  let paint = select(siding[family], roofing[family], roof);
  return paint * (.008 + .31 * lightness * lightness) * vec3f(.86, .91, 1.);
}`;
export const cottagePaint = wgsl(COTTAGE_PAINT);
