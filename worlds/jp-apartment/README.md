# apartment

A Makiki apartment at dusk, with a Shiba and household objects that can be picked up, thrown or placed.

- Click/tap a loose object to pick it up. Left-click/tap throws; right-click places on the aimed reachable surface or drops in open space. Touch players use **Drop / place**, then tap a surface. The translucent object shows its placement; unsupported objects still fall.
- Click/tap the fridge door, sink or stove to toggle it. An aimed fridge also accepts **E** while not flying. Items on the stove take pickup priority over its switch.
- The ball bounces off glass; a hard bone or ceramic impact breaks it. Soft objects do not. Steak cooks and then burns on a hot burner; burnt steak no longer interests the dog.
- Walk through the portals. The apartment hides E/tap portal-entry prompts, including player-created portals. Other rooms keep their normal portal controls.

## Multiplayer and visits

Players still share presence, avatars and chat. The apartment's props, toys, glass, kitchen, water and dog are **local to each player**. This room does not publish or subscribe to room events.

Departure restores the same mounted room to its initial state, preserving its live portal view and precompiled effects. This follows the engine's existing activation boundary, including a chase camera crossing before the player's feet. Merely viewing the room through a portal does not start a visit. Genuine eviction frees its physics world and render resources; a later mount starts fresh.

Rapier loads only with this room. Glass fragments use a separate decorative effect simulation. Developer lighting controls are omitted from production, and production lighting ignores saved development tuning.

See [asset credits](CREDITS.md) and the [port validation record](../../docs/apartment-port-validation.md).
