# The room server

The multiplayer relay for the bedroom. One Cloudflare Durable Object = one room.

It is deliberately *not* on Vercel: a Vercel function holding a WebSocket bills Active CPU and
provisioned memory for as long as the socket is open, which is the one shape of traffic this
portfolio can't afford. Cloudflare's free plan returns errors when you hit a limit instead of
billing you, so the worst case here is "multiplayer stops working", never a bill.

## Deploy (about two minutes, no credit card)

From the repo root:

```bash
npm run rt:login     # opens a browser, sign in with GitHub/Google/email
npm run rt:deploy    # prints https://portfolio-room.<your-subdomain>.workers.dev
```

Then paste that host into `DEFAULT_ROOM_URL` at the top of `lib/net.ts` — one line, committed with
the code, no environment variable anywhere:

```ts
const DEFAULT_ROOM_URL = "wss://portfolio-room.<your-subdomain>.workers.dev/room";
```

Note `wss://` rather than `https://`, and keep the `/room` path.

Multiplayer is then always on. If the room is ever unreachable the client's reconnect backoff
gives up quietly and the game plays single-player, so a dead worker is never a broken site.

(`NEXT_PUBLIC_ROOM_URL` still overrides the constant when set. The only real use is pointing a dev
build at a local `npm run rt:dev` worker on ws://localhost:8787/room.)

Once you're happy, lock the room to your own domains so the URL can't be used as free
infrastructure by anyone who finds it. In `wrangler.toml`:

```toml
ALLOWED_ORIGINS = "https://yourdomain.com,https://www.yourdomain.com,*.vercel.app"
```

Entries are an exact origin or a wildcard suffix. **Include `*.vercel.app`** — preview deployments
get a fresh random hostname on every build, so an exact-match-only list breaks multiplayer on every
preview while working fine in production.

Redeploy after changing it. Leave it empty for local dev (empty = allow any origin).

Other commands: `npm run rt:dev` runs it locally, `npm run rt:tail` streams live logs.

> **Install this package by `cd`-ing into it — never `npm --prefix realtime install` from the repo
> root.** The `--prefix` form makes npm add the root package here as `"3d-portfolio": "file:.."`,
> which symlinks `realtime/node_modules/3d-portfolio` back at the repo and sends Turbopack into an
> infinite loop on the next `next dev`. The `rt:*` scripts all `cd` first for this reason. The
> worker needs no dependency on the app — it imports `../../lib/*.ts` by relative path and esbuild
> resolves those straight off disk.

## What it costs

Nothing, by construction. The design decisions that keep it there:

- **Hibernation.** `ctx.acceptWebSocket()` lets the runtime hold sockets while the object is
  evicted from memory. An empty room, or a room where everyone is standing still, is not resident
  and bills nothing.
- **No alarms, no tick loop.** A server tick would keep the object resident forever. Instead the
  room relays each packet as it arrives. Outgoing frames are not billed as requests, so cost
  tracks what clients *send*, not room size.
- **Nothing is written to storage on the hot path.** Ball poses are relayed and never persisted;
  the only durable value is a day counter, flushed once per 500 messages.
- **The client sends nothing while you stand still** (dead-band on position and yaw), caps at
  8 packets/sec while moving, disconnects on a hidden tab, and hangs up after 90 s idle.

- **Alone in the room, the client sends nothing at all.** It keeps the socket open so it hears
  about an arrival, but a solo visit costs a join plus a keepalive every 25 s.

Rough arithmetic against Cloudflare's free 100,000 requests/day:

| Visit | Messages sent |
| --- | --- |
| 5 min alone in the room | ~13 |
| 5 min sharing it, moving a third of the time | ~800 |

At low traffic almost every visit is the first row, so the practical ceiling is thousands of
visits a day — and even if every single visit had company, it would still take ~125 a day to
reach the free allowance.

Two independent backstops sit under that anyway:

1. `DAILY_MESSAGE_CAP` in `src/room.ts` (80k/day — deliberately under the platform allowance, so
   it trips first). Past it the room refuses new connections for the rest of the day and every
   visitor silently falls back to single-player.
2. `MAX_PACKET_HZ` per connection, so a scripted client can't burn the budget faster than a real
   one. Floods are disconnected.

## Design notes

- **Ball ownership.** Whoever picks it up owns the simulation, and *only the owner runs the basket
  detector* — that's what makes "whoever makes it gets the point" true without any scoring code
  changing. Ownership transfers on pickup, not on collision, so deflecting someone's shot doesn't
  steal their point. If the owner disconnects mid-flight the ball respawns on the side table.
- **Identity rides the join packet.** Name and skin come from the client rather than a
  `/api/profile` lookup, so peers cost the Vercel side exactly zero requests.
- **Quests, stats and the Hall of Fame stay per-device** and never touch this server.
