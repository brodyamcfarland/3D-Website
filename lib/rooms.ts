import { lazy, useSyncExternalStore, type ComponentType, type Dispatch, type LazyExoticComponent, type SetStateAction } from "react";
import { DEFAULT_ROOM, isRoomId, type RoomId } from "./netShared";
import { setNetRoom } from "./net";
import { input } from "./input";
import { getViewing, player, setViewing } from "./player";
import { DOOR_X, HALF } from "./bedroom";
import { ARCADE_DOOR_X, ARCADE_SPAWN_INSET, ARM_Z1 } from "./arcade";
import { PLAYER_R } from "./collision";

export type { RoomId };
export { DEFAULT_ROOM };

/**
 * The building.
 *
 * There is one <Canvas>, one renderer and one physics world for the whole site; a room is just a
 * React subtree inside them, so walking through a door unmounts one subtree and mounts another
 * without the WebGL context, the audio, the pointer lock or the socket ever going away. Each room's
 * geometry is its own lazy chunk, which is the point: standing in the arcade should not mean a
 * phone is still holding the bedroom's ~2,500 lines of furniture, its colliders and its draw calls.
 */

/** Room subtrees take one prop, and only the bedroom uses it — the ball's "you hit a contact icon"
 *  navigation needs the page-level loading veil. */
export interface RoomProps {
  setLoading: Dispatch<SetStateAction<boolean>>;
}

/** Which of the game's systems exist in a room at all. Read per frame (Player) and per render
 *  (Hud), so plain booleans rather than anything that allocates. */
export interface RoomFeatures {
  /** the quest list, the quest log and the compass */
  quests: boolean;
  /** a basketball exists: R recalls it, and the throw button carries a ball */
  ball: boolean;
  /** the standing desk's cursor mode may be entered */
  desk: boolean;
  /** the laptop / whiteboard / phone view panels may open */
  screens: boolean;
}

export interface RoomDef {
  id: RoomId;
  /** the <title>, and whatever names the place in the UI */
  name: string;
  /** physics-body centre on arrival; y is PLAYER_R, so the feet land on the floor */
  spawn: [number, number, number];
  /** camera yaw on arrival, radians. 0 looks down -z. */
  yaw: number;
  /** clear colour — this is all you see while the chunk is still downloading, so match the room */
  background: string;
  features: RoomFeatures;
  /** the raw importer, exposed so a door can warm the chunk before you walk through it. Same module
   *  request as the one lazy() awaits, so the bundler serves one chunk, not two. */
  load: () => Promise<unknown>;
  /** the room's whole 3-D subtree, in its own chunk */
  Scene: LazyExoticComponent<ComponentType<RoomProps>>;
  /** optional DOM overlay for this room — a run clock, a score readout — mounted inside the shared
   *  Hud and shipped in the room's own chunk, so the bedroom never downloads the arcade's UI. */
  Hud?: LazyExoticComponent<ComponentType>;
}

const bedroomChunk = () => import("../components/rooms/BedroomRoom");
const arcadeChunk = () => import("../components/rooms/ArcadeRoom");
const arcadeHudChunk = () => import("../components/rooms/ArcadeHud");

export const ROOMS: Record<RoomId, RoomDef> = {
  bedroom: {
    id: "bedroom",
    name: "Bedroom",
    // just inside the entry door — the SPAWN that used to be a module constant in Player.tsx
    spawn: [DOOR_X, PLAYER_R, HALF - 22],
    yaw: 0,
    background: "#0b0a10",
    features: { quests: true, ball: true, desk: true, screens: true },
    load: bedroomChunk,
    Scene: lazy(bedroomChunk),
  },
  arcade: {
    id: "arcade",
    name: "Arcade",
    // just inside the door home, the same offset the bedroom's spawn uses from its own door
    spawn: [ARCADE_DOOR_X, PLAYER_R, ARM_Z1 - ARCADE_SPAWN_INSET],
    yaw: 0,
    background: "#07060d",
    // ball: there is no basketball waiting in here, but there is a hoop over the door — R calls the
    // ball in from wherever it was last left, which is the only way it ever gets to the arcade
    features: { quests: false, ball: true, desk: false, screens: false },
    load: arcadeChunk,
    Scene: lazy(arcadeChunk),
    Hud: lazy(arcadeHudChunk),
  },
};

// ---------- which room you are standing in (module singleton, like every other store here) ----------

/** To black and back. Short on purpose: there is nothing to look at, and you are walking through a
 *  door, not taking a nap (that is SLEEP_FADE_MS, which is 900 and is a mood). */
export const ROOM_FADE_MS = 320;
/** Minimum time held black after the swap, so cannon has stepped the new colliders before you can
 *  see them — otherwise you watch yourself settle onto the floor. */
