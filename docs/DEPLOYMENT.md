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
| ADMIN_TOKEN | Runtime | Required for stats | Both stats routes return 401 without valid authentication, including loopback. Keep this secret out of builds. |
| POSTHOG_KEY, POSTHOG_HOST | Production build | Optional | Enables entry-screen opt-in. See [monitoring setup](MONITORING-SETUP.md). |
| SENTRY_FRONTEND_DSN, SENTRY_BACKEND_DSN | Browser build and server runtime respectively | Optional | SENTRY_DSN is the legacy fallback for each. Set NODE_ENV=production on the server. |

The keys are *not* `VITE_`-prefixed — `vite.config.ts` uses `loadEnv(mode, cwd, '')`. Monitoring is fail-closed everywhere: missing keys, blocked SDKs, or ad-blockers never affect room creation, bidding, or chat.

## Option A — Railway (recommended, least setup)

1. Use the existing Railway service. For a new setup create an empty service and select the Dockerfile builder.
2. Disable the Railway GitHub source integration or its automatic deployments before pushing. A push must never restart a live auction.
3. Use the Dockerfile start command, health check path /api/health and a public domain. Railway supplies PORT. Keep exactly one replica.
4. Configure the production environment and manual release workflow below. Smoke-test from two devices after an approved release.

Notes: Railway’s hobby tier is enough for testing; persistent running keeps rooms
alive. If the service sleeps/restarts, active rooms are lost (constraint #5).

## Option B — Fly.io (included `Dockerfile`)

A production `Dockerfile` + `.dockerignore` are committed at the repo root
(multi-stage: build `dist/`, runtime copies only `server/`, `src/domain/`,
`src/data/`, `dist/`, and production dependencies — `ws` plus `@sentry/node`
for the optional server error reporting). Note the build stage runs
`npm run build` inside the image and declares `ARG POSTHOG_KEY`,
ARG POSTHOG_HOST, ARG SENTRY_FRONTEND_DSN and ARG SENTRY_DSN. Pass browser settings as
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
   SENTRY_BACKEND_DSN and NODE_ENV=production) in the service environment. Browser settings
   must be set before `npm run build` (see *Environment variables*).
3. Put Caddy (automatic HTTPS) or Nginx+TLS in front, proxying `/ws` (WebSocket
   upgrade) and `/` to `127.0.0.1:3001`. Example Caddyfile:

   ```
   your-domain.example {
       reverse_proxy 127.0.0.1:3001
   }
   ```

4. Open only 80/443 in the host firewall; the Node port stays private.

## GitHub CI and security

CI runs on every pull request, main push and merge queue revision. It cancels superseded checks for the same ref. The Verify Auction Arena job uses Node 22 from .node-version, caches the npm download cache by lockfile, runs npm ci, npm run typecheck, npm test, npm run build and npm audit --audit-level=high. High or critical advisories and registry failures fail the check. Investigate advisories before changing the lockfile. No production secrets are needed.

The type check includes server and test code in addition to the frontend. The production build retains the browser's original target. Vitest runs files sequentially to reduce timer contention without retries or relaxed timeouts. Integration tests use real sockets, independent state and credential queues and explicit clock advancement. A failed assertion cannot leave a connected peer blocking teardown.

CodeQL advanced setup scans JavaScript and TypeScript on the same Git events and weekly on Tuesday. It uses no application build or deployment credentials. Dependabot checks npm and GitHub Actions each Monday. Review its pull requests like any other change. All Actions are pinned to release commit IDs. Review the pinned Railway CLI in the manual release workflow separately.

### Repository owner checklist

