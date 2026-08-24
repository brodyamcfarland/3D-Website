import { Vector3 } from "three";
import { playerPos } from "./input";
import { getInteractable } from "./interact";
import { player } from "./player";
import { availableIn, Quest, QuestId } from "./quests";

/**
 * Where the HUD compass should point. Most quest targets are already registered interactables,
 * so they're resolved by id and follow anything that moves (the phone, the desk on its lift).
 * A couple aren't interactable at all (the hoop) — those register here instead.
 */

// "self" reads as zero distance, i.e. "here" — used once you're already carrying what the quest needs
const anchors = new Map<string, Vector3>([["self", playerPos]]);
/** Register a quest target that isn't an interactable. Pass a live Vector3 to track movement. */
export const setQuestAnchor = (key: string, pos: Vector3) => {
  anchors.set(key, pos);
};

/** QuestId → the id to look up; a function picks between targets based on live state. */
const TARGETS: Record<QuestId, string | (() => string)> = {
  vibe: "mood-switch",
  // go to the fridge for a bev, then it's in your hand and the quest is just to chug it
  drink: () => (player.held === "spicy" || player.held === "beer" ? "self" : "fridge"),
  pet: "cat",
  draw: "marker-blue", // the tray; any marker sits within a few units of the others
  // go get the ball first, then aim at the rim once you're carrying it
  basket: () => (player.hasBall ? "hoop" : "basketball"),
  desk: "desk-switch",
  hof: "closet-right",
  sleep: "bed",
  fan: "fan",
};

export const questPosition = (id: QuestId): Vector3 | null => {
  const t = TARGETS[id];
  const key = typeof t === "function" ? t() : t;
  return anchors.get(key) ?? getInteractable(key)?.position ?? null;
};

/** The quest the compass tracks: first undone one that's actually unlocked, or null when all are done. */
export const nextQuest = (list: Quest[]): Quest | null => list.find((q) => !q.done && availableIn(list, q.id)) ?? null;

/** Room units → metres (eye height 29 units ≈ 1.6 m). */
export const UNITS_TO_M = 0.055;
