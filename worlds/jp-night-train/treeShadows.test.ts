import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { FOREST_LAYERS, MAX_LAYER_CARDS, TREE_SPRITES } from './forest';
import { type V3 } from './layout';
import {
  GROUND_SHADOW_CORE_WEIGHT, GROUND_SHADOW_MIP_BLUR, createGroundTreeShadows, moonShadowAxisXZ, projectTreeShadowXZ,
  type TreeShadowLayerInput,
} from './treeShadows';

describe('direct mip-blurred moon-facing ground tree shadows', () => {
  it('keeps full canopy shadow width across broadside, diagonal bend, and dead-ahead moon angles', () => {
    const center: [number, number] = [-24.5, 18.0];
    const cellW = 12.4;
    const cellH = 14.0;
    const sprite = TREE_SPRITES[8]; // Asymmetric broadleaf (trunkU = 0.3555)

    const moons: readonly V3[] = [
      [-0.961, 0.276, 0.0],     // Broadside left
      [-0.351, 0.276, -0.895],  // Tight bend grazing angle
      [0.0, 0.276, -0.961],     // Dead-ahead down the track
      [0.680, 0.276, -0.680],   // Diagonal right
    ];

    for (const md of moons) {
      for (const flip of [-1, 1] as const) {
        const leftEdge = projectTreeShadowXZ(center, cellW, cellH, sprite.trunkU, flip, 0, 0.65, md);
        const rightEdge = projectTreeShadowXZ(center, cellW, cellH, sprite.trunkU, flip, 1, 0.65, md);
        const span = Math.hypot(rightEdge[0] - leftEdge[0], rightEdge[1] - leftEdge[1]);
        expect(span).toBeCloseTo(cellW, 6);

        // Shadow axis stays strictly perpendicular to the horizontal moon ray
        const [ax, az] = moonShadowAxisXZ(md);
        expect(Math.hypot(ax, az)).toBeCloseTo(1, 6);
        expect(ax * md[0] + az * md[2]).toBeCloseTo(0, 6);

        // Trunk base (`v = 0`, `u = pivotU`) anchors directly on the visible tree trunk
        const pivotU = flip < 0 ? 1 - sprite.trunkU : sprite.trunkU;
        const base = projectTreeShadowXZ(center, cellW, cellH, sprite.trunkU, flip, pivotU, 0, md);
        expect(base[0]).toBeCloseTo(center[0], 6);
        expect(base[1]).toBeCloseTo(center[1], 6);

        // Treetop projects strictly opposite the horizontal moon direction by `(cellH - 0.15) / md.y`
        const top = projectTreeShadowXZ(center, cellW, cellH, sprite.trunkU, flip, pivotU, 1, md);
        const expectedLen = (cellH - 0.15) / md[1];
        expect(top[0] - base[0]).toBeCloseTo(-md[0] * expectedLen, 6);
        expect(top[1] - base[1]).toBeCloseTo(-md[2] * expectedLen, 6);
      }
    }
  });

  it('builds all 3 instanced shadow layers in a main-pass scene group with depth-tested NormalBlending', () => {
    expect(GROUND_SHADOW_MIP_BLUR).toBeCloseTo(0.8, 6);
    expect(GROUND_SHADOW_CORE_WEIGHT).toBeCloseTo(0.95, 6);

    const layers: TreeShadowLayerInput[] = FOREST_LAYERS.map(layer => ({
      layer,
      posAttr: new THREE.InstancedBufferAttribute(new Float32Array(MAX_LAYER_CARDS[layer.id] * 4), 4),
      sizeAttr: new THREE.InstancedBufferAttribute(new Float32Array(MAX_LAYER_CARDS[layer.id] * 4), 4),
      tileAttr: new THREE.InstancedBufferAttribute(new Float32Array(MAX_LAYER_CARDS[layer.id] * 2), 2),
    }));
    const atlas = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    const groundMoon = uniform(new THREE.Vector4(-0.8, 0.28, -0.5, 1.2));
    const terrainOpt = uniform(new THREE.Vector4(0.25, 0.36, 0.2, 0));
    const warmCol = uniform(new THREE.Vector3(1.0, 0.65, 0.35));
    const travelGround = uniform(0);
    const travelTiles = uniform(new THREE.Vector4(0, 0, 0, 0));
    const trackCurve = uniform(new THREE.Vector2(0, 0));
    const ribbonLayerX = uniform(new THREE.Vector3(24, 46.8, 89.2));
    const treeRange = uniform(320);

    const shadows = createGroundTreeShadows({
      layers,
      treeAtlasTex: atlas,
      groundMoon,
      terrainOpt,
      warmCol,
      travelGround,
      travelTiles,
      trackCurve,
      ribbonLayerX,
      treeRange,
    });
    shadows.setLayerCount(0, 64);
    shadows.setLayerCount(1, 52);
    shadows.setLayerCount(2, 90);

    expect(shadows.group.children.length).toBe(3);
    const counts = shadows.group.children.map(c => (c as THREE.InstancedMesh).count);
    expect(counts).toEqual([64, 52, 90]);

    for (const child of shadows.group.children) {
      const mesh = child as THREE.InstancedMesh;
      expect(mesh.frustumCulled).toBe(false);
      expect(mesh.renderOrder).toBe(1);
      const mat = mesh.material as THREE.MeshBasicNodeMaterial;
      expect(mat.transparent).toBe(true);
      expect(mat.depthTest).toBe(true);
      expect(mat.depthWrite).toBe(false);
      expect(mat.blending).toBe(THREE.NormalBlending);
      expect(mat.side).toBe(THREE.DoubleSide);
    }

    shadows.dispose();
    shadows.dispose();
    expect(shadows.group.children.length).toBe(0);
    atlas.dispose();
  });
});
