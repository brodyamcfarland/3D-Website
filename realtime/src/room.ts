/// <reference types="@cloudflare/workers-types" />
import { cleanName, DEFAULT_SKIN, validSkin } from "../../lib/profileShared";
import {
  CHAT_BURST,
  CHAT_MAX_PER_MIN,
  CHAT_REFILL_MS,
  cleanChat,
  isVec3,
  MAX_PACKET_HZ,
  ROOM_CAP,
  STALE_MS,
  type ClientMsg,
  type PeerInfo,
  type ServerMsg,
} from "../../lib/netShared";

/**
 * One bedroom = one Durable Object. Everything here is shaped by a single rule: the room must be
 * incapable of costing money.
 *
 *  - WebSocket Hibernation, so an idle or empty room is evicted from memory and bills nothing.
 *  - Relay-on-receive. No alarms, no tick loop — a tick would keep the object resident forever.
 *  - Ball poses are relayed and never written to storage (storage writes are the expensive part).
 *  - A daily message budget, flushed to storage in batches, that refuses new connections once hit.
 *
 * The only durable state is the day's message counter. Everything else is either in the socket
 * attachments (which survive hibernation for free) or safely re-derivable on wake.
 */

/** Per-day hard ceiling on relayed messages. Deliberately set BELOW Cloudflare's free-plan daily
 *  request allowance so this trips first: visitors then fall back to single-player cleanly instead
 *  of meeting raw platform errors. Mirrors the API_DAILY_REQUEST_CAP guard the Redis routes use. */
const DAILY_MESSAGE_CAP = 80_000;

/** Budget counter is persisted every N messages instead of every message, so the storage write
 *  cost stays in the noise. Worst case a crash loses this many from the count. */
const BUDGET_FLUSH = 500;

/** Reject anything larger outright — a state packet is ~120 bytes. */
const MAX_MSG_BYTES = 2048;

interface Attachment extends PeerInfo {
  /** device clientId. Server-side only — it dedupes a visitor's second tab and is never relayed
   *  (see PeerInfo); a socket attachment is not visible to any client. */
  id: string;
  /** last time we heard from this socket (ms epoch) */
  seen: number;
}

export class Room implements DurableObject {
  private budget = -1; // -1 = not yet loaded from storage
  private budgetDay = "";
  private sinceFlush = 0;
  /** in-memory only; a hibernation eviction resets it, which is harmless (see claimBall) */
  private ballOwner: number | null = null;
  /** whether the owner reports the ball in hand. Only a held ball can refuse someone else's claim. */
  private ballHeld = false;
  /** ws → {count, windowStart} flood tracking. Rebuilt lazily after an eviction. */
  private rates = new WeakMap<WebSocket, { n: number; t: number }>();
  /** ws → chat token bucket + per-minute count + last text. In memory only, like `rates`: costs no
   *  storage write, and a hibernation eviction resetting it is harmless (an evicted room was idle). */
  private chats = new WeakMap<WebSocket, { tokens: number; t: number; min: number; minAt: number; last: string }>();

  constructor(
    private ctx: DurableObjectState,
    private env: unknown,
  ) {}

  // ---------- budget ----------
  private today() {
    return new Date().toISOString().slice(0, 10);
  }

  private async loadBudget() {
    const day = this.today();
    if (this.budget >= 0 && this.budgetDay === day) return;
    const saved = await this.ctx.storage.get<{ day: string; n: number }>("budget");
    this.budgetDay = day;
    this.budget = saved && saved.day === day ? saved.n : 0;
    this.sinceFlush = 0;
  }

  /** Returns true when the room is over its daily allowance. */
  private async spend(n = 1) {
    await this.loadBudget();
    this.budget += n;
    this.sinceFlush += n;
    if (this.sinceFlush >= BUDGET_FLUSH) {
      this.sinceFlush = 0;
      await this.ctx.storage.put("budget", { day: this.budgetDay, n: this.budget });
    }
    return this.budget > DAILY_MESSAGE_CAP;
  }

  // ---------- socket helpers ----------
  private attach(ws: WebSocket): Attachment | null {
    return (ws.deserializeAttachment() as Attachment | null) ?? null;
  }

