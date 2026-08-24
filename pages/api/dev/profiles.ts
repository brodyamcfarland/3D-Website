import type { NextApiRequest, NextApiResponse } from "next";
import { getRedis } from "../../../lib/apiKv";
import { CLIENT_ID_RE, cleanName, PlayerProfile, validSkin } from "../../../lib/profileShared";

/** DEV ONLY: list every account in the DB (so the character gate can offer "pick an
 *  existing account") and rename one. Locked down three ways:
 *  - 404s unless NODE_ENV is "development" (production builds never serve it);
 *  - only answers requests from loopback/private-network addresses (socket address,
 *    not spoofable headers) — a tunnel or port-forward exposing `next dev` gets a 404;
 *  - renames go through the same cleanName/CLIENT_ID_RE validation as the real API. */

export const config = { api: { bodyParser: { sizeLimit: "2kb" } } };

const PROFILES = "profiles"; // HASH: clientId → JSON PlayerProfile (same key as /api/profile)

const isPrivateAddr = (addr: string | undefined): boolean => {
  if (!addr) return false;
  const ip = addr.replace(/^::ffff:/, ""); // IPv4-mapped IPv6
  if (ip === "::1" || ip.startsWith("127.")) return true; // loopback
  if (ip.startsWith("10.") || ip.startsWith("192.168.")) return true; // RFC1918
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return true; // RFC1918 172.16–31
  if (/^f[cd]/i.test(ip) || /^fe80/i.test(ip)) return true; // IPv6 ULA / link-local
  return false;
};

const parseProfile = (raw: unknown): PlayerProfile | null => {
  try {
    const p: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    const profile = p as PlayerProfile;
    return profile && typeof profile.name === "string" && validSkin(profile.skin) ? profile : null;
  } catch {
    return null;
  }
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (process.env.NODE_ENV !== "development") return res.status(404).json({ error: "not found" });
  if (!isPrivateAddr(req.socket.remoteAddress)) return res.status(404).json({ error: "not found" });
  const db = getRedis();
  if (!db) return res.status(503).json({ error: "storage not configured" });
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const rows = await db.hgetall<Record<string, unknown>>(PROFILES);
      const accounts: Array<{ clientId: string; profile: PlayerProfile }> = [];
      Object.entries(rows ?? {}).forEach(([clientId, raw]) => {
        const profile = parseProfile(raw);
        if (profile) accounts.push({ clientId, profile });
      });
      accounts.sort((a, b) => (b.profile.createdAt ?? 0) - (a.profile.createdAt ?? 0));
      return res.status(200).json({ accounts });
    }

    if (req.method === "PATCH") {
      const body = req.body as { clientId?: unknown; name?: unknown } | null;
      const clientId = body?.clientId;
      if (typeof clientId !== "string" || !CLIENT_ID_RE.test(clientId)) return res.status(400).json({ error: "bad clientId" });
      const name = cleanName(body?.name);
      if (!name) return res.status(400).json({ error: "bad name" });
      const existing = parseProfile(await db.hget<unknown>(PROFILES, clientId));
      if (!existing) return res.status(404).json({ error: "no such account" });
      const profile: PlayerProfile = { ...existing, name };
      await db.hset(PROFILES, { [clientId]: JSON.stringify(profile) });
      return res.status(200).json({ profile });
    }

    res.setHeader("Allow", "GET, PATCH");
    return res.status(405).json({ error: "method not allowed" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
}
