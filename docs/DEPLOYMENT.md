# Deployment Plan

## TL;DR

**Do not deploy the whole app to Vercel.** Auction Arena needs one long-lived Node.js
process that serves the built frontend **and** holds WebSocket connections and room
state in memory. Deploy that single process to a small always-on container host
(Railway recommended; Fly.io / Render / a VPS also work — see options below).
The app already supports this: `npm run build` produces `dist/`, and
`npm run server` serves `dist/` + `/api/*` + `/ws` from one port (`$PORT`, default 3001).

## Why Vercel (serverless) fails for this app

The multiplayer backend (`server/`) has three hard requirements that serverless
functions violate:

| Requirement | Where in code | Serverless problem |
| --- | --- | --- |
| Long-lived WebSocket connections (open for the whole auction) | `server/index.ts` (`WebSocketServer` on `/ws`), client `PING` every 25s | Functions terminate after each request/response; persistent WS upgrades are not held open |
| In-memory room store (all rooms live in one process `Map`) | `server/roomManager.ts` (`rooms: Map<roomCode, RoomRecord>`) | Each invocation may be a fresh/parallel instance; a room created on one instance is invisible to others |
| Per-room timers (1s auction clock, 2.6s result advance) | `roomManager.ts` `syncTimers()` (`setInterval`/`setTimeout`) | Timers die when the function instance freezes/exits; lots would never advance |

Consequences on Vercel: rooms would disappear between messages, the auction clock
would stall, and joins would randomly hit instances that have never heard of the room.

**Split-frontend alternative (not recommended for v1):** hosting only the static
frontend on Vercel still requires a code change, because the client derives the
WebSocket URL from the page origin (`wsEndpoint()` in
`src/hooks/useMultiplayerRoom.ts` builds `${protocol}//${location.host}/ws`).
Splitting would need an env-configured WS URL plus CORS/origin handling on the
backend — extra complexity for no benefit at this scale. Keep frontend + backend
in one process on one origin.

## Target architecture (single process, single origin)

```
Phone / laptop browser
        │  https://<your-domain>/          (page + JS/CSS assets)
        │  wss://<your-domain>/ws         (room create/join/bid/chat)
        │  https://<your-domain>/api/health
        ▼
┌─────────────────────────────────────────────┐
│  One Node 22 process  (server/index.ts)     │
│  ├── serves dist/ (static frontend)         │
│  ├── GET /api/health, /api/rooms/:code, /api/stats │
│  └── WebSocketServer /ws → RoomManager      │
│        └── in-memory rooms + 1s tick timers │
└─────────────────────────────────────────────┘
```

The client already switches `ws:`/`wss:` based on the page protocol, so platform
TLS termination (Railway/Render/Fly/Caddy) works with no code change.

## Hard constraints (read before scaling anything)

1. **Exactly one server instance.** Rooms, sockets, and timers live in process
   memory. Never run replicas/autoscaling — a second instance would split rooms.
   (Future fix if ever needed: move room state to Redis + pub/sub fan-out.)
2. **Node ≥ 22.** The server runs TypeScript directly via
   `node --experimental-strip-types`. `.node-version` pins `22`; the included
   `Dockerfile` uses `node:22-alpine`.
3. **Build before start.** `server/index.ts` serves `dist/` if present; without a
   build the API works but pages 404. Platforms must run `npm run build` first.
4. **`import` specifiers in the server graph need `.ts` extensions**
   (`server/`, `src/domain/`, `src/data/`) — Node ESM does not resolve
   extensionless paths the way Vite does. Keep this when adding server-side files.
5. **Restarts lose live rooms.** Deploying/redeploying ends any in-progress
   auction room (rooms are ephemeral by design; idle rooms are pruned after 6h).
   Deploy between auctions, not mid-game.
6. **Port from env.** Platform sets `$PORT` (Railway/Render/Fly); the server
   already reads `PORT`/`HOST` (defaults `3001`/`0.0.0.0`). No code change needed.

