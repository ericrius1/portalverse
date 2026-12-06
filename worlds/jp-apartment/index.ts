/// <reference types="vite/client" />
import * as THREE from 'three/webgpu';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { defineRoom } from '@portalverse/core/portal/defineRoom';
import { disposeObject, loadGLB } from '@portalverse/core/rooms/kit';
import { observeLighting } from './lighting';
import { welcomeShiba } from './shiba';
import { mountFetchToys } from './ball';
import { mountWindows } from './windows';
import { mountFridge } from './fridge';
import { mountSink } from './sink';
import { mountFridgeContents } from './fridgeContents';
import { mountStove } from './stove';
import { Studio, loadTogether } from './studio';
import { textiles } from './textiles';
import { lightField } from './lightField';
import { makeFinishes } from './finishes';
import { shell, kitchen, listeningRoom, privateRooms } from './interior';
import { apartmentDoor } from './doors';
import { apartmentExterior } from './exterior';
import { apartmentCutaway } from './cutaway';
import { CEILING, ROOM_END_Z, HALF_WIDTH } from './navigation';
import shibaUrl from './assets/shiba.glb?url';
import cityUrl from './assets/modern_buildings_night_1k.hdr?url';

const furniture = import.meta.glob<string>('./assets/interior/*.glb', { query: '?url', import: 'default', eager: true });
const palette: Record<string, string> = {
  DarkRed: '#9d513d',
  Red: '#c8805e',
  Couch_BeigeDark: '#858d76',
  Couch_Beige: '#a8ab8c',
  Wood: '#936c4d',
  White: '#eee6d4',
  Grey: '#919487',
  Black: '#43483d',
  Metal: '#9b936e',
  LightMetal: '#b0aa96',
  DarkMetal: '#62675d',
  Glass: '#303b38',
  Kitchen: '#83927f',
  KitchenTop: '#ded2b4',
  Plant_Green: '#607b4e',
  DarkGreen: '#546f4f',
  LightOrange: '#c59563',
  Brown: '#654a32',
};

export default defineRoom('jp-apartment', {
  async mount(ctx) {
    // Activation cleanups run in reverse order. Register first so input and held
    // object cleanup finishes before restoring this still-mounted preview.
    let resetVisit = () => {};
    ctx.onActivate(() => () => resetVisit());
    const root = new THREE.Group(),
      s = new Studio(root);
    root.name = 'apartment';
    ctx.setPortalEntryMode?.('walk-through');
    ctx.scene.add(root);
    ctx.onDispose(() => {
      s.dispose();
      ctx.scene.remove(root);
    });
    const [f, env, shiba] = await loadTogether([
      makeFinishes(s),
      new HDRLoader().loadAsync(cityUrl).then((map) => s.texture(map)),
      loadGLB(shibaUrl).then((gltf) => {
        ctx.onDispose(() => disposeObject(gltf.scene));
        return gltf;
      }),
      loadTogether(
        Object.entries(furniture).map(async ([path, url]) => {
          const gltf = await loadGLB(url),
            name = path.split('/').pop()!.replace('.glb', '');
          ctx.onDispose(() => disposeObject(gltf.scene));
          gltf.scene.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            const mat = obj.material as THREE.MeshStandardMaterial;
            const key = mat.name.replace(/\.\d+$/, '');
            const color =
              name === 'bed' && key === 'Red' ? '#859380' : name === 'bed' && key === 'DarkRed' ? '#637263' : palette[key];
            if (color) mat.color.set(color);
            mat.roughness = key.includes('Metal') ? 0.4 : 0.8;
            mat.metalness = key.includes('Metal') ? 0.45 : 0;
          });
          s.register(name, gltf.scene);
        }),
      ),
    ]);
    env.mapping = THREE.EquirectangularReflectionMapping;
    ctx.scene.environment = env;
    ctx.scene.background = new THREE.Color('#909ca4');
    const exterior = new THREE.Mesh(s.geometry(new THREE.CylinderGeometry(56, 56, 62, 96, 1, true)), f.sky);
    exterior.name = 'Makiki at dusk';
    exterior.position.y = -5.8;
    exterior.rotation.y = 0.48;
    root.add(exterior);
    const fill = new THREE.HemisphereLight('#ffedda', '#b2a18b', 1);
    root.add(fill);
    const windowLight = new THREE.DirectionalLight('#ffddba', 0.55);
    windowLight.position.set(-7, 9, 3);
    root.add(windowLight);
    await ctx.breathe();
    shell(s, f);
    await ctx.breathe();
    const turntable = listeningRoom(s, f);
    await ctx.breathe();
    const kitchenFixture = kitchen(s, f);
    await ctx.breathe();
    privateRooms(s, f);
    textiles(s);
    s.flush();
    await lightField(s, f.floorLight);
    // Exterior timber uses outdoor lighting, outside the interior's baked field.
    apartmentExterior(s);
    apartmentCutaway(s, f);
    ctx.addPlatform({ minX: -HALF_WIDTH, maxX: HALF_WIDTH, minZ: -ROOM_END_Z - 0.25, maxZ: ROOM_END_Z + 0.25, topY: 0 });
    ctx.setWalkBounds({
      minX: -HALF_WIDTH + 0.1,
      maxX: HALF_WIDTH - 0.1,
      minZ: -ROOM_END_Z - 0.2,
      maxZ: ROOM_END_Z + 0.2,
      maxY: CEILING - 1.85,
    });
    ctx.setCollider(s.nav);
    ctx.customizeRouteGate?.('entrance', (gate) => apartmentDoor(gate, 1));
    ctx.customizeRouteGate?.('exit', (gate) => apartmentDoor(gate, -1));
    await ctx.breathe();
    const windows = mountWindows(ctx, s);
    const fridge = mountFridge(ctx, s);
    const sink = mountSink(ctx, s, kitchenFixture.sink, kitchenFixture.sinkCollider);
    await mountFridgeContents(ctx, s);
    const stove = await mountStove(ctx, s, kitchenFixture.range, kitchenFixture.rangeCollider);
    const inventory = await mountFetchToys(ctx, s, windows, fridge, [fridge.interaction, sink.interaction, stove.interaction]);
    const { toys, water } = inventory;
    stove.bind(toys.find(toy => toy.ball.kind === 'steak')!);
    const dog = welcomeShiba(ctx, root, shiba, s.nav, s.dogShadow(), toys, water);
    resetVisit = () => {
      windows.reset(); fridge.reset(); sink.reset(); inventory.reset(); stove.reset(); dog.reset();
      root.updateMatrixWorld(true);
    };
    ctx.onUpdate((_, time) => {
      turntable.rotation.y = (-time * (33 + 1 / 3) * Math.PI) / 30;
    });
    if (import.meta.env.DEV) {
      const { mountLightingControls } = await import('./lightingControls');
      ctx.onActivate(mountLightingControls);
    }
    ctx.onDispose(
      observeLighting((settings) => {
        f.sky.color.setScalar(settings.city);
        ctx.scene.environmentIntensity = settings.environment;
        fill.intensity = settings.fill;
        windowLight.intensity = settings.fill * 0.42;
        for (const { light, watts } of s.bulbs) light.intensity = watts * settings.lamps;
        f.shade.color.setScalar(0.72 + 0.42 * settings.lamps);
        f.glow.color.setRGB(1.72, 0.99, 0.55).multiplyScalar(0.4 + settings.lamps);
      }),
    );
    ctx.onDispose(() => {
      ctx.scene.environment = null;
      ctx.scene.background = null;
    });
  },
});
