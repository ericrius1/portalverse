import { AnimationClip, Object3D, PropertyBinding } from 'three/webgpu';

/** Remove the authored whole-body leap, including sibling IK targets, not the leg/tuck motion. */
export function inPlaceJump(clip: AnimationClip, rig: Object3D): AnimationClip {
  const result = clip.clone(); result.name = 'Gallop_Jump_InPlace';
  const body = rig.getObjectByName('Body');
  const rootTrack = clip.tracks.find(track => track.name === 'Body.position');
  if (!body?.parent || !rootTrack) return result;
  const roots = new Set(body.parent.children.map(child => child.name));
  // The shipped jump uses linear translation tracks, including its IK targets.
  const sample = rootTrack.InterpolantFactoryMethodLinear();
  const origin = new Float32Array(sample.evaluate(0));
  for (const track of result.tracks) {
    const binding = PropertyBinding.parseTrackName(track.name);
    if (binding.propertyName !== 'position' || !roots.has(binding.nodeName)) continue;
    for (let i = 0; i < track.times.length; i++) {
      const movement = sample.evaluate(track.times[i]);
      for (let axis = 0; axis < 3; axis++) track.values[i * 3 + axis] -= movement[axis] - origin[axis];
    }
  }
  return result;
}
