import * as THREE from 'three/webgpu';
import { abs, cameraPosition, cameraProjectionMatrix, context, dot, mix, modelPosition, modelWorldMatrix, normalize, positionView, smoothstep, varying, vec4 } from 'three/tsl';

/**
 * Use the scene currently drawing the aperture, never the destination's fog.
 * Three supplies its Fog, FogExp2, or fogNode dynamically for each render pass,
 * including nested portals and slots reused after a room change.
 */
export function createPortalWindowMaterial(clipSystem?: THREE.CoordinateSystem): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial();
  // Clamping each vertex's Z independently bends triangles that straddle the
  // eye plane. The resulting far-plane cuts punch jagged holes in a side-on
  // portal. Rasterize a homogeneous near-plane silhouette instead, then write
  // the actual (clamped) depth per fragment so foreground objects still occlude it.
  // Keep an explicit varying: TSL's fragment positionView otherwise reconstructs
  // from our modified clip position, losing the original depth and fog distance.
  const viewPosition = clipSystem === undefined ? positionView : varying(positionView, 'vPortalUnclippedView');
  if (clipSystem !== undefined) {
    const webGPU = clipSystem === THREE.WebGPUCoordinateSystem;
    const clip = cameraProjectionMatrix.mul(vec4(positionView, 1));
    material.vertexNode = vec4(clip.xy, webGPU ? 0 : clip.w.negate(), clip.w);
    const original = cameraProjectionMatrix.mul(vec4(viewPosition, 1));
    const ndcDepth = original.z.div(original.w);
    material.depthNode = (webGPU ? ndcDepth : ndcDepth.mul(0.5).add(0.5)).clamp(0, 1);
    material.contextNode = context({ getViewZ: () => viewPosition.z });
  }
  material.fog = true;
  material.setupFog = function (builder, outputNode) {
    // NodeManager supplies fogNode at runtime; the installed NodeBuilder types
    // do not declare it yet.
    if (!('fogNode' in builder) || !builder.fogNode) return outputNode;

    // Keep the original colour before Three's fog shader writes to `output`.
    const clear = vec4(outputNode as THREE.Node<'vec4'>).toVar();
    const fogged = vec4(THREE.MeshBasicNodeMaterial.prototype.setupFog.call(this, builder, clear) as THREE.Node<'vec4'>);
    const planeNormal = normalize(modelWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz);
    const planeDistance = abs(dot(cameraPosition.sub(modelPosition), planeNormal));
    // Negative fog.near (Reef) can leave haze even at zero distance. Clear the
    // opening before fillsView's 0.55 m direct-render handoff to avoid a pop.
    const atmosphere = smoothstep(0.6, 2, planeDistance);
    return vec4(mix(clear.rgb, fogged.rgb, atmosphere), clear.a);
  };
  return material;
}
