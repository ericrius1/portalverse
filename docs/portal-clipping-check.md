# Portal clipping GPU regression

The Node/Vitest suite does not execute `portalClipping.browser.ts`. Run this check on a development page with a working renderer before releasing the clipping change.

In the browser's developer console, create isolated renderers for both backends so the check does not change the active game's render target:

```js
const { verifyPortalClippingBackends } = await import('/packages/core/src/__tests__/portalClipping.browser.ts');
console.table(await verifyPortalClippingBackends());
```

If a backend is unavailable, record that explicitly rather than counting a fallback as coverage of both backends. A passing run compares 120 views per backend with no more than four differing edge pixels per view. It checks distances through the near plane, both sides of the aperture, grazing angles, a foreground blocker, and both linear and exponential fog. The reference uses normal hardware clipping with a much smaller near plane.

Also walk alongside and through a live organic portal, including nested views, and confirm the warp effect and crossing behavior remain unchanged. Capture/export should retain its existing camera and renderer setup.
