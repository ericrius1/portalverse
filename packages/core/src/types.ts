import type { SkinAppearance } from './characters/appearance';
import type * as THREE from 'three/webgpu';

export type Vec3Tuple = [number, number, number];

export interface SpawnPoint {
  position: Vec3Tuple;
  /** Facing angle in radians around the Y axis (0 = facing -Z). */
  yaw: number;
  /** Optional initial camera pitch in radians (negative looks down). */
  pitch?: number;
  /** Whether the player starts in 3D flight mode at this spawn. */
  flying?: boolean;
}

export interface PortalDefinition {
  /** Optional opening treatment; defaults to the framed circular archway. */
  visualStyle?: 'organic';
  id: string;
  label: string;
  subtitle?: string;
  position: Vec3Tuple;
  /** Rotation around Y axis in radians. */
  yaw?: number;
  /** Destination world ID within this repo (or remote world ID if remoteUrl is set). */
  targetWorldId: string;
  /** Destination spawn key in the target world's manifest. */
  targetSpawnId?: string;
  /** Optional external URL for true federated cross-server portals. */
  remoteUrl?: string;
  /** Primary vortex/magic color hex string (e.g. "#22d3ee"). */
  colorA?: string;
  /** Secondary vortex/magic color hex string (e.g. "#a855f7"). */
  colorB?: string;
  /** Optional trigger radius in meters (defaults to 2.6). */
  triggerRadius?: number;
  /** Optional ID of the player who dynamically spawned this portal. */
  createdBy?: string;
  /**
   * Only enter from the front (+Z) face, like the route gates. Walking through
   * from behind passes harmlessly through the ring. Local to this client.
   */
  oneWay?: boolean;
}

export interface WorldManifest {
  id: string;
  name: string;
  owner?: string;
  author: string;
  description: string;
  accentColor: string;
  kind: 'local' | 'remote';
  /** Set false to retain a room in the catalog without including it in the normal play rotation. */
  inRotation?: boolean;
  /** Archived study available through an explicit comparison tour, outside the normal loop. */
  comparisonOnly?: boolean;
  remoteUrl?: string;
  /** Allow toggling 3D free-flight in this world (default true). */
  allowFlight?: boolean;
  spawns: Record<string, SpawnPoint>;
  /** Side portals placed by the room builder (reserved across all variants). */
  customPortalSlots?: number;
  portals?: PortalDefinition[];
  /** Insert a second visit to this junction after an ordinary room in the active circuit. */
  warpJunction?: { sideAfter: string };
  /** Resolved route endpoints; unlisted ends keep the catalog-order promenade. */
  routeLinks?: Partial<Record<'entrance' | 'exit', Pick<PortalDefinition, 'targetWorldId' | 'targetSpawnId'>>>;
}

export interface RegistryFile {
  version: number;
  defaultWorldId: string;
  worlds: WorldManifest[];
}

export type BubblePresetId =
  | 'glass'
  | 'comic'
  | 'thought'
  | 'cyber'
  | 'shout'
  | 'pixel'
  | 'parchment'
  | 'aurora';

export type BubbleTailStyle = 'curved' | 'sharp' | 'dots' | 'none';
export type BubbleFontStyle = 'sans' | 'comic' | 'mono' | 'serif';
export type BubbleEffect = 'none' | 'glow' | 'shimmer' | 'sparkle' | 'pulse';

export interface SpeechBubbleStyle {
  preset: BubblePresetId;
  /** Primary bubble fill hex color (#rrggbb). */
  bgColor: string;
  /** Border / accent hex color (#rrggbb). */
  accentColor: string;
  /** Text hex color (#rrggbb). */
  textColor: string;
  /** Speech bubble pointer tail style. */
  tail: BubbleTailStyle;
  /** Typography family. */
  font: BubbleFontStyle;
  /** Visual aura / animation effect. */
  effect: BubbleEffect;
  /** Optional short flair badge / emoji (up to 4 chars). */
  badge?: string;
}