## Environment variables

> **New to monitoring?** Follow the plain-English, click-by-click guide in
> [`MONITORING-SETUP.md`](MONITORING-SETUP.md) (PostHog + Sentry + `ADMIN_TOKEN` +
> Railway variables + uptime watchdog + verification). This section is the
> developer reference version of the same setup.

| Var | When | Required? | Notes |
| --- | --- | --- | --- |
| `PORT` (default `3001`), `HOST` (default `0.0.0.0`) | Runtime | No (platform sets `PORT`) | Read by `server/index.ts` |
| `ADMIN_TOKEN` | Runtime | Recommended in prod | Gates `GET /api/stats?detail=1` (live rooms/users). Send as `Authorization: Bearer <token>` or `X-Admin-Token`. If unset, detail is **loopback-only** — fine locally, but remote checks will 401. Aggregate `/api/stats` (counts only) needs no token either way |
| `POSTHOG_KEY`, `POSTHOG_HOST` | **Build time** | No (monitoring off when unset) | Inlined into the frontend bundle by `vite.config.ts` `define` at `npm run build`. Setting them only as runtime vars does nothing — they must be present during the build, and changing them requires a rebuild/redeploy. The `Dockerfile` build stage declares `ARG POSTHOG_KEY/POSTHOG_HOST/SENTRY_DSN`, so Railway service variables of the same names (or `docker build --build-arg POSTHOG_KEY=…`) reach the build. Unset ⇒ no PostHog code ships at all |
| `SENTRY_DSN` | **Build time + runtime** | No | Same var, both sides: build-time for the browser SDK (`@sentry/react`), runtime for the server SDK (`@sentry/node`, init in `server/index.ts`). For Railway-with-Dockerfile deploys, set it in both places so the image build sees it and the running process sees it |

The keys are *not* `VITE_`-prefixed — `vite.config.ts` uses `loadEnv(mode, cwd, '')`. Monitoring is fail-closed everywhere: missing keys, blocked SDKs, or ad-blockers never affect room creation, bidding, or chat.

## Option A — Railway (recommended, least setup)

1. Push this repo to GitHub (Railway deploys from Git).
2. Railway → New Project → Deploy from GitHub repo → select this repo.
3. In the service **Settings**:
   - **Build Command:** `npm run build`
   - **Start Command:** `npm run server`
   - **Healthcheck Path:** `/api/health`
   - Networking → Generate Domain (gives `https://<app>.up.railway.app`).
4. Railway injects `PORT` automatically; do not set replicas > 1.
5. Deploy, then smoke-test (see checklist below) using the generated domain from
   two different devices/networks.

