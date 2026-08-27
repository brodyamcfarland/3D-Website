/** Stat definitions shared by the API route and the client (no DOM / no server imports here). */

/** Event counters the client may bump (anything else is dropped server-side). */
export const COUNTER_KEYS = [
  "visits",
  "quests",
  "quest:drink",
  "quest:pet",
  "quest:fan",
  "quest:basket",
  "quest:sleep",
  "quest:desk",
  "quest:vibe",
  "quest:draw",
  "quest:hof",
  "drinks",
  "pets",
  "fanPulls",
  "deskLifts",
  "sleeps",
  "phoneThrows",
  "emailClicks",
  "emailCopies",
  "weenyGames",
  "shots",
  "jumps",
  "strokes",
  "moodSwitches",
  "fridgeOpens",
  "closetOpens",
  "chats",
  "outfitChanges",
  "unlocks",
] as const;
export type CounterKey = (typeof COUNTER_KEYS)[number];

export interface SiteStats {
  counters: Record<string, number>;
  /** unique clientIds that ever reported a stat */
  visitors: number;
  easyPresses: number;
  easyPeople: number;
  hallOfFamers: number;
  characters: number;
  baskets: number;
  hoopers: number;
  /** strokes currently on the whiteboard (the board keeps the newest 600) */
  boardStrokes: number;
}

export const EMPTY_STATS: SiteStats = {
  counters: {},
  visitors: 0,
  easyPresses: 0,
  easyPeople: 0,
  hallOfFamers: 0,
  characters: 0,
  baskets: 0,
  hoopers: 0,
  boardStrokes: 0,
};