export type RtcSignalPayload =
  | { kind: 'offer'; sdp: string }
  | { kind: 'answer'; sdp: string }
  | {
      kind: 'ice';
      candidate: string;
      sdpMid?: string | null;
      sdpMLineIndex?: number | null;
      usernameFragment?: string | null;
    };

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  worldId: string;
  text: string;
  bubbleStyle: SpeechBubbleStyle;
  sentAt: number;
  transport: 'webrtc' | 'ws-fallback' | 'local';
}

export interface PlayerIdentity extends Partial<SkinAppearance> {
  id: string;
  name: string;
  color: string;
  characterId?: string;
  bubbleStyle?: SpeechBubbleStyle;
}

export interface AvatarState extends Partial<SkinAppearance> {
  id: string;
  name: string;
  color: string;
  characterId?: string;
  bubbleStyle?: SpeechBubbleStyle;
  worldId: string;
  position: Vec3Tuple;
  yaw: number;
  velocityY: number;
  isFlying?: boolean;
  updatedAt: number;
}

export interface PortalHandoffPayload extends Partial<SkinAppearance> {
  version: 1;
  playerName: string;
  playerColor: string;
  characterId?: string;
  bubbleStyle?: SpeechBubbleStyle;
  fromWorldId: string;
  fromWorldName: string;
  returnUrl?: string;
  targetWorldId?: string;
  targetSpawnId?: string;
  sentAt: number;
}

export interface WorldPresenceSummary {
  worldId: string;
  playerCount: number;
  dynamicPortalCount: number;
}

/** Messages sent from client -> server over /ws */
export type ClientNetMessage =
  | {
      type: 'hello';
      player: PlayerIdentity;
      worldId: string;
      position: Vec3Tuple;
      yaw: number;
    }
  | {
      type: 'state';
      position: Vec3Tuple;
      yaw: number;
      velocityY: number;
      isFlying?: boolean;
    }
  | {
      type: 'switch_world';
      worldId: string;
      position: Vec3Tuple;
      yaw: number;
    }
  | {
      type: 'update_profile';
      skinTone?: number;
      undertone?: number;
      name: string;
      color: string;
      characterId?: string;
      bubbleStyle?: SpeechBubbleStyle;
    }
  | {
      type: 'spawn_portal';
      worldId: string;
      portal: PortalDefinition;
    }
  | {
      type: 'remove_portal';
      worldId: string;
      portalId: string;
    }
  | {
      type: 'rtc_signal';
      toPlayerId: string;
      signal: RtcSignalPayload;
    }
  | {
      type: 'chat_message';
      id: string;
      text: string;
      bubbleStyle?: SpeechBubbleStyle;
      /** Optional peer subset for WS fallback when WebRTC DataChannel is not open. */
      toPlayerIds?: string[];
    }
  | {
      /** Something a room shares with everyone in it (see net/roomEvents.ts): JSON, at most 4 KB. */
      type: 'room_event';
      worldId: string;
      data: unknown;
    }
  | {
      type: 'ping';
      t: number;
    };

/** Messages sent from server -> client over /ws */
export type ServerNetMessage =
  | {
      type: 'welcome';
      playerId: string;
      worldId: string;
      players: AvatarState[];
      roster: AvatarState[];
      dynamicPortals: PortalDefinition[];
    }
  | {
      type: 'player_joined';
      player: AvatarState;
    }
  | {
      type: 'player_left';
      playerId: string;
      worldId: string;
    }
  | {
      type: 'player_state';
      playerId: string;
      worldId: string;
      position: Vec3Tuple;
      yaw: number;
      velocityY: number;
      isFlying?: boolean;
      updatedAt: number;
    }
  | {
      type: 'roster_update';
      roster: AvatarState[];
      event?: string;
    }
  | {
      type: 'portal_spawned';
      worldId: string;
      portal: PortalDefinition;
    }
  | {
      type: 'portal_removed';
      worldId: string;
      portalId: string;
    }
  | {
      type: 'rtc_signal';
      fromPlayerId: string;
      worldId: string;
      signal: RtcSignalPayload;
    }
  | {
      type: 'chat_message';
      id: string;
      senderId: string;
      senderName: string;
      senderColor: string;
      worldId: string;
      text: string;
      bubbleStyle?: SpeechBubbleStyle;
      sentAt: number;
    }
  | {
      type: 'room_event';
      worldId: string;
      senderId: string;
      /** The server's number for it, rising within a room. */
      id: number;
      data: unknown;
      sentAt: number;
      /** From the room's kept log, replayed on arrival. */
      replay?: boolean;
    }
  | {
      type: 'pong';
      t: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };

