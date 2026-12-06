# apartment

- The 20 GLB furnishings in `assets/interior/` come from Quaternius’s Ultimate House Interior Pack (CC0), supplied with this project. The room fits them to household dimensions and recolors their materials at mount.
- The animated `shiba.glb` comes from JP’s original apartment. Its rig and clip names match Quaternius’s Ultimate Animated Animal Pack (CC0).
- The reflection environment is *Modern Buildings Night* by Poly Haven (CC0).
- The *Side A* record print, Koʻolau ridgeline print, kilim, oak, walnut and celadon textures were created for this room. The Honolulu window panorama was made with the built-in ImageGen tool as an interpretation of Makiki at dusk.
- The directional light volume and floor receiver were baked by tracing visibility through the fitted apartment mesh. The vanity uses a view-dependent reflection captured inside the finished bathroom.

## Window panorama prompt

> A wide panoramic color photograph looking over Honolulu's Makiki neighborhood at dusk from an upper-floor apartment. Koʻolau ridges and small rain clouds above layers of lived-in concrete walk-ups, mid-rise lanais, rooftops, palms and a few distant towers. Peach afterglow fades to dusty blue, the first amber windows are lit. A quiet, natural photographic exposure. Level horizon near mid-height. Edge-to-edge view for a game window backdrop, no foreground window frame, interiors, lettering or people. Very wide landscape composition.

## Interactive toys

- **Bone by Poly by Google [CC-BY] via Poly Pizza** — [original model and attribution](https://poly.pizza/m/fNEj4sHr1zk). Supplied GLB in `assets/toys/bone.glb`, resized and reoriented for the apartment. Attribution is also accessible through the **?** button at the bottom-right of the loading screen.
- **Steak by Quaternius (CC0) via Poly Pizza** — [original model](https://poly.pizza/m/abCzZiCgB0). Supplied GLB in `assets/toys/steak.glb`, resized for the refrigerator.

## Refrigerator foods

- **Ketchup Bottle by Quaternius (CC0)**, supplied via [Poly Pizza](https://poly.pizza/m/7jYoKP9lKw), in `assets/food/ketchup.glb`.
- **Carton by Kenney (CC0)**, supplied via [Poly Pizza](https://poly.pizza/m/T2QjC2ZQya), in `assets/food/carton.glb`.
- **Chinese by Kenney (CC0)**, supplied via [Poly Pizza](https://poly.pizza/m/pWQYCoLbVL), in `assets/food/chinese.glb`.
- Models retain their supplied colors and proportions, resized for refrigerator shelves. Steam and smoke adapt this project's Abyss noise-ribbon shader to a small rising plume.

## Artwork lettering removal

The built-in ImageGen tool edited the original room-created artwork to remove its lettering. The results replace `assets/finishes/side-a.webp` (864 × 1024) and `assets/finishes/ridgeline.webp` (1024 × 520); PNG results were resized and encoded as WebP for the room.

Living-room edit prompt:

> Edit target: the attached portrait artwork texture. Remove EVERY letter, word, numeral and typographic mark: the top STEREOPHONIC label, upper right RPM label, large Side A title, EVENING SESSIONS, MAKIKI / HI, LOCAL PRESSING and HIGH FIDELITY and the dot between them. Fill removed lettering seamlessly with the same warm textured cream paper. Preserve the abstract orange disc, green background, interwoven concentric orange and cream arcs, their exact shapes and positions, paper grain, margins, colors, and thin horizontal rules unchanged. Keep the same portrait composition and aspect ratio. Flat artwork only, no frame, no scene, no new lettering or watermarks. This is a surgical text removal, not a redesign.

Bedroom edit prompt:

> Edit target: the attached wide landscape artwork texture. Remove the entire bottom caption KO'OLAU / RIDGELINE STUDY and every textual mark. Fill the erased caption seamlessly with the identical warm cream paper texture. Preserve exactly the flat layers of green mountain ridges, orange sun, tan sky, their shapes, locations, palette, subtle paper grain and borders. Keep the same wide aspect ratio and composition. Flat artwork only; no frame, scene, new text or watermark. Surgical lettering removal only.
