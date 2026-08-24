/** Compact relative time for cards and lists: "just now", "a second ago",
 *  "5 minutes ago", "a week ago", "2 years ago". Uses the viewer's clock. */

const UNITS: Array<[name: string, span: number]> = [
  ["year", 365 * 24 * 60 * 60_000],
  ["month", 30 * 24 * 60 * 60_000],
  ["week", 7 * 24 * 60 * 60_000],
  ["day", 24 * 60 * 60_000],
  ["hour", 60 * 60_000],
  ["minute", 60_000],
  ["second", 1000],
];

export const timeAgo = (at: number): string => {
  const diff = Date.now() - at;
  if (diff < 1500) return "just now";
  for (const [name, span] of UNITS) {
    if (diff >= span) {
      const n = Math.floor(diff / span);
      return n === 1 ? `${name === "hour" ? "an" : "a"} ${name} ago` : `${n} ${name}s ago`;
    }
  }
  return "just now";
};