export type ConnectionState = 'connecting' | 'connected' | 'offline';

export interface PortalVisualHandle {
  portal: PortalDefinition;
  group: THREE.Group;
  /** Planar XY opening, with UVs spanning its bounds and local +Z facing out. */
  passage?: boolean;
  aperture: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** World-space center used for proximity triggering. */
  triggerCenter: THREE.Vector3;
  /** Override the proximity warp radius for compact doorways; defaults to the shared radius. */
  warpRadius?: number;
  triggerRadius: number;
  /** Optional vertical cylinder bounds [minY, maxY] for tall custom portals. */
  triggerYRange?: [number, number];
  /** Optional custom opening radius (m) for larger portals; defaults to PORTAL_RADIUS. */
  openingRadius?: number;
  /** Custom boundary in aperture-centred XY coordinates, used for crossing checks. */
  containsOpeningPoint?: (x: number, y: number, inset?: number) => boolean;
  /** Optional local Y center of the opening; defaults to PORTAL_CENTER_Y (or 0 when useFullOrientation is true). */
  portalCenterY?: number;
  /** Use the aperture's full 3D orientation (e.g. an overhead dome/ceiling portal) for framing and crossing. */
  useFullOrientation?: boolean;
  /** A doorway with no walkable space beyond it. Transfer at the sill even if the chase camera
   * trails behind. */
  transferAtThreshold?: boolean;
  /** Rebase a moving destination before sampling its doorway, then fit the traveller to its opening. */
  crossingArrival?: {
    prepare(): void;
    fitFeet(position: THREE.Vector3, radius: number, height: number): void;
  };
  /** Optional custom arrival spawn when entering this room via this route gate. */
  arrivalSpawn?: SpawnPoint;
  setProximity?: (proximity01: number) => void;
  /** Scale the opening about its center without moving the doorway plane. */
  setRevealScale?: (scale: number) => void;
  /** A camera driver may supply an absolute shape time for a repeatable aperture pose. */
  update?: (dt: number, elapsed: number, shapeTime?: number) => void;
  /** Advance while hidden in a preview. A normal update must restore current geometry even at the same elapsed time. */
  advanceWhileHidden?: (elapsed: number, shapeTime?: number) => void;
  dispose?: () => void;
}

export interface PlatformCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** Top walkable Y height of this surface. */
  topY: number;
}

/**
 * Walls, columns and anything else a player can't walk through. Each step the engine
 * asks where a step from `from` to `to` (the player's feet, room coordinates) ends up:
 * return the x and z pushed out of whatever is solid at those heights (`height` is
 * the player's height above their feet), so the player slides along it.
 */
export interface RoomCollider {
  move: (from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number, height: number) => [number, number];
  /** Optional 3D camera collision: pull a 3rd-person chase camera in along the boom `from -> to`. */
  clipCamera?: (from: Readonly<Vec3Tuple>, to: Readonly<Vec3Tuple>, radius: number) => Vec3Tuple;
}

/** How far a player can wander across a room's floor (metres, room coordinates). */
export interface WalkBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** How high a player can go, walking or flying (default 75 m): for rooms whose ground rises higher. */
  maxY?: number;
}

/** The controller supplies the feet height before vertical movement to support stacked one-way surfaces. */
export type TerrainHeight = (x: number, z: number, fromY?: number) => number;

/** How falling works in a room that lets players fall (see `WorldContext.allowFalling`). */
export interface FallSettings {
  /**
   * Fall below this height and you're out: the screen dims and offers a respawn
   * back in this room. Leave it out if the room has its own ground further down
   * to land on; the engine still catches anyone who falls past everything.
   */
  respawnBelow?: number;
}