const SETTLE_MS = 240;
/** Ceiling. If a room never reports ready — a chunk that fails, a room with no <RoomPreload/> —
 *  lift the veil anyway rather than leaving a black screen forever. */
const GIVE_UP_MS = 6000;

interface Snapshot {
  room: RoomId;
  /** the swap overlay: true from the moment you use the door until the new room has compiled */
  dark: boolean;
}

let current: RoomId = DEFAULT_ROOM;
let dark = false;
let swapping = false;
let snapshot: Snapshot = { room: current, dark };
/** SSR and the first client render both see this, so the markup matches. ?room= is applied in a
 *  mount effect — see roomFromUrl — exactly as lib/quality.ts defers its detect(). */
const SERVER: Snapshot = { room: DEFAULT_ROOM, dark: false };

const listeners = new Set<() => void>();
const emit = () => {
  snapshot = { room: current, dark };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useRoom = () =>
  useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => SERVER,
  );
/** Per-frame reads (Player's decision tree) go through these — they never cause a render. */
export const getRoom = () => current;
/** True from the door's commit until the new room reports ready: its colliders may not exist yet. */
export const isSwapping = () => swapping;
export const roomDef = () => ROOMS[current];
export const featureOn = (f: keyof RoomFeatures) => ROOMS[current].features[f];
export const useRoomFeatures = () => ROOMS[useRoom().room].features;

/** Warm a room's chunk without entering it. Idempotent — the bundler dedupes the request. */
export const prefetchRoom = (id: RoomId) => {
  void ROOMS[id].load();
};

/**
 * Everything a room owns that would outlive its React unmount. Interactables clean themselves up
 * (lib/interact.ts hands back an unregister that each component's effect calls), so this is only
 * the state that lives in module singletons.
 */
const resetForRoom = () => {
  // Guarded: setViewing(null) re-requests pointer lock, and an ungestured requestPointerLock throws
  // in Chrome. Only call it if something was actually open.
  if (getViewing()) setViewing(null);
  player.deskMode = false;
  player.held = null;
  player.action = null;
  player.actionT = 0;
  player.hasBall = false;
  player.ballHeldByOther = false;
  player.throwPhone = null;
  input.forward = 0;
  input.right = 0;
  input.jump = false;
  input.jumpHeld = false;
  input.recall = false;
  input.interact = false;
  input.throwQueued = false;
  input.charging = false;
};

let readyTimer: ReturnType<typeof setTimeout> | null = null;

/** Called by <RoomPreload/> once the new room's materials are compiled: lift the veil. */
export const roomReady = () => {
  if (!swapping) return;
  swapping = false;
  if (readyTimer) clearTimeout(readyTimer);
  readyTimer = setTimeout(() => {
    dark = false;
    emit();
  }, SETTLE_MS);
};

const commit = (id: RoomId) => {
  current = id;
  swapping = true;
  resetForRoom();
  setNetRoom(id); // separate Durable Object per room, so this is a hangup and redial
  writeUrl(id);
  emit();
  if (readyTimer) clearTimeout(readyTimer);
  readyTimer = setTimeout(() => {
    swapping = false;
    dark = false;
    emit();
  }, GIVE_UP_MS);
};

/** Walk through a door: fade out, swap the subtree behind the black, fade back in once the new
 *  room has actually compiled (not on a guessed timer). */
export const enterRoom = (id: RoomId) => {
  if (id === current || dark) return;
  void ROOMS[id].load(); // normally already warm — the door prefetches as you approach
  dark = true;
  emit();
  setTimeout(() => commit(id), ROOM_FADE_MS);
};

/** Deep-link arrival. No fade: there is nothing on screen yet to fade from. */
export const jumpRoom = (id: RoomId) => {
  if (id === current) return;
  dark = true;
  commit(id);
};

// history.replaceState rather than router.replace({ shallow: true }): the router re-renders the
// page around the Canvas, and not doing that is the entire point of this design. replace and not
// push, so Back leaves the site instead of walking you backwards through every door you opened.
// Rebuilt from the live params so ?quality=low survives a swap.
const writeUrl = (id: RoomId) => {
  if (typeof window === "undefined") return;
  const p = new URLSearchParams(window.location.search);
  if (id === DEFAULT_ROOM) p.delete("room");
  else p.set("room", id);
  const q = p.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
};

/** The room named in the URL, or the default. Read on mount, never during render. */
export const roomFromUrl = (): RoomId => {
  if (typeof window === "undefined") return DEFAULT_ROOM;
  const r = new URLSearchParams(window.location.search).get("room");
  return isRoomId(r) ? r : DEFAULT_ROOM;
};