Notes: Railway’s hobby tier is enough for testing; persistent running keeps rooms
alive. If the service sleeps/restarts, active rooms are lost (constraint #5).

## Option B — Fly.io (included `Dockerfile`)

A production `Dockerfile` + `.dockerignore` are committed at the repo root
(multi-stage: build `dist/`, runtime copies only `server/`, `src/domain/`,
`src/data/`, `dist/`, and production dependencies — `ws` plus `@sentry/node`
for the optional server error reporting). Note the build stage runs
`npm run build` inside the image and declares `ARG POSTHOG_KEY`,
`ARG POSTHOG_HOST`, `ARG SENTRY_DSN`: pass build-time monitoring keys as
build args (`docker build --build-arg POSTHOG_KEY=phc_… .`, or same-named
Railway service variables), or the deployed bundle ships with client
monitoring off. `ADMIN_TOKEN` is runtime-only and must never be a build arg.

```bash
fly launch --no-deploy          # uses ./Dockerfile; name the app, region near you
# ensure fly.toml exposes the app port the server binds:
#   [env] PORT = "3001"   …or set services.internal_port = 3001
fly deploy
fly open                        # opens https://<app>.fly.dev
```

Verify the container locally before pushing (same image Fly/Railway would run):

```bash
docker build -t auction-arena .
docker run --rm -p 3001:3001 auction-arena
curl http://localhost:3001/api/health   # {"ok":true}
```

## Option C — Render (easy, mind the sleep caveat)

New Web Service from the GitHub repo: Build `npm run build`, Start
`npm run server`. Render sets `PORT` automatically. **Free instances spin down
after ~15 min idle** — the next visitor gets a cold start and any room in memory
is gone. Fine for a demo, not for a scheduled auction night; use a paid
always-on instance for real games.

## Option D — Cheap VPS (Hetzner/DigitalOcean, most control)

1. Node 22+, `git clone`, `npm ci`, `npm run build`.
2. Run under systemd: `PORT=3001 HOST=0.0.0.0 node --experimental-strip-types server/index.ts`
   (restart on failure, start on boot). Put runtime vars (`ADMIN_TOKEN`,
   `SENTRY_DSN`) in the unit's `Environment=` lines; build-time monitoring keys
   must be set before `npm run build` (see *Environment variables*).
3. Put Caddy (automatic HTTPS) or Nginx+TLS in front, proxying `/ws` (WebSocket
   upgrade) and `/` to `127.0.0.1:3001`. Example Caddyfile:

   ```
   your-domain.example {
       reverse_proxy 127.0.0.1:3001
   }
   ```

4. Open only 80/443 in the host firewall; the Node port stays private.

## CI/CD — GitHub Actions auto-deploy to Railway

Workflow: **`.github/workflows/deploy-railway.yml`**

```
push to main ──► Test & Build job (npm ci → npm test → npm run build)
                     │ passes only
                     ▼
                 Deploy job ──► railway up --detach ──► Railway build (Dockerfile) ──► production
```

- Triggers on every push to `main` (and manually via **Actions → Deploy to Railway → Run workflow**).
- The deploy job only runs if tests + build pass, and only from `main`.
- Deploys are serialized (`concurrency` group, never cancelled mid-flight).
- Uses the committed `Dockerfile`, so CI deploys build the same image tested locally.

### One-time setup (required)

1. In Railway, open your project → **Settings → Tokens → Create token**
   (a *project* token is scoped to this project/environment — simplest for CI).
2. In GitHub, open this repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - Name: `RAILWAY_TOKEN` — Value: the token from step 1.
3. Optional (only if the project has multiple services/environments): add
   repository **variables** `RAILWAY_SERVICE` and/or `RAILWAY_ENVIRONMENT`
   (Settings → Secrets and variables → Actions → Variables tab). Leave unset
   for a single-service project using a project token.
4. **Avoid double deploys:** if Railway's own GitHub auto-deploy is also enabled
   for the service, each push will deploy twice (once by Railway, once by this
   workflow, racing each other). Pick one driver:
   - *This workflow (recommended here):* in Railway, turn off the GitHub
     auto-deploy/webhook for the service (Service → Settings → Source), or
   - *Railway native:* delete/disable this workflow file and let Railway deploy
     on push by itself (but then tests no longer gate the deploy).

### Verifying it works

1. Push any commit to `main`.
2. GitHub → **Actions** tab: “Deploy to Railway” should run — Test & Build, then Deploy.
3. Railway dashboard → your service → Deployments: a new deployment appears and goes live.
4. Open the production URL on a phone and confirm the new build is serving.

### Troubleshooting

- `RAILWAY_TOKEN` empty / “project not found”: the secret is missing or the
  token was deleted/rotated — recreate it (step 1–2 above). Account tokens
  additionally need `--project`/`--environment`; project tokens do not.
- Deploy job passes but production didn’t change: check Railway → Deployments
  for a failed build (the image build itself is validated by the Test & Build
  job only for `npm test`/`npm run build`, not the Docker build) and confirm
  only one of the two drivers in step 4 above is active.
- Remember constraint #5: every deploy restarts the single instance and drops
  live rooms — push deploys between auctions.

## Pre-deploy checklist

- [ ] `npm test` passes (31 tests: auction engine + multiplayer/credential guardrails + telemetry/`/api/stats`)
- [ ] `npm run build` passes (type-check + Vite build)
- [ ] Production mode smoke-tested locally: `npm run build && npm run server`,
      open `http://localhost:3001`, create a room, join from a second
      browser/device, claim teams, start, bid/pass, chat
- [ ] LAN/mobile test done at least once (see ARCHITECTURE.md → “Recent changes”)
- [ ] Deploying between auctions (restart clears rooms — constraint #5)
- [ ] Instance count = 1 everywhere (constraint #1)

## Post-deploy smoke test (do all of these on the public URL)

1. `https://<domain>/api/health` returns `{"ok": true}`, and `https://<domain>/api/stats` returns the aggregate counters (`activeRooms`, `activePlayers`, `uptimeSeconds`, …). With `ADMIN_TOKEN` (or a loopback call when unset), `GET /api/stats?detail=1` additionally lists live rooms/users; without a required token it must return `401`.
2. On a phone **on mobile data (different network)**: open the site, create a room.
3. From a second device: open the invite link (`?room=CODE`), join, claim a
   different franchise in the lobby.
4. Host starts the auction; guest taps **Bid** — confirm the bid/leader updates
   on both screens within ~1s, and chat messages arrive both ways.
5. Leave both idle ~1 minute: the 25s client `PING`/`PONG` should keep the
   WebSocket alive through platform proxies. If connections drop at a fixed
   short interval, raise the platform/proxy idle timeout above 60s.

## Operations

- **Live telemetry (start here):**
  - Aggregate (no token, no identities): `curl https://<domain>/api/stats`
    → `bootTime, uptimeSeconds, totalConnections, activePlayers, activeSockets,
    activeRooms, matchesCompleted, messagesPerSecond, memoryUsageMB`.
  - Live rooms & users: `curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://<domain>/api/stats?detail=1"`
    → per-room `phase/mode/lotIndex/leaderId/lastActivityAt/socketCount` and
    `participants[]` (`name, isHost, teamId, connected, joinedAt`). Credentials,
    credential hashes, and raw client IDs are never exposed. With no
    `ADMIN_TOKEN` configured, detail works from loopback only (local checks).
- **Logs:** platform log stream shows `Auction Arena multiplayer server listening…`
  on boot, then a `[METRIC] active_players=… active_rooms=… msg_per_sec=… rss_mb=…`
  line at most once a minute while players are connected (silent when idle);
  per-room errors are returned to clients as `ERROR` WS messages.
- **Product analytics / errors (optional, key-gated):** with `POSTHOG_KEY` set at
  build time, distinct users/sessions/funnels and the `room_created` /
  `room_joined` / `room_left` / `room_error` / `socket_reconnect_scheduled`
  events appear in your PostHog project; with `SENTRY_DSN` set, browser errors
  (via the app `ErrorBoundary`) and server errors appear in your Sentry project.
  Unset keys ship no monitoring code and change nothing else. See
  [`ARCHITECTURE.md`](ARCHITECTURE.md) → *Monitoring, Telemetry & Live Users*.
- **Rollback:** redeploy the previous Git commit (Railway/Fly keep prior images;
  VPS: `git checkout <prev>` + rebuild + restart). Active rooms are lost either
  way — see constraint #5.
- **Cost shape:** one small always-on container (512MB RAM is plenty; state is
  a few hundred KB per room). No database, no storage, no secrets required.

## Future work (explicitly out of scope for v1 deploy)

- Split frontend to a CDN (e.g. Vercel) **only if** traffic demands it — requires
  env-configured WS URL in `useMultiplayerRoom.ts` first.
- Redis-backed room store + pub/sub for multi-instance scaling.
- Room persistence across restarts (snapshot `RoomState`), auth/accounts,
  rate limiting, custom domain + email invites.
