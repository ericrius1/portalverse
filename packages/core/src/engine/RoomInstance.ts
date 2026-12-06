import { sessionCatalog } from '../portal/sessionCatalog';
import { routeGates, threshold, SIDE_PORTALS } from '../portal/roomLayout';
import * as THREE from 'three/webgpu';
import type { FallSettings, RoomCollider, WalkBounds, PlatformCollider, PlayerView, PortalDefinition, PortalVisualHandle, SpawnPoint, TerrainHeight, WorldManifest, WorldModule } from '../types';
import { createArchwayPortal } from './PortalMesh';
import { breathe } from './breathe';
import { GpuLayerCompositor, rendererDevice } from './gpuLayers';
import { roomEvents } from '../net/roomEvents';

const noEntry = (): void => {};

/**
 * One mount of a room. The active room and every preview own independent state.
 * A room can switch between active and preview many times: the engine keeps the
 * room you just left mounted as a preview so turning back is instant.
 */
export class RoomInstance {
  readonly scene = new THREE.Scene();
  readonly portals: PortalVisualHandle[] = [];
  readonly platforms: PlatformCollider[] = [];
  readonly precompileObjects: THREE.Object3D[] = [];
  terrainHeight: TerrainHeight | null = null;
  /** Set when the room lets players fall; null keeps a floor everywhere. */
  falling: FallSettings | null = null;
  /** Walls and columns, when the room has any. */
  collider: RoomCollider | null = null;
  /** How far the player can wander; null keeps the engine's default. */
  walkBounds: WalkBounds | null = null;
  /** True when the room opted out of automatic entrance/exit route portals. */
  routeGatesDisabled = false;
  portalEntryMode: 'prompt' | 'walk-through' = 'prompt';
  private readonly interactions: Array<() => boolean> = [];
  private active = false;
  private player: PlayerView | null = null;
  private enter: (portal: PortalDefinition) => void = noEntry;
  private readonly activation: Array<() => void | (() => void)> = [];
  private activeCleanups: Array<() => void> = [];
  private spawnOverride?: SpawnPoint;
  private portalReveal?: { initialScale: number; duration: number };
  private revealElapsed = 0;
  private revealArrival?: string;
  private readonly routeGateSpawns = new Map<'entrance' | 'exit', SpawnPoint>();
  private readonly routeGateAnchors = new Map<'entrance' | 'exit', SpawnPoint>();
  private readonly updates: Array<(dt: number, elapsed: number) => void> = [];
  private readonly layers: GpuLayerCompositor[] = [];
  /** The room's clock as its last update saw it, for GPU layers. */
  private clock = { time: 0, dt: 0, mode: 'preview' as 'active' | 'preview' };
  private readonly cleanups: Array<() => void> = [];

  private constructor(readonly module: WorldModule) {}

  static async mount(module: WorldModule, renderer: THREE.WebGPURenderer, catalog: readonly WorldManifest[] = sessionCatalog.worlds): Promise<RoomInstance> {
    const room = new RoomInstance(module);
    const register = (handle: PortalVisualHandle) => {
      room.scene.add(handle.group);
      room.portals.push(handle);
      return handle;
    };
    const slots = module.manifest.customPortalSlots ?? 0;
    const links = module.manifest.portals ?? [];
    if (!Number.isInteger(slots) || slots < 0 || slots + links.length > SIDE_PORTALS) {
      throw new Error(`${module.manifest.id} exceeds the five side-portal slots`);
    }
    const registerCustom = (handle: PortalVisualHandle) => {
      if (['entrance', 'exit'].includes(handle.portal.id) || room.portals.some(p => p.portal.id === handle.portal.id)) {
        handle.dispose?.();
        throw new Error(`Duplicate or reserved portal ID "${handle.portal.id}" in ${module.manifest.id}`);
      }
      if (room.portals.length >= slots) {
        handle.dispose?.();
        throw new Error(`Declare customPortalSlots for ${module.manifest.id} before adding this portal`);
      }
      return register(handle);
    };
    const routeGateBuilders = new Map<'entrance' | 'exit', (gate: PortalDefinition) => PortalVisualHandle>();
    const device = rendererDevice(renderer);
    const gpu = device ? { device } : null;
    try {
      await module.mount({
        scene: room.scene,
        renderer,
        gpu,
        addGpuLayer: layer => {
          if (!device) return false;
          const compositor = new GpuLayerCompositor(device, layer, room.clock, room.layers.length);
          room.layers.push(compositor);
          room.scene.add(compositor.mesh);
          return true;
        },
        get mode() { return room.active ? 'active' : 'preview'; },
        get player() { return room.player; },
        onActivate: fn => room.activation.push(fn),
        setPortalEntryMode: mode => { room.portalEntryMode = mode; },
        onInteract: fn => room.interactions.push(fn),
        enterPortal: portal => room.enter(portal),
        addPortal: portal => registerCustom(createArchwayPortal(portal, { passage: true })),
        registerCustomPortal: registerCustom,
        customizeRouteGate: (end, build) => { routeGateBuilders.set(end, build); },
        disableRouteGates: () => { room.routeGatesDisabled = true; },
        setPortalReveal: settings => { room.portalReveal = { ...settings }; },
        addPlatform: bounds => room.platforms.push(bounds),
        setTerrainHeight: fn => { room.terrainHeight = fn; },
        allowFalling: (settings = {}) => { room.falling = { ...settings }; },
        setCollider: collider => { room.collider = collider; },
        setWalkBounds: bounds => { room.walkBounds = { ...bounds }; },
        breathe,
        precompile: object => room.precompileObjects.push(object),
        configureSpawn: spawn => { room.spawnOverride = spawn; },
        sendRoomEvent: data => roomEvents.send(module.manifest.id, data),
        onRoomEvent: fn => { room.cleanups.push(roomEvents.on(module.manifest.id, fn)); },
        onUpdate: fn => room.updates.push(fn),
        onDispose: fn => room.cleanups.push(fn),
      });
      for (const link of links) register(createArchwayPortal(link, { passage: true }));
      if (!room.routeGatesDisabled) {
        for (const gate of routeGates(module.manifest.id, catalog)) {
          const end = gate.id as 'entrance' | 'exit';
          const custom = routeGateBuilders.get(end);
          if (custom) {
            const handle = custom(gate);
            handle.aperture.userData.portalId = gate.id;
            handle.aperture.userData.routeGate = true;
            if (handle.aperture.userData.oneWay === undefined) handle.aperture.userData.oneWay = true;
            if (handle.useFullOrientation) handle.aperture.userData.useFullOrientation = true;
            if (handle.arrivalSpawn) room.routeGateSpawns.set(end, handle.arrivalSpawn);
            // Moving doorways update their room-space pose each frame. Keep the preview
            // anchor live even when the safe landing is fixed inside the room.
            room.routeGateAnchors.set(end, handle.useFullOrientation && handle.arrivalSpawn
              ? handle.arrivalSpawn
              : {
                  get position() { return handle.portal.position; },
                  get yaw() { return (handle.portal.yaw ?? 0) + Math.PI; },
                  pitch: 0,
                });
            register(handle);
          } else {
            register(createArchwayPortal(gate, { passage: true, routeGate: true }));
          }
        }
      }
      if (room.portalReveal) for (const portal of room.portals) portal.setRevealScale?.(room.portalReveal.initialScale);
      return room;
    } catch (error) {
      room.dispose();
      throw error;
    }
  }