1. Before the first push, disable Railway source auto-deployment and check for any other production webhooks. The old workflow on main deploys on push. Ensure the replacement is included in the first merge. Keep the token out of repository-wide secrets.
2. In Settings > Actions > General, allow the required GitHub-owned actions. Use read-only default workflow permissions. Keep write tokens and secrets unavailable to fork pull requests. Review workflow changes carefully.
3. In Settings > security settings for code security, enable dependency graph, Dependabot alerts, security updates, secret scanning and push protection where available without extra charges. Use CodeQL advanced setup with the checked-in workflow. Disable conflicting default setup before switching. Review results under Security > Code scanning. If repository visibility changes, check eligibility before enabling any paid feature.
4. Run a pull request to register check names. In Settings > Rules > Rulesets create an active branch ruleset for main. Require pull requests, current branches, resolved conversations and successful status checks **Verify Auction Arena** and **Analyze JavaScript and TypeScript** from GitHub Actions. Select names actually reported by GitHub. Require CodeQL code scanning results with a high-or-greater security threshold where available. A successful analysis alone does not enforce a findings threshold.
5. Block force pushes and deletion, restrict bypasses and require one independent approval with stale approvals dismissed when another maintainer is available. A solo maintainer must arrange a reviewer before requiring independent reviews. Protect workflow and deployment changes with code owner review if configured. Verify a failing PR is blocked. No automatic merging is configured.

### Manual Railway release

1. In Settings > Environments create production. Restrict deployment branches to main. Configure required reviewers and prevent self-review where supported. Without environment protection a manual dispatch is a human confirmation only. Keep a separate release approval record. Remove any legacy repository-wide RAILWAY_TOKEN after migrating it.
2. Store a scoped Railway production project token in the production environment secret RAILWAY_TOKEN. Set RAILWAY_SERVICE and RAILWAY_ENVIRONMENT as environment variables for the intended destination. Keep ADMIN_TOKEN and backend secrets exclusively in Railway runtime settings. Never include them in workflow inputs, logs or build arguments.
3. Confirm the intended main commit has green CI and reviewed security results. Check authenticated room statistics and arrange a quiet window with hosts. Rooms and in-flight auctions are lost on restart. Obtain explicit release approval.
4. In Actions > Deploy to Railway > Run workflow select main and confirm the maintenance window. The job repeats CI without secrets. The environment reviewer should recheck that rooms are idle before approval. An outdated main revision is rejected before upload. If main advanced, review the new commit and start over.
5. Check Railway deployment status, then run the smoke tests below. Only manual dispatch can start this workflow. GitHub environment and branch rules require setup outside this repository.

## Pre-deploy checklist

- [ ] npm run typecheck, npm test and dependency audit pass.
- [ ] `npm run build` passes (type-check + Vite build)
- [ ] Production mode smoke-tested locally: `npm run build && npm run server`,
      open `http://localhost:3001`, create a room, join from a second
      browser/device, claim teams, start, bid/pass, chat
- [ ] LAN/mobile test done at least once (see ARCHITECTURE.md → “Recent changes”)
- [ ] Deploying between auctions (restart clears rooms — constraint #5)
- [ ] Instance count = 1 everywhere (constraint #1)

## Post-deploy smoke test (do all of these on the public URL)

1. Verify GET /api/health returns 200. Both GET /api/stats and GET /api/stats?detail=1 require a valid token. Anonymous requests must return 401.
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
  - Aggregate counters require an authenticated GET /api/stats request.
    → `bootTime, uptimeSeconds, totalConnections, activePlayers, activeSockets,
    activeRooms, matchesCompleted, messagesPerSecond, memoryUsageMB`.
  - Live rooms and users require an authenticated GET /api/stats?detail=1 request.
    → per-room `phase/mode/lotIndex/leaderId/lastActivityAt/socketCount` and
    `participants[]` (`name, isHost, teamId, connected, joinedAt`). Credentials,
    credential hashes and raw client IDs are excluded. Without ADMIN_TOKEN,
    all statistics requests fail closed.
- **Logs:** platform log stream shows `Auction Arena multiplayer server listening…`
  on boot, then a `[METRIC] active_players=… active_rooms=… msg_per_sec=… rss_mb=…`
  line at most once a minute while players are connected (silent when idle);
  per-room errors are returned to clients as `ERROR` WS messages.
- See [monitoring setup](MONITORING-SETUP.md) for consent, dashboard definitions, Sentry activation and verification.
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