/** What a room can read about the local player while it is the active room. */
export interface PlayerView {
  /** True while the player's feet are supported, including on room platforms. */
  readonly grounded: boolean;
  /** Whether gameplay can currently receive player input. */
  readonly inputEnabled: boolean;
  /** E is reserved for descent while flying; room pointer interactions remain available. */
  readonly flying?: boolean;
  /** Briefly turn toward a room-space point. Manual look can interrupt the turn. */
  turnToFace(target: THREE.Vector3): void;
  /** Hold the avatar at a room-space spot while the room drives the camera. Look deltas are radians.
   * Release to return the player to their previous position and view. */
  holdPosition(position: Vec3Tuple, yaw: number, onLook: (yawDelta: number, pitchDelta: number) => void, onRelease?: () => void): (easeSeconds?: number) => void;
  /** The live player camera, for projecting room interactions into the viewport. */
  readonly camera: THREE.PerspectiveCamera;
  /** The player's feet, in this room's coordinates. Live and read-only: never modify it. */
  readonly position: THREE.Vector3;
}

/** The WebGPU device Three.js and every room share (see `WorldContext.gpu`). */
export interface GpuContext {
  readonly device: GPUDevice;
}

/**
 * One draw of a room by its own renderer. The engine draws each room many times a
 * frame (the main view, live portal windows, the portal at the far end of a room,
 * snapshots), each with its own camera, so a layer renders whatever this asks for.
 */
export interface GpuLayerView {
  /** The size of the target this pass draws into, in pixels. */
  readonly width: number;
  readonly height: number;
  /** Where in that target to draw: x, y (top-left origin), width, height, in pixels. */
  readonly viewport: readonly [number, number, number, number];
  /** World (room) to view, column-major. The camera looks down -Z. */
  readonly view: Float32Array;
  /** View to clip, column-major, WebGPU clip space (z 0 near .. 1 far). May be off-axis. */
  readonly projection: Float32Array;
  /** The eye, in room coordinates. */
  readonly cameraPosition: readonly [number, number, number];
  /** Seconds since the room was mounted, and since the last frame. */
  readonly time: number;
  readonly dt: number;
  readonly mode: 'active' | 'preview';
}

/** How a layer's depth texture maps to distance from the eye. */
export interface GpuLayerDepth {
  /** Uses the supplied view.projection exactly (with z replaced by w-z if reversed).
   * Allows oblique portal projections without reducing depth to a scalar distance.
   */
  matchesProjection?: boolean;
  /** Reversed-Z: 1 at the near plane, 0 at the far one (or infinity). */
  reversed: boolean;
  near: number;
  /** Leave out (or Infinity) for an infinite far plane. */
  far?: number;
}

/** What a layer drew: textures at least the view's size, the picture inside the view's viewport. */
export interface GpuLayerResult {
  /** Linear, scene-referred colour (the engine tone-maps it with the rest). rgba16float or another float format. */
  color: GPUTexture;
  /** Depth for the colour, so portals and players are hidden behind the layer's geometry and in front of it. */
  depth?: GPUTexture;
  depthMode?: GpuLayerDepth;
}

/**
 * A room's own WebGPU renderer, composited into the engine's passes with real depth.
 * `render` must submit its GPU work before it returns.
 */
export interface GpuLayer {
  render: (view: GpuLayerView) => GpuLayerResult | null;
}