  get isActive(): boolean {
    return this.active;
  }

  /** Make this the room the player is in and start its player-only behavior. */
  activate(enter: (portal: PortalDefinition) => void, player: PlayerView | null = null, arrivalPortalId?: string, mode: 'play' | 'capture' = 'play'): void {
    this.enter = enter;
    this.player = player;
    if (this.active) return;
    this.active = true;
    this.clock.mode = 'active';
    if (this.portalReveal) {
      this.revealElapsed = 0;
      this.revealArrival = arrivalPortalId;
      for (const portal of this.portals) portal.setRevealScale?.(portal.portal.id === arrivalPortalId ? 1 : this.portalReveal.initialScale);
    }
    // A silent capture needs the active scene, player pose and simulation updates.
    // Player-only callbacks can start real-time audio or attach controls to the studio.
    if (mode === 'capture') return;
    for (const fn of this.activation) {
      try {
        const cleanup = fn();
        if (typeof cleanup === 'function') this.activeCleanups.push(cleanup);
      } catch (error) {
        console.warn('Room activation failed', error);
      }
    }
  }

  /** Return to preview mode: stop player-only behavior but keep the scene mounted. */
  deactivate(): void {
    if (!this.active) return;
    this.active = false;
    this.clock.mode = 'preview';
    // The incoming window belongs to the neighboring room and stays full-size.
    // Doors seen inside this inactive room must already be small before entry.
    if (this.portalReveal) for (const portal of this.portals) portal.setRevealScale?.(this.portalReveal.initialScale);
    this.player = null;
    this.enter = noEntry;
    const cleanups = this.activeCleanups.reverse();
    this.activeCleanups = [];
    for (const fn of cleanups) {
      try { fn(); } catch (error) { console.warn('Room deactivation failed', error); }
    }
  }

  interact(): boolean {
    if (!this.active || !this.player?.inputEnabled || this.player.flying) return false;
    return this.interactions.some(fn => fn());
  }

  spawn(id?: string): SpawnPoint {
    if (id === 'entrance' || id === 'exit') return this.routeGateSpawns.get(id) ?? threshold(id, 0.5);
    const spawns = this.module.manifest.spawns;
    return (id && id !== 'default' ? spawns[id] : undefined) ?? this.spawnOverride ?? spawns.default;
  }

  /** Previews and continuous crossings meet the exact plane of a route gate. */
  portalAnchor(id?: string): SpawnPoint {
    return id === 'entrance' || id === 'exit' ? this.routeGateAnchors.get(id) ?? threshold(id) : this.spawn(id);
  }

  update(dt: number, elapsed: number): void {
    this.clock.time = elapsed;
    this.clock.dt = dt;
    if (this.active && this.portalReveal && this.revealElapsed < this.portalReveal.duration) {
      this.revealElapsed = Math.min(this.portalReveal.duration, this.revealElapsed + Math.max(0, dt));
      const t = this.revealElapsed / this.portalReveal.duration;
      const scale = this.portalReveal.initialScale + (1 - this.portalReveal.initialScale) * t * t * (3 - 2 * t);
      for (const portal of this.portals) if (portal.portal.id !== this.revealArrival) portal.setRevealScale?.(scale);
    }
    for (const fn of this.updates) fn(dt, elapsed);
  }

  dispose(): void {
    this.deactivate();
    for (const fn of this.cleanups) {
      try { fn(); } catch (error) { console.warn('Room cleanup failed', error); }
    }
    for (const portal of this.portals) portal.dispose?.();
    for (const layer of this.layers) layer.dispose();
    this.layers.length = 0;
    this.precompileObjects.length = 0;
    this.interactions.length = 0;
    this.scene.clear();
  }
}
