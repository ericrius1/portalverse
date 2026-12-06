# Portalverse

An open-source, community-built **Three.js WebGPU + TSL** portal metaverse where **anyone (or their coding agent) can clone the repo, add a 3D room or improve the code, and run `pnpm submit` to automatically validate, merge, and go live** — no collaborator invite or manual PR merge required.

- **Play Live:** [portalverse-server-production.up.railway.app](https://portalverse-server-production.up.railway.app)
- **Add Your Room or Improve the Code:** Clone this repo, drop a folder in `worlds/<your-room>/` (or edit shared engine/UI code), and run `pnpm submit`! Passing PRs **auto-merge into `main` and deploy live in ~2 minutes**.

The default walking route connects the polished community rooms through a circuit with three four-way warp rooms. Walking straight still tours every room; turning at a junction lets you join another part of the circuit. Live perspective-correct portal previews, real-time multiplayer presence, player-created links, and federated handoffs connect the worlds.

## Clone & Run Locally

```bash
git clone https://github.com/ericrius1/portalverse.git
cd portalverse
pnpm install
pnpm dev
```

*(Planning to submit a room? You can clone directly like above — `pnpm submit` will automatically create your GitHub fork and open a Pull Request when you're ready! Or start with `gh repo fork ericrius1/portalverse --clone`.)*

The repo pins `pnpm@12.23.0` via `packageManager` in `package.json` (you can also run `npx pnpm@12.23.0 install` if your global `pnpm` is older). *(`npm run dev` also works once dependencies are installed.)*

- **Client (Vite + WebGPU):** `http://localhost:5173` (proxies `/ws` and `/api` to the multiplayer server)
- **Multiplayer Server (`ws`):** `http://localhost:3001`

## Export a walking loop

With `pnpm dev` running, open the [local walking export studio](http://localhost:5173/labs/walk-export.html). Preview a frame, jump to a portal crossing or the loop seam, and tune speed, camera smoothing, or head motion. **Main rotation** visits the active local rooms once in registry order, using forward doors through warp junctions. **Full catalog** adds archived rooms. The room selector also supports custom orders.

Click **Render video** to save a silent movie under `out/`. Choose up to 4K, 2× supersampling, and H.264, ProRes, or VP9. **Match scene at loop** blends into a replay of the opening approach. Existing output filenames get numbered copies.

For a CLI render, run `pnpm run export:walk`. The default is a Jungle Path and Relay loop at 1080p and 30 fps. **Copy CLI** reproduces your studio settings, or save **Copy JSON** to a file and pass `--config settings.json`. The CLI starts its own local Vite server and uses hardware WebGPU for capture. Use `--browser-executable` to choose a Chrome binary.

## Add Your Own Room (5-Minute Guide)

Anyone is welcome to contribute a room — by hand or with your favorite coding agent!

1. **Fork & clone** the repo and start the dev server (`pnpm dev`).
2. **Create `worlds/<your-room>/index.ts`** exporting `defineRoom(...)`:

   ```ts
   import * as THREE from 'three/webgpu';
   import { defineRoom } from '@portalverse/core/portal/defineRoom';

   export default defineRoom('my-room', {
     mount(ctx) {
       const geo = new THREE.IcosahedronGeometry(1);
       const mat = new THREE.MeshStandardMaterial({ color: '#38bdf8' });
       const mesh = new THREE.Mesh(geo, mat);
       mesh.position.y = 1.8;
       ctx.scene.add(mesh);

       ctx.onUpdate((dt) => {
         mesh.rotation.y += dt;
       });
       ctx.onDispose(() => {
         geo.dispose();
         mat.dispose();
       });
     },
   });
   ```

   Keep a walkable path between the entrance (`Z = +36.25`) and exit (`Z = -36.25`), level at `Y = 0` where it passes through each portal. Preview your room directly at `http://localhost:5173/?world=<your-room>`.

3. **Register your room in `registry.json`** by adding a `"kind": "local"` entry (with your GitHub handle as `owner`). Core tests discover rooms directly from `registry.json`, so you don't need to edit core test files.
4. **Keep loading smooth:** Rooms load while players walk through neighbors (~10 s sprinting, ~5 s boosting in flight) on the main thread. Break heavy setup into small slices with `await ctx.breathe()`, build static geometry/data once and reuse across mounts, and offload heavy pure math to Web Workers. See [Loading: about 10 seconds, in small pieces](./COLLAB.md#loading-about-10-seconds-in-small-pieces).
5. **Validate & ship live automatically:** Run `pnpm run build && pnpm test` (which checks room asset budgets, types, bundle, and tests), add a short note to [CHANGELOG.md](./CHANGELOG.md), commit your changes, and run:

   ```bash
   pnpm submit --wait
   ```

   `pnpm submit` automatically creates your GitHub fork if you don't have one yet, checks for merge conflicts, pushes a feature branch, and opens a Pull Request against `ericrius1/portalverse`. As soon as CI (`pnpm run build && pnpm test`) passes, GitHub Actions **automatically merges your PR into `main` and deploys it live to Railway** — even for first-time contributors! *(Use `pnpm submit --draft` to open a WIP PR without auto-merging; `.github/` workflow edits still require maintainer review.)*

See [COLLAB.md](./COLLAB.md#building-your-room) for the full room authoring contract, assets & budgets, falling/terrain APIs, and agent workflows.

## Community Rooms & Features

The default route contains **19 polished rooms plus 3 warp rooms** (22 unique locations). Archived rooms and comparison studies are excluded from the normal circuit; the registry flags `inRotation: false` and `comparisonOnly` control that selection.

| Room | Contributor | Description |
| --- | --- | --- |
| Coral Reef Walk | JP | A sea-floor path through coral, fish schools and drifting jellyfish. |
| Jungle Path | JP | A winding dirt path between layered leaf walls and peripheral yellow eyes. |
| apartment | JP | A Makiki apartment with local physics, a working kitchen, breakable windows and a playful Shiba. |
| Relay | JP | Ranks of rack cages over a black mirror floor, with orange glyphs chasing their LED rims. |
| Abyss | JP | Ancient floating stones over a chasm of fog and glowing spires. |
| Visage | JP | Colossal weathered faces, black mirrored eyes and crimson pools. |
| Palace Lagoon | Eric | The Palace of Fine Arts and lagoon, rendered with [weft](https://github.com/ericrius1/weft). |
| Laser Forcefield Arena | JP | A dark gallery of lasers, forcefields and floating prisms. |
| Alpine Snow Run | JP | A twilight snow promenade with lanterns and frosted firs. |
| Bioluminescent Redwood Grove | Eric | A nocturnal forest with auroras, glowing mushrooms and spores. |
| The Singing Dunes | Eric | Golden dunes, ruins, footprints and shared sandbending beneath a singing wind. |
| Ember Havens | Eric | A plaza with a firebender troupe, adapted from Seven Havens. |
| Honey in da Hood Ya Heard | simplesessions | A winding road through honey trees beneath a giant bee. |
| Sector 9 Rain Corner | douglascalhoun | A rainy Neo-Tokyo street with shops, inhabitants and interactive stories. |
| Frostfire Hollow | simplesessions | A lava cavern and horned fire monster, with switches that freeze the cave into slippery ice. |
| Starlight Dance Pavilion | Eric | A celestial dance stage with performers, spells and interactive props. |
| Resonance Hall | Eric | A vaulted hall where a pianist’s notes form visible wavefronts and a thermostat changes the acoustics. |
| Golden Cloud Observatory | Eric | A marble-and-brass bridge above clouds and beneath rotating armillary rings. |
| night-train | JP | Three moonlit saloon cars with window seats and working portals in the end doors. |

### Room map and looping rules

This diagram is a snapshot of the current 19-room route. New rooms join automatically; the runtime circuit has no fixed room count. Each colored junction below is **one physical warp room**, even though the straight-through circuit visits it twice. Arrows show the forward tour; every connection also has a reciprocal doorway for returning the other way. Diagram line angles are schematic: use the opposite-door pairs in the table below to determine what counts as straight.

```mermaid
flowchart LR
  jade(("Jade warp"))
  amber(("Amber warp"))
  violet(("Violet warp"))
  reef["Coral Reef Walk"]
  jungle["Jungle Path"]
  apartment["apartment"]
  relay["Relay"]
  abyss["Abyss"]
  visage["Visage"]
  palace["Palace Lagoon"]
  laser["Laser Forcefield Arena"]
  alpine["Alpine Snow Run"]
  grove["Redwood Grove"]
  observatory["Golden Cloud Observatory"]
  havens["Ember Havens"]
  honey["Honey in da Hood"]
  sector["Sector 9 Rain Corner"]
  frost["Frostfire Hollow"]
  pavilion["Starlight Pavilion"]
  hall["Resonance Hall"]
  dunes["Singing Dunes"]
  train["night-train"]

  reef --> jungle
  jungle --> jade
  jade --> apartment
  apartment --> relay
  relay --> abyss
  abyss --> jade
  jade --> visage
  visage --> palace
  palace --> amber
  amber --> laser
  laser --> alpine
  alpine --> grove
  grove --> amber
  amber --> dunes
  dunes --> havens
  havens --> honey
  honey --> violet
  violet --> sector
  sector --> frost
  frost --> pavilion
  pavilion --> violet
  violet --> hall
  hall --> observatory
  observatory --> train
  train --> reef

  classDef jadeRoom fill:#123d31,stroke:#70dfbd,color:#ffffff
  classDef amberRoom fill:#49351b,stroke:#efc276,color:#ffffff
  classDef violetRoom fill:#33234b,stroke:#bca1ef,color:#ffffff
  class jade jadeRoom
  class amber amberRoom
  class violet violetRoom
```

**Straight means leave through the door opposite the one you entered:** `entrance ↔ exit` or `west ↔ east`. In an ordinary room, continue from entrance to exit (or vice versa). In a warp room, the two straight paths are:

| Warp room | Entrance ↔ exit axis | West ↔ east axis |
| --- | --- | --- |
| Jade | Abyss ↔ Visage | Jungle Path ↔ apartment |
| Amber | Redwood Grove ↔ The Singing Dunes | Palace Lagoon ↔ Laser Forcefield Arena |
| Violet | Starlight Pavilion ↔ Resonance Hall | Honey in da Hood ↔ Sector 9 Rain Corner |

**Keep going straight:** starting at any doorway and repeatedly taking its opposite tours all 19 polished rooms, then returns through the doorway opposite your original departure. Each ordinary room is visited once and each warp room twice, through its two different axes: 25 room visits in a complete circuit, without adding duplicate rooms to the catalog.

**Turn left or right at a warp room:** you join a different point/direction on that same circuit. Continue straight after the turn and you eventually return to that warp room through the opposite of the door you chose. You may encounter the same warp room on its other axis along the way. Repeated additional turns can create shorter loops; visiting every room is guaranteed by continuing straight, not by arbitrary turns.

For example, from Coral Reef Walk, the forward tour is:

```text
Reef → Jungle → Jade (west→east) → apartment → Relay → Abyss
     → Jade (entrance→exit) → Visage → Palace → Amber (west→east)
     → Laser → Alpine → Redwood Grove → Amber (entrance→exit)
     → Singing Dunes → Ember Havens → Honey → Violet (west→east) → Sector 9
     → Frostfire → Starlight → Violet (entrance→exit) → Resonance Hall
     → Observatory → night-train → Reef
```

There are **no direct warp-to-warp links**. The normal room order is preserved while the junctions make it possible to change course. Add rooms anywhere in the registry, including between existing portal neighbors or at the end: the session rebuilds both directions of every connection. Each warp room declares a `warpJunction.sideAfter` anchor for its second visit, rather than hard-coding links on neighboring rooms. If an anchor is removed, a free gap is selected deterministically. [registry.json](./registry.json) defines the connections, [warpCircuit.ts](./packages/core/src/portal/warpCircuit.ts) generates reciprocal links, [routeNetwork.ts](./packages/core/src/portal/routeNetwork.ts) defines opposite doors and nearby rooms, and [warpRooms.test.ts](./packages/core/src/__tests__/warpRooms.test.ts) verifies the complete circuit from every doorway.

Preloading follows the actual connections **two portal hops** out, including branches at junctions. Moving a demanding room can therefore affect more than its immediate neighbors.

### Portal rendering and multiplayer

- **Seamless Circular Portals & 3rd-Person Traversal**:
  - Perspective-correct live portal windows at screen resolution, two rooms deep along the loop, so the portal at the far end of the next room is already live and stays steady as you walk through. Portals beyond that show snapshots.
  - A distance-compressed lens keeps distant doors small. Third-person crossings preserve character/camera offsets; an organic noise reveal grows from the existing portal opening to cover leftover old-room areas during an angled handoff, sharing the liquid warp and chromatic effect. Full-view crossings bypass the reveal.
- **Round Preload Gate**:
  - Preloads WebGPU, adjacent rooms, portal snapshots, and post-processing pipelines behind a circular click-to-enter curtain gate for stutter-free room transitions.
- **Direct Shareable Links & Real-Time Co-op (`M` / `P`)**:
  - Copy direct room deep links (`?world=<room-id>`), see who is in each room, click a friend to join them, or spawn new local/federated portals (`P`).

### Controls

- **Look (FPS + Pointer Lock):** Click the 3D scene to lock your mouse and look around (`Esc` unlocks cursor for menus)
- **Move / Steer in Flight:** `WASD` or Arrow keys
- **Sprint / Flight Boost:** Hold `Shift` (sprint on foot, smooth boost in flight)
- **Jump & Fly:** `Space` to jump (hold for higher); press `Space` again while in the air to take off into flight
- **Rise / Descend & Land:** `Q` (or `Space`) rises up while flying; hold `E` to descend and land onto the ground
- **Enter Portal:** Walk or fly straight through any circular portal (or press `E` nearby on foot)
- **Toggle 1st / 3rd Person Camera:** `V` (defaults to 1st-person FPS)
- **Toggle Walking Physics:** `G` switches between **Classic** (default) and **Platformer** (momentum, faster falls, jump height follows how long you hold `Space`); your browser remembers the choice
- **Controls & Interactive Tutorial:** `H` or `?` (or choose **Interactive Tutorial** on the loading gate)
- **Debug — Warp zones:** tick the checkbox in the controls bar to see each portal's warp zone
- **Spawn Live Portal:** `P`
- **Rooms & Direct Share Links:** `M`

## Project Layout

```text
portalverse/
├── app/                     # Client entrypoint, loading gate & glassmorphic HUD
├── packages/
│   ├── core/
│   │   ├── src/types.ts     # Shared WorldModule, Portal & Net contracts
│   │   ├── src/engine/      # WebGPU WorldEngine, room crossings, PortalPreviews, PortalRipplePass, AvatarController
│   │   ├── src/shaders/     # Three.js WebGPU TSL portal shaders
│   │   ├── src/net/         # MultiplayerClient (WebSocket + auto-reconnect + offline mode)
│   │   ├── src/portal/      # defineRoom, roomLayout, WorldRegistry & federated URL handoff
│   │   └── src/rooms/       # kit.ts: model loading, grounding & cleanup helpers for rooms
│   └── server/              # Authoritative WebSocket room, presence & dynamic portal server
├── worlds/                  # One folder per community room — add yours here!
│   ├── <your-room>/         # Your contributed room (index.ts + local assets)
│   └── ...                  # 19 polished rooms + 3 warp junctions in the default route
├── registry.json            # World catalog, loop order & spawn manifest
├── COLLAB.md                # Full contributor & room authoring guide
├── AGENTS.md                # Coding agent conventions & deploy checklist
└── CHANGELOG.md             # Feature history & design decisions
```

## Scripts

```bash
pnpm dev         # Run multiplayer server + Vite client together
pnpm check:rooms # Check room folders, side links, and asset sizes
pnpm typecheck   # Strict TypeScript check
pnpm test        # Run Vitest suite (server, protocol, handoff, registry, portals, room crossings)
pnpm build       # Production build (check:rooms + typecheck + vite build)
pnpm submit      # Auto-fork (if needed), push a feature branch, and open an auto-merging PR (add --wait to watch it land)
```

See [COLLAB.md](./COLLAB.md) for the full contributor guide, [AGENTS.md](./AGENTS.md) for agent/maintainer conventions, and [CHANGELOG.md](./CHANGELOG.md) for recent changes and engineering decisions.
