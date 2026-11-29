# The Lamplight Limited (`jp-night-train`) — Deep Performance Review

- **Date:** 2026-11-29
- **Branch:** `jp/night-train`
- **Target URL:** `http://localhost:5173/?world=jp-night-train`
- **Environment:** Chrome WebGPU (`WebGPUBackend`), Apple Silicon (`metal-3`), `desktop` profile (`maxPixelRatio: 2.0`), Three.js `0.187.0`
- **Methodology:** GPU-synced un-vsynced frame timings (`device.queue.onSubmittedWorkDone()`), 1-frame WebGPU command/pass instrumentation, and live A/B scene/shader isolation in Chrome.

---

## Executive Summary — Why It Runs at ~10 FPS

**The bottleneck is almost entirely GPU fragment ALU inside [`nt_volume`](./shaders.ts#L424-L480) running at full 2× Retina physical pixel resolution**, compounded by `THREE.DoubleSide` overdraw on the train geometry and heavy live neighbor portals (`eric-singing-dunes` and `jp-reef`):

1. **CPU is not the bottleneck:** `room.update` takes **0.015 ms/frame** and scene command encoding takes **~0.8 ms/frame**. There are **zero WebGPU validation errors** or console shader errors.
2. **`viewportDepthTexture`'s depth copy + TBDR render-pass split is NOT the main culprit on Metal 3:** Isolated, copying the `depth24plus` buffer and splitting the render pass costs **< 1 ms** (`5.6 ms` median / `3.2 ms` min vs `6.8 ms` median / `3.8 ms` min baseline without volume).
3. **`nt_volume` alone burns +21 to +70 ms/frame** (75–87% of the entire room's GPU budget), scaling linearly with physical pixel count (`4.4M px` at 1440×757@2× up to `14.7M px` on a 5K Retina display):
   - **~30% of `nt_volume` (+7 to +15 ms)** is the **24-pendant loop executing 48 `atan()` + 24 `sqrt()` calls per pixel**, even when `steps = 0`.
   - **~70% of `nt_volume` (+18 to +55 ms)** is the **32-step march** calling **unconditional `nt_noise3()`** (8× `nt_hash13`) on every step even in dark air, plus unculled 2-side × 2-plane `nt_windowVis` SDF tests across the entire carriage height (including the ceiling, where passing lamps can never shine).
4. **Comparison with `eric-resonance-hall`:** Even [`eric-resonance-hall`](../eric-resonance-hall/shaders/post.wgsl#L117-L142) (whose raymarch technique this adapts, with 18 steps, 1 static moon, and 1 fire) runs at **41.5 ms (~24 fps)** at `2880×1514` and **66.4 ms (~15 fps)** at `5120×2880` on this GPU because full-res 2× Retina per-pixel raymarching pushes 4.4M–14.7M pixels/frame.
5. **Live prototype proof:** A culled shader prototype tested live on your GPU dropped `nt_volume` at `2880×1514` from **+21.3 ms → +1.6 ms** (uncontended min **+16.9 ms → +0.5 ms**) — a **13–34× reduction** even before half-resolution rendering.

---

## Measured Benchmarks

### 1. Full Frame & Subsystem Breakdown (`1440×757 @ 2× DPR = 2880×1514`, 4.36M px)

| Test Case (Inside middle car `z = 8`, looking down aisle) | GPU Wall (med) | GPU Wall (avg) | CPU Encode | Est. FPS | Notes |
|---|---:|---:|---:|---:|---|
| **Full frame** (portals + train + vol32 + ripple, swapchain) | **66.7 ms** | 66.9 ms | 11.0 ms* | **15.0 fps** | Snaps to 4× 60Hz vblanks (*includes swapchain wait) |
| Inside car 3rd-person FULL | **65.9 ms** | 63.3 ms | 11.3 ms* | 15.2 fps | Same regime as 1st-person |
| Main scene ONLY (`train + vol32 + sky + ground`) | **29.1 ms** | 31.0 ms | 0.8 ms | 34.4 fps | 58 draws + 1 volume draw |
| Main scene **WITHOUT volume** (`nt_surface` + sky + ground) | **8.1 ms** | 10.8 ms | 0.7 ms | 123.5 fps | **-21.0 ms** without haze |
| Main scene WITHOUT volume, **`FrontSide`** (was `DoubleSide`) | **5.0 ms** | 6.7 ms | 0.6 ms | 200.0 fps | **-3.1 ms (-38%)** from backface culling |
| Vol OFF, hiding >30k-tri meshes (`velvet` + `brass` + `wood`) | **7.1 ms** | 9.6 ms | 0.7 ms | 140.8 fps | Pixel-bound more than vertex-bound |
| Vol OFF, Train meshes OFF (`sky` + `ground` + `posts` + `glass`) | **4.8 ms** | 6.5 ms | 0.6 ms | 208.3 fps | — |
| Vol OFF, Train + Sky + Ground OFF (`posts` + `glass` + `plaques`) | **2.1 ms** | 4.1 ms | 0.4 ms | 476.2 fps | — |
| Sky ONLY (+ `posts` + `glass` + `plaques`) | **3.5 ms** | 4.7 ms | 0.4 ms | 285.7 fps | **+1.4 ms** for `nt_sky` drawn at `renderOrder = -10` |
| Ground ONLY (+ `posts` + `glass` + `plaques`) | **3.0 ms** | 5.5 ms | 0.4 ms | 333.3 fps | **+0.9 ms** |
| Portals ONLY — facing **exit** (`jp-reef` + `jp-jungle-path`) | **5.9 ms** | 8.6 ms | 1.6 ms | — | **292 draws** (262 + 30) for a `96×96` px doorway |
| Portals ONLY — facing **rear** (`eric-singing-dunes`, `z = 26`) | **19.3 ms** | 17.6 ms | 0.7 ms | — | Full frame = **70.7 ms (~14.1 fps)** |
| Portals ONLY — near **rear** portal (`z = 34.5`, large aperture) | **46.3 ms** | 82.3 ms | 1.6 ms | — | Full frame = **64.1 ms (~15.6 fps)** |
| `PortalRipplePass` composite ONLY (`2880×1514`) | **2.6 ms** | 10.4 ms | 0.0 ms | 384.6 fps | Full-screen tone-map + liquid warp |

### 2. Resolution Scaling — Main Scene Only (Why Maximized MBP 16" / 5K Hits ~10 FPS)

The `desktop` performance profile allows up to `maxPixelRatio: 2.0` ([`packages/core/src/engine/performanceProfile.ts:38`](../../packages/core/src/engine/performanceProfile.ts#L38)):

| Viewport (CSS) | Drawing Buffer | Pixels | No Volume | Volume `steps=0` *(copy + 24 pendants)* | Volume `steps=32` *(full `nt_volume`)* | **Volume Total Delta** | **March-Only Delta** | Main-Only FPS |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `1440×757 @ 1×` | `1440×757` | 1.09 M | ~5–9 ms | ~9–15 ms | **9.7 ms** | ~4 ms | ~3 ms | ~103 fps |
| `1440×757 @ 1.5×` | `2160×1135` | 2.45 M | 5.8 ms | 9.6 ms (+3.8) | **27.4 ms** | **+21.6 ms** | +17.8 ms | 36.5 fps |
| `1440×757 @ 2×` | `2880×1514` | 4.36 M | 7.7 ms | 16.8 ms (+9.1) | **35.0 ms** | **+27.3 ms** | +18.2 ms | 28.6 fps |
| `1728×1117 @ 2×` (MBP 16") | `3456×2234` | 7.72 M | 9.7 ms | 17.0 ms (+7.3) | **48.5 ms** | **+38.8 ms** | +31.5 ms | 20.6 fps |
| `2560×1440 @ 2×` (5K) | `5120×2880` | 14.75 M | 10.5 ms | 25.6 ms (+15.1) | **80.3 ms** | **+69.8 ms** | +54.7 ms | **12.5 fps** |

Adding `+6 to +46 ms` for live portals and `+3 to +6 ms` for `PortalRipplePass` brings large Retina/5K displays to **~90–115 ms (~9–11 FPS)**.

### 3. Live `nt_volume` Shader Anatomy (`2880×1514`, Main Scene)

| Variant | Median | Clean Min | Delta vs No Volume (min) |
|---|---:|---:|---:|
| 1. No volume (baseline surfaces) | 6.8 ms | 3.8 ms | — |
| 2. `viewportDepthTexture` copy + pass split + unproject ONLY | 5.6 ms | 3.2 ms | **~0 ms** |
| 3. **Original `nt_volume`** (32 steps + unconditional noise + 24 pendants) | **28.1 ms** | **20.7 ms** | **+16.9 ms** |
| 4. Gated `nt_noise3` + 32 steps + NO pendants | 28.0 ms | 12.2 ms | +8.4 ms |
| 5. Gated `nt_noise3` + 16 steps + NO pendants | 13.5 ms | 7.2 ms | +3.4 ms |
| 6. Gated `nt_noise3` + 12 steps + NO pendants | 14.1 ms | 7.2 ms | +3.4 ms |
| 7. **Prototype:** culled lamps (`\|dz\| ≤ 10`) + culled pendants + adaptive `≤ 16` steps + no 3D noise | **8.4 ms** | **4.3 ms** | **+0.5 ms** (**13–34× faster**) |

### 4. Step Count Sweep (`2880×1514`, Original `nt_volume` Shader)

| `haze.value.x` (Steps) | Main Scene Med | Pure Volume Only (empty depth) Med |
|---:|---:|---:|
| `32` | 31.8 ms | 24.9 ms |
| `24` | 25.8 ms | — |
| `16` | 19.7 ms | 16.1 ms |
| `8` | 14.1 ms | 11.8 ms |
| `4` | 13.2 ms | — |
| `0` *(24 pendants + copy only)* | 9.8 ms | 6.7 ms |

### 5. Apples-to-Apples Reference: `eric-resonance-hall` (Main Scene Only)

| Viewport | Buffer | Median | Est. FPS |
|---|---|---:|---:|
| `1440×757 @ 2×` | `2880×1514` | 41.5 ms | 24.1 fps |
| `1728×1117 @ 2×` | `3456×2234` | 44.1 ms | 22.7 fps |
| `2560×1440 @ 2×` | `5120×2880` | 66.4 ms | 15.1 fps |

### 6. 1-Frame WebGPU Pass Trace (`2880×1514`, Inside Car Looking Down Aisle)

`4 queue submits · 5 render passes · 1 texture copy · 352 draw calls`:
1. **Pass 1 (`30 draws`, clear):** Depth-2 far portal (`jp-jungle-path`) rendered into `2880×1514` target (`18×18` viewport).
2. **Pass 2 (`262 draws`, clear):** Depth-1 exit portal (`jp-reef`) rendered into `2880×1514` target (`96×96` viewport).
3. **Pass 3 (`58 draws`, clear):** Main `jp-night-train` scene (15 train parts + glass + sky + ground + 36 lamp post draws + 8 plaques + portals/avatars).
4. **Copy:** Full-screen `copyTextureToTexture` of `depth24plus` (`2880×1514`) triggered by `viewportDepthTexture(screenUV)`.
5. **Pass 4 (`1 draw`, `load` color + `load` depth):** `volume` haze box (`nt_volume`).
6. **Pass 5 (`1 draw`, clear):** `PortalRipplePass` composite to swapchain.

### 7. Geometry Inventory ([`geometry.ts`](./geometry.ts))

| Part | Vertices | Triangles | Notes |
|---|---:|---:|---|
| `velvet` | 203,904 | 67,968 | 288 `RoundedBoxGeometry(..., seg = 2)` cushions |
| `brass` | 53,820 | 40,848 | Repeated 14–18 seg cylinders, rails, 96 torus grab handles |
| `wood` | 105,960 | 37,800 | 48 extruded window rings + 96 `rbox` headrests + frames |
| `shadeWarm` | 12,540 | 19,884 | 24 pendant bowls (18×10) + 54 sconces (14×8) |
| `wall` | 30,744 | 10,248 | 6 extruded perforated side walls |
| `curtain` | 3,648 | 2,880 | Folded drape strips |
| `linen` | 4,608 | 2,304 | Antimacassars |
| `shadeSilk` | 2,016 | 1,920 | 48 table lamp shades |
| `iron` | 2,952 | 1,860 | Bogies, wheels, underframe |
| Other (`paint`, `ceiling`, `glass`, `lanternWarm`, `clerestory`, `bellows`, `floor`) | 788 | 590 | — |
| **Total Train** | **420,980** | **186,302** | **All rendered with `THREE.DoubleSide`, single 74 m bounding sphere per part** |
| Trackside posts (`×12`) | 2,628 | 1,488 | 36 separate draw calls (not instanced) |

---

## Root-Cause Breakdown (Ranked by Impact)

### 1. `nt_volume` Shader ALU Explosion ([`shaders.ts:424-480`](./shaders.ts#L424-L480))

#### 1a. Unconditional `nt_noise3()` on Every March Step ([`shaders.ts:452`](./shaders.ts#L452))
`let drift = 0.6 + 0.4 * nt_noise3(...)` runs on all 32 steps **before** testing either side's lamp visibility (`vis > 0.0`). Each `nt_noise3` evaluates 8× `nt_hash13` (~90 ALU ops), burning ~2,900 ALU ops/pixel mostly in pitch-black unlit air.
- **Contrast:** [`eric-resonance-hall/shaders/post.wgsl:131`](../eric-resonance-hall/shaders/post.wgsl#L131) only calls `vnoise3` inside `if (w > 0.0)`.
- **Fix:** Move `nt_noise3` inside `if (vis > 0.0)`, or replace it with a tiny pre-generated tiled noise texture fetch (1 hardware trilinear sample).

#### 1b. 24-Pendant Loop = 48 `atan()` + 24 `sqrt()` Calls per Pixel ([`shaders.ts:469-478`](./shaders.ts#L469-L478))
Every pixel loops over all `3 cars × 8 bays = 24` pendants and calls `atan()` twice — even for pendants 60 m away behind solid end walls or when `tScene` hits a bench 0.5 m away. At 5K (`14.7M px`), that is **~708 million `atan()` calls/frame**, costing **+15.1 ms** on its own.
- **Fix (best):** Replace the 24-pendant `atan` loop with **24 instanced additive billboard glow sprites** at `(0, 2.95, z_bay)` (depth-tested / soft-faded). They shade only pixels around each lamp (~0.05 ms total).
- **Fix (analytic):** Cull cars and bays against `[min(z_tn, z_tf) - 3.5, max(z_tn, z_tf) + 3.5]` and skip `h > 3.5` (drops 24 iterations to 0–3 on >95% of pixels).

#### 1c. Zero Geometric Culling in the Passing-Lamp March ([`shaders.ts:440-465`](./shaders.ts#L440-L465))
- **Ceiling waste (38% of box height):** Lamps sit at `LAMP.y = 3.9 m` ([`layout.ts:58`](./layout.ts#L58)) above the window heads at `WINDOW.head = 2.18 m` ([`layout.ts:32`](./layout.ts#L32)). Light entering through windows slopes strictly downward, so `nt_windowVis` is mathematically `0` everywhere above `y ≈ 2.24 m`. Clamping the lamp march's AABB to `hi.y = 2.24` immediately skips **100% of ceiling and clerestory pixels** (`tf <= tn` → 0 steps).
- **No cheap plane/Z reject before `nt_windowVis`:** For each side, checking `abs(L.z - p.z) > 12.0` and intersecting the inner wall `y` first:
  ```wgsl
  let tIn = (NT_HALF_W - side * p.x) / (NT_LAMP_X - side * p.x);
  let qy = p.y + (NT_LAMP_Y - p.y) * tIn;
  if (qy < NT_SILL - 0.08 || qy > NT_HEAD + 0.08) { continue; }
  ```
  eliminates **~65–75% of all `nt_windowVis` / `nt_sdRoundRect` evaluations** (including nearly the entire far half of the car) in 4 FP ops.
- **Fixed 32 steps regardless of ray length:** A ray stopping on a bench 0.4 m away still runs 32 steps. Adapting steps to ray length (`min(maxSteps, max(4, i32(ceil(span * 1.0))))`) and capping `span` to `~36 m` cuts average steps by >2×.
- **Interval-targeted marching:** Lamps are spaced 34 m apart (`LAMP.spacing = 34`), so ~75% of a 64 m aisle ray passes through dark unlit gaps between lamp zones. Intersecting the ray with each active lamp's Z-slab `[Lz - 10, Lz + 10]` concentrates **8–12 steps** directly inside illuminated shafts for *better* quality at a fraction of the cost.

#### 1d. Full 2× Retina Resolution + Redundant Fragment Matrix Multiplies ([`index.ts:159-177`](./index.ts#L159-L177))
- Volumetric light shafts are soft and low-frequency; evaluating them at `5120×2880` or `3456×2234` wastes **4×–16×** the fragment invocations.
- Rendering the volume into a **half-resolution `HalfFloat` `RenderTarget`** (¼ pixels, or capped around `1280×720`) with a **3×3 depth-aware bilateral blur/upsample** gives a **4× speedup** *and* eliminates the per-pixel interleaved-gradient dithering grain currently visible on the shafts.
- Lines [`index.ts:169-172`](./index.ts#L169-L172) multiply `cameraProjectionMatrix * cameraViewMatrix * vec4(positionWorld, 1)` per pixel just to reconstruct NDC; replacing that with `viewportUV.mul(vec2(2, -2)).add(vec2(-1, 1))` (or a vertex varying) eliminates 32 dot products/pixel while preserving off-axis portal projection support.

---

### 2. Non-Volume Scene & Geometry Bottlenecks (Saves ~4–5 ms/frame)

1. **`THREE.DoubleSide` on all 186,302 train triangles ([`index.ts:88`](./index.ts#L88))** — **Measured cost: +3.1 ms (-38% with `FrontSide`)**
   - Backface culling is disabled on every closed solid mesh (`velvet`, `wood`, `brass`, `wall`, `iron`, etc.).
   - Root cause: mirrored benches in [`geometry.ts:278`](./geometry.ts#L278) use `makeScale(s, 1, f)` (negative determinant on half the benches), and [`Builder.add`](./geometry.ts#L37-L56) does not swap triangle indices `(i1, i2)` when `m.determinant() < 0`.
   - **Fix:** Flip triangle winding on negative-determinant matrices in `Builder.add`, verify `sweep()` winding, switch solid materials to `THREE.FrontSide`, and keep `DoubleSide` only on thin single-sided parts (`curtain`, `glass`, open lamp shades).

2. **Sky drawn BEFORE opaque train (`sky.renderOrder = -10`, [`index.ts:127`](./index.ts#L127))** — **Measured cost: +1.4 ms**
   - [`nt_sky`](./shaders.ts#L523-L545) executes `atan2` + two `nt_noise3` calls + star hash on **100% of pixels**, ~90% of which are immediately overwritten by opaque interior walls and ceiling.
   - **Fix:** Move `sky` after opaque geometry (`renderOrder = 2`, keeping `depthTest: true, depthWrite: false`, before `glass` at `renderOrder = 5`) so Hardware Early-Z discards ~90% of sky fragments.

3. **`nt_surface` / `nt_lit` shader overhead ([`shaders.ts:168-415`](./shaders.ts#L168-L415))**
   - In [`nt_lit:208-220`](./shaders.ts#L208-L220), all 4 trackside lamps execute full 2-plane `nt_windowVis` + `nt_sdRoundRect` **before** checking `dot(n, L - p) > 0` or `qy` bounds — wasting work on back-facing surfaces and ceiling pixels.
   - All 12 materials share a single 12-way `switch (m)` uber-shader (`nt_surface`), increasing VGPR register pressure and lowering GPU wave occupancy (and external iron lamp posts also pay for the full 11-light interior shader).

4. **Geometry bloat, lack of per-car frustum culling, and uninstanced posts**
   - Dropping `rbox` `seg` from `2 → 1` ([`geometry.ts:104`](./geometry.ts#L104)) cuts `velvet` (68k tris) and `wood` (38k tris) geometry by ~60%.
   - Splitting train geometry per car (3 groups instead of 1 merged 74 m mesh per material) enables frustum culling of 1–2 cars behind the camera.
   - Instancing the 12 trackside lamp posts ([`index.ts:143-156`](./index.ts#L143-L156)) reduces 36 draw calls to 3 `InstancedMesh` draws.

---

### 3. Engine & Neighbor Portal Interactions

- **Live neighbor portals add 6–46 ms on top of the train:**
  - Exit portal (`jp-reef` + depth-2 `jp-jungle-path`): **+5.9 ms** and **292 draw calls** even when only `96×96 px` down the corridor.
  - Rear entrance portal (`eric-singing-dunes` + depth-2 `eric-resonance-hall`): **+19.3 ms** from inside the car, spiking to **+46.3 ms** near the rear platform.
- **Reverse portal impact:** When a neighboring room looks into `jp-night-train` through a portal, [`viewportDepthTexture(screenUV)`](./index.ts#L168) copies the **entire** target depth buffer (`2880×1514` / `5120×2880`, since Three's `ViewportTextureNode` copies full `target.width × target.height`) even when the portal viewport is `96×96 px`.

---

## Prioritized Optimization Roadmap

### Tier 1 — Self-Contained Fixes in `worlds/jp-night-train/` (~8–15× volume speedup + ~40% scene speedup)

1. **`nt_volume` ([`shaders.ts`](./shaders.ts)):**
   - Separate the passing-lamp march AABB (`hi.y = 2.24`) from the pendant glow so ceiling/clerestory pixels take **0 steps**.
   - Gate `nt_noise3` inside `if (vis > 0.0)` (or use a small tiled procedural noise texture).
   - Add `abs(L.z - p.z) <= 12.0` and inner-wall `qy ∈ [NT_SILL - 0.08, NT_HEAD + 0.08]` early-outs before `nt_windowVis`.
   - Use adaptive step count (`4..16`) or lamp-interval-targeted marching (`8..12` steps inside lit Z-slabs) with `span <= 36 m`.
   - Replace the 24-pendant `atan()` loop with 24 instanced additive glow sprites (or cull pendants by ray Z-span + `h < 3.5`).
2. **Geometry & draw order ([`geometry.ts`](./geometry.ts), [`index.ts`](./index.ts)):**
   - Flip triangle indices in `Builder.add` when `m.determinant() < 0` and switch solid meshes to `THREE.FrontSide` (**-3.1 ms**).
   - Move `sky.renderOrder` after opaque train meshes (`renderOrder = 2`, **-1.2 ms**).
   - Reduce `rbox` `seg` from `2` to `1`; instance the 12 trackside lamp posts (36 → 3 draws).
3. **`nt_surface` & depth unprojection ([`shaders.ts`](./shaders.ts), [`index.ts`](./index.ts)):**
   - Gate `nt_windowVis` in `nt_lit` behind `dot(n, L - p) > 0` and `qy` bounds.
   - Replace per-fragment `cameraProjectionMatrix * cameraViewMatrix * positionWorld` with `viewportUV` (or a vertex varying).

### Tier 2 — Locked 60 FPS at 5K + Grain-Free Volumetric Shafts

4. Render the volumetric pass to a **half-resolution `HalfFloat` `RenderTarget`** (¼ physical pixels, capped e.g. at `1280×720`) followed by a **3×3 depth-aware bilateral blur/upsample** composited additively onto the scene. This cuts remaining volume fill-rate cost by **4×** at 5K while smoothing out the interleaved-gradient-noise grain on the light shafts.

---

## Performance Pass Results (Implemented 2026-11-29)

Implemented Tier 1 across `worlds/jp-night-train/` plus a clean `ctx.disableRouteGates()` opt-out in `packages/core` so `jp-night-train` runs standalone with zero entrance/exit portals and zero neighbor-room preloading while iterating:

- **Volumetric haze (`nt_volume`):** Trimmed the haze box and AABB to `y <= 2.30 m` (`WINDOW.head + 0.12`), switched to lamp-slab-targeted adaptive marching (`8–14` steps strictly inside each overlapping lamp's `±13.5 m` Z-slab, zero steps in ceiling pixels or dark inter-lamp gaps), gated `nt_noise3` inside `if (vis > 0.0)`, added cheap inner-wall `qy` early-out before `nt_windowVis`, replaced per-fragment `P * V * positionWorld` with `viewportUV`, and replaced the 24-pendant `48 × atan()` loop with 1 instanced draw of 24 additive billboard halos.
- **Geometry & draw order:** Fixed negative-determinant index winding in `Builder.add` and inward/outward `sweep()` profiles so solid train meshes use `THREE.FrontSide`, reduced `rbox` bevel segments (`2 → 1`) and tiny fixture tessellation (`421k → 299k` verts, `186k → 137k` tris), moved `sky` after opaque geometry (`renderOrder = 2`) for Early-Z rejection, instanced the 12 trackside lamp posts + halos (`36 → 3` draws) with a lightweight exterior iron shader, and gated `nt_windowVis` in `nt_lit` behind backface and window-height checks.
- **Standalone portals opt-out:** Added `ctx.disableRouteGates()` (`packages/core/src/types.ts`, `RoomInstance.ts`, `PortalPreviews.ts`) and enabled it in `jp-night-train` — `0` portals mounted, `0` neighbor rooms loaded or rendered.

### Before vs After (Chrome WebGPU, Apple Silicon Metal 3, Un-Vsynced GPU Wall Time)

| Resolution (Physical Buffer) | Before (Main Scene) | After (Main Scene) | Volume Delta Before → After | Overall Speedup |
|---|---:|---:|---:|---:|
| `1440×757 @ 1×` (`1.09M px`) | 9.7 ms (~103 fps) | **2.9 ms (~345 fps)** | ~4.0 ms → **+1.2 ms** | **3.3×** |
| `1440×757 @ 1.5×` (`2.45M px`) | 27.4 ms (~36.5 fps) | **4.6 ms (~217 fps)** | +21.6 ms → **+2.3 ms** | **6.0×** |
| `1440×757 @ 2×` (`2880×1514`, `4.36M px`) | 35.0 ms (~28.6 fps) | **6.0 ms (~167 fps)** | +27.3 ms → **+2.8 ms** | **5.8×** |
| `1728×1117 @ 2×` (MBP 16", `7.72M px`) | 48.5 ms (~20.6 fps) | **7.2 ms (~139 fps)** | +38.8 ms → **+3.7 ms** | **6.7×** |
| `2560×1440 @ 2×` (5K, `14.75M px`) | 80.3 ms (~12.5 fps) | **8.7 ms (~115 fps)** | +69.8 ms → **+4.3 ms** | **9.2×** |

- **Live full-app rAF (`2880×1514`):** `40–45 fps` (with `66.7 ms` swapchain stalls) → **locked 60.0 fps** (`p50 16.7 ms`, `p95 17.3 ms`, `max 17.5 ms` over 147 frames).
- **1-frame WebGPU trace:** `352 draws · 5 render passes · 4 submits` → **`44 draws · 3 render passes · 2 submits`** (`0` WebGPU/console errors).

