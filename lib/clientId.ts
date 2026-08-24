/** Per-device anonymous identity: a UUID in localStorage. This IS the "account" —
 *  the whiteboard, profile and leaderboard all key off it. No signup. */

export const newId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `c-${Math.random().toString(36).slice(2, 12)}`);

let clientId: string | null = null;
export const getClientId = () => {
  if (!clientId) {
    try {
      clientId = localStorage.getItem("wb:client");
    } catch {
      clientId = null;
    }
    if (!clientId) {
      clientId = newId();
      try {
        localStorage.setItem("wb:client", clientId);
      } catch {
        /* private mode — identity lasts this visit only */
      }
    }
  }
  return clientId;
};