  private peers(): { ws: WebSocket; a: Attachment }[] {
    const out: { ws: WebSocket; a: Attachment }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const a = this.attach(ws);
      if (a) out.push({ ws, a });
    }
    return out;
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already going away */
    }
  }

  /** Fan-out to everyone except `not`. Outgoing frames are not billed as requests, so the cost
   *  of a room is driven purely by what clients send in. */
  private broadcast(msg: ServerMsg, not?: WebSocket) {
    const raw = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === not) continue;
      try {
        ws.send(raw);
      } catch {
        /* ignore */
      }
    }
  }

  // ---------- lifecycle ----------
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get("Upgrade") !== "websocket") return new Response("expected websocket", { status: 426 });

    await this.loadBudget();
    if (this.budget > DAILY_MESSAGE_CAP) return new Response("daily capacity reached", { status: 503 });
    if (this.ctx.getWebSockets().length >= ROOM_CAP) return new Response("room full", { status: 503 });

    const pair = new WebSocketPair();
    // Hibernation: the runtime holds the socket for us and wakes the object on a message, so a
    // room full of people standing still is evicted and free.
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MSG_BYTES) return this.kick(ws, "bad");

    // flood guard: a scripted client can't spend the room's budget faster than a real one
    const now = Date.now();
    const r = this.rates.get(ws) ?? { n: 0, t: now };
    if (now - r.t >= 1000) {
      r.n = 0;
      r.t = now;
    }
    r.n++;
    this.rates.set(ws, r);
    if (r.n > MAX_PACKET_HZ) return this.kick(ws, "flood");

    if (await this.spend()) return this.kick(ws, "budget");

    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw) as ClientMsg;
    } catch {
      return this.kick(ws, "bad");
    }

    const me = this.attach(ws);

    // ---------- join ----------
    if (msg.t === "j") {
      if (me) return; // already joined
      const name = cleanName(msg.n);
      if (!name || typeof msg.id !== "string") return this.kick(ws, "bad");
      // The site and this worker deploy separately but share profileShared.ts, so a browser can be
      // running cosmetics this relay has never heard of. Falling back to the default outfit keeps
      // them in the room; kicking meant a wardrobe change could silently make you invisible to
      // everyone until the relay caught up.
      const skin = validSkin(msg.s) ? msg.s : DEFAULT_SKIN;

      const existing = this.peers();
      // same device in two tabs: drop the older socket rather than showing a twin. Its own reason,
      // so that tab knows it was replaced and stands down instead of bouncing straight back in.
      for (const p of existing) if (p.a.id === msg.id) this.kick(p.ws, "dupe");

      const i = existing.reduce((max, p) => Math.max(max, p.a.i), 0) + 1;
      const peer: PeerInfo = { i, n: name, s: skin };
      ws.serializeAttachment({ ...peer, id: msg.id, seen: now } satisfies Attachment);

      this.send(ws, { t: "w", you: i, peers: existing.map((p) => ({ i: p.a.i, n: p.a.n, s: p.a.s })), owner: this.ballOwner });
      this.broadcast({ t: "j", peer }, ws);
      return;
    }

    if (!me) return this.kick(ws, "bad"); // everything else requires a join first
    this.touch(ws, me, now);

    switch (msg.t) {
      case "u": {
        if (!isVec3(msg.p) || typeof msg.y !== "number" || !Number.isFinite(msg.y) || typeof msg.f !== "number") return;
        this.broadcast({ t: "u", i: me.i, p: msg.p, y: msg.y, f: msg.f | 0 }, ws);
        return;
      }
      case "b": {
        // only the owner may move the ball; everyone else's ball packets are ignored outright
        if (this.ballOwner !== me.i) return;
        if (!isVec3(msg.p) || !isVec3(msg.v)) return;
        this.ballHeld = !!msg.h;
        this.broadcast({ t: "b", p: msg.p, v: msg.v, h: msg.h ? 1 : 0 }, ws);
        return;
      }
      case "c": {
        this.claimBall(me.i, ws);
        return;
      }
      case "m": {
        const text = cleanChat(msg.m);
        if (!text) return;
        if (!this.chatAllowed(ws, text, now)) return;
        this.broadcast({ t: "m", i: me.i, m: text }, ws);
        return;
      }
      case "s": {
        // outfit change mid-session; the join packet's skin is otherwise the only one peers ever see
        if (!validSkin(msg.s)) return; // an unknown outfit is ignored rather than kicked
        ws.serializeAttachment({ ...me, s: msg.s } satisfies Attachment);
        this.broadcast({ t: "s", i: me.i, s: msg.s }, ws);
        return;
      }
      case "k":
        return; // keepalive: the touch() above was the whole point
      default:
        return;
    }
  }

  /**
   * Ball ownership.
   *
   * Owning the ball means "simulating it", which is not the same as holding it — someone who throws
   * it and walks off still owns the arc. So a claim only loses to an owner who is *actually holding*
   * it; a loose ball transfers to whoever asks, which is what lets anyone call it back.
   *
   * A refusal is answered, never ignored. The client claims optimistically, so silence left it
   * simulating a ball the room had given to someone else — the two then drifted apart permanently
   * and neither could see the other's version.
   *
   * After a hibernation eviction ballOwner is null — nobody is holding a ball in a room that was
   * idle long enough to be evicted, so the next claim simply wins.
   */
  private claimBall(i: number, ws: WebSocket) {
    if (this.ballOwner === i) return;
    const ownerHere = this.ballOwner !== null && this.peers().some((p) => p.a.i === this.ballOwner);
    if (ownerHere && this.ballHeld) return this.send(ws, { t: "bo", i: this.ballOwner });
    this.ballOwner = i;
    this.ballHeld = false; // the new owner tells us on their next ball packet
    this.broadcast({ t: "bo", i });
  }

  /**
   * Chat spam control. Real conversation is bursty — a few lines in a row, then a pause — so this is a
   * token bucket rather than a flat cooldown. Over-rate messages are dropped silently (a fast typer is
   * not an attacker, and kicking them mid-sentence would be worse than swallowing a line); only the
   * per-minute ceiling, which no human reaches, drops the socket.
   */
  private chatAllowed(ws: WebSocket, text: string, now: number) {
    const c = this.chats.get(ws) ?? { tokens: CHAT_BURST, t: now, min: 0, minAt: now, last: "" };
    // refill
    const gained = Math.floor((now - c.t) / CHAT_REFILL_MS);
    if (gained > 0) {
      c.tokens = Math.min(CHAT_BURST, c.tokens + gained);
      c.t = now;
    }
    // rolling minute ceiling
    if (now - c.minAt >= 60_000) {
      c.min = 0;
      c.minAt = now;
    }
    c.min++;
    this.chats.set(ws, c);
    if (c.min > CHAT_MAX_PER_MIN) {
      this.kick(ws, "flood");
      return false;
    }
    if (text === c.last) return false; // same line twice in a row is spam, not conversation
    if (c.tokens < 1) return false;
    c.tokens--;
    c.last = text;
    return true;
  }

  private touch(ws: WebSocket, a: Attachment, now: number) {
    // only rewrite the attachment every few seconds; serializing on every packet is wasteful
    if (now - a.seen < 5000) return;
    ws.serializeAttachment({ ...a, seen: now } satisfies Attachment);
    this.sweep(now);
  }

  /** Opportunistic reaping of sockets that went quiet without a clean close. Runs off real
   *  traffic rather than an alarm, so it never keeps the object resident. */
  private sweep(now: number) {
    for (const p of this.peers()) if (now - p.a.seen > STALE_MS) this.kick(p.ws, "bad");
  }

  private kick(ws: WebSocket, r: "full" | "budget" | "flood" | "bad" | "dupe") {
    this.send(ws, { t: "x", r });
    try {
      ws.close(1008, r);
    } catch {
      /* already closed */
    }
    this.departed(ws);
  }

  private departed(ws: WebSocket) {
    const a = this.attach(ws);
    if (!a) return;
    ws.serializeAttachment(null);
    this.broadcast({ t: "l", i: a.i }, ws);
    if (this.ballOwner === a.i) {
      // owner left mid-flight: release it so the next person can pick it up, and let every
      // client put the ball back on the side table
      this.ballOwner = null;
      this.ballHeld = false;
      this.broadcast({ t: "bo", i: null }, ws);
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.departed(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.departed(ws);
  }
}