export interface WorldContext {
  /** Each mount is independent. Preview mounts run scene animation without player input. */
  readonly mode: 'active' | 'preview';
  /**
   * The local player while this room is active, or null while it's a preview seen
   * through a portal. Read it in `onUpdate` each frame; it changes as rooms switch.
   */
  readonly player: PlayerView | null;
  /**
   * Install player-only behavior each time this instance becomes the active room.
   * Return a cleanup function to stop it when the player leaves and the room goes
   * back to being a preview (rooms you just left stay mounted for instant return).
   */
  onActivate: (fn: () => void | (() => void)) => void;
  /** Opt out of E/tap portal entry in this room; physical crossing remains active. */
  setPortalEntryMode?: (mode: 'prompt' | 'walk-through') => void;
  /** Handle E while not flying before portal/NPC actions. Return true only when consumed. */
  onInteract?: (fn: () => boolean) => void;
  scene: THREE.Scene;
  renderer: THREE.WebGPURenderer;
  /** The WebGPU device the engine and every room share; null where only WebGL is available. */
  readonly gpu: GpuContext | null;
  /**
   * Draw part of the room with your own WebGPU code (any engine on `gpu.device`).
   * The engine calls it for every view of the room and composites the result, with
   * depth, under the room's Three.js scene. Needs `gpu`; returns false without it.
   */
  addGpuLayer: (layer: GpuLayer) => boolean;
  /** Place a default archway portal prefab in the current world. */
  addPortal: (portal: PortalDefinition) => PortalVisualHandle;
  /** Register a custom-rendered portal (reserve it with `customPortalSlots` first). */
  registerCustomPortal: (handle: PortalVisualHandle) => void;
  /** Replace the default ring visual/placement for the engine's 'entrance' or 'exit' route gate. */
  customizeRouteGate?: (end: 'entrance' | 'exit', build: (gate: PortalDefinition) => PortalVisualHandle) => void;
  /** Opt out of mounting the automatic 'entrance' and 'exit' route portals and preloading neighbors. */
  disableRouteGates?: () => void;
  /** Grow other doorways when this room becomes active; the arrival doorway stays open. */
  setPortalReveal?: (settings: { initialScale: number; duration: number }) => void;
  /**
   * Pause, if this stretch of setup has run for a few milliseconds, so the browser
   * can draw a frame; otherwise return at once. Rooms load while the player walks
   * through others, on the same thread that draws them: `await ctx.breathe()`
   * between steps and inside long loops of a slow `mount` so no frame stalls.
   * Also exported as `breathe` from `rooms/kit` for code outside `mount`.
   */
  breathe: () => Promise<void>;
  /** Precompile an initially hidden effect with this room's lights before entry.
   * Register a root with visible children matching the actual mesh/instance layouts.
   * The root keeps its visibility; the room retains ownership and disposal. */
  precompile?: (object: THREE.Object3D) => void;
  /**
   * Share something small with everyone else in this room (JSON, at most 4 KB): a sculpture raised, a door opened.
   * Returns false when it can't be sent (offline, too big). It isn't echoed back to you.
   */
  sendRoomEvent?: (data: unknown) => boolean;
  /**
   * Hear what the others in this room share. The server keeps a room's last few hundred events for half an hour and
   * replays them to whoever arrives (`from.replay`). A room mounted twice (active and a portal preview) hears each
   * event in both: `from.id` rises within a room, so keep the last one applied.
   */
  onRoomEvent?: (fn: (data: unknown, from: import('./net/roomEvents').RoomEventFrom) => void) => void;
  /** Register an animated object/callback updated every frame. */
  onUpdate: (fn: (dt: number, elapsed: number) => void) => void;
  /** Register a cleanup callback when leaving the world. */
  onDispose: (fn: () => void) => void;
  /** Register walkable floor height / platform collision bounds. */
  addPlatform: (bounds: PlatformCollider) => void;
  /**
   * Optional procedural terrain height function for rolling hills/meadows. In a room
   * that allows falling, return `NO_GROUND` (from `rooms/kit`) where there is nothing
   * to stand on.
   */
  setTerrainHeight: (fn: TerrainHeight) => void;
  /**
   * Let players fall wherever there's no ground: no platform underneath and the
   * terrain height is `NO_GROUND`. Rooms that don't call this keep a floor everywhere.
   */
  allowFalling: (settings?: FallSettings) => void;
  /** Solid things the player walks into and slides along (walls, columns, trunks). */
  setCollider: (collider: RoomCollider) => void;
  /** How far the player can wander, for rooms bigger than the default 95 m each way from the middle. */
  setWalkBounds: (bounds: WalkBounds) => void;
  /** Override the default player spawn/flight mode on mount. */
  configureSpawn: (spawn: SpawnPoint) => void;
  /** Trigger entering a portal programmatically. */
  enterPortal: (portal: PortalDefinition) => void;
}

export interface WorldModule {
  manifest: WorldManifest;
  mount: (ctx: WorldContext) => void | Promise<void>;
}
