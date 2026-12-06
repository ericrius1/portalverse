# apartment port validation

Ported from `jpwhitaker/jp-portals` through `5fb8924`, onto Portalverse's merged foundation at `ef92a0d`. The source checkout's additional book fixes are outside this apartment update. Internal room ID remains `jp-apartment`; display name is `apartment`.

## Automated checks

- 1079 tests in 107 files pass, including the apartment's Rapier, glass, pickup/placement, kitchen, dog and reset regressions. Added upstream route/compact-capture, room-action ownership, lighting-production-default and instance-isolation coverage.
- `pnpm run build` passes application TypeScript, room/asset budgets, production controls guards and Vite output. Apartment assets are 5.210 MiB; the apartment's added production payload is approximately 8.14 MiB, including physics, under the 12 MiB budget.
- `pnpm run test:walk-cli` passes. `git diff --check` passes.
- Full `pnpm run typecheck` reaches the existing Remotion error, `remotion/Root.tsx:9` TS7031 (`props` implicitly `any`). This was reproduced on the original foundation revision before this port. No Remotion source or dependency was changed; the application TypeScript check passes.
- Only the apartment production chunk references the Rapier WASM. The production bundle contains neither the lighting panel nor its development storage key. Existing server responses use `application/wasm` and immutable caching, with gzip/Brotli negotiation: 3,082,103 bytes raw, 1,175,669 gzip, 852,125 Brotli.

## Browser verification

Headless Chrome on Apple Metal, two independent browser contexts connected to an isolated local multiplayer server:

- Both clients saw the other's remote avatar. A's throws, broken pane, running tap, spilled water, cooked/burnt steak and visit reset left B's environment unchanged. Neither client sent apartment room events; no apartment event subscription was registered. Each instance had 89 household props plus three fetch toys.
- Actual pointer gestures picked up/threw the ball, toggled the sink/stove, picked steak off the hot burner, operated the fridge from a chase-camera pose, and placed a book with right-click.
- Fridge E ownership respected repeat, modifier, text-entry, input-lock and flight exclusions. Classic and platformer walking moved normally; flight inside the room respected its 1.23 m feet-height ceiling.
- Actual engine handoff to Relay and back retained the same apartment and warmup objects. A distant jump to Night Train disposed its physics world and scene; returning mounted a fresh apartment with one HUD and zero apartment event sends/subscriptions.
- Reset restored glass, closed fridge, raw/stored steak and full water in the same room instance, retaining the same five precompile groups and one set of HUD elements. One desktop reset took about 6.2 ms; this is not an iPad timing result.
- Rooms, Characters, Link, Controls, focused chat and paused Cosmic Meta View hid the apartment HUD immediately. Credits and fixture/place controls cleared the existing actions at 390×844, 844×390 and 834×1194 CSS-pixel viewports.
- Real WebGL2 fallback mounted the apartment and rendered glass shards, water and smoke with GL error 0. Hardware WebGPU capture crossed the compact apartment exit into Relay using `WalkSession` in strict capture mode, without gameplay HUD elements. No JavaScript or GPU validation errors occurred in that standalone backend/capture check.

Development tools used temporary servers and browser contexts, closed after testing. Browser runs emitted normal pre-gesture audio warnings and the existing missing `/favicon.ico` 404; gameplay assertions passed. Full-app checks are distinct from the standalone backend check's clean console.

## Release review and correction

Gemini Neon independently reviewed `4e862ed` at extra-high effort and reran the full tests, build, serving, WebGPU/WebGL2 and UI lifecycle checks. It found no production or multiplayer blocker, but denied that revision because the development lighting sliders inherited the non-interactive room HUD's pointer behavior.

The correction explicitly marks the lighting panel interactive while preserving shared HUD input locks and click-through space beside its collapsed toggle. A fresh Chrome run verified real drags on all four sliders, no canvas pointer events or pointer lock, reset values, scrolling in a short viewport, modal lock/unlock, and click-through collapsed space. The 1079-test suite and production build passed again; production output still excludes lighting controls and their saved-settings key. This correction was verified by the implementing agent, not a second Neon review.

## Remaining non-blocking acceptance limits

Real iPad Safari, cold driver-cache first-use timings, mobile preload/reset timing, long repeated eviction/memory traces and visual review of every furnishing remain unverified in this port. Emulated touch viewports do not substitute for device testing. The previous source implementation's evidence is not presented as a new upstream hardware run. Neon also noted possible tight spacing between two hints on narrow phones and redundant keyboard guards; neither was classified as a merge blocker.

The upstream Railway deployment credential issue is outside this PR. No workflow, networking protocol, global flight policy, other room gameplay or production deployment was changed.
