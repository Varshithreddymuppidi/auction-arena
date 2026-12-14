# AGENTS.md — Auction Arena Developer & Agent Context

> **Living Context File**: Update this file and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever architecture, state models, WebSocket messages, UI screens, or scripts change.

## Project Vision & Phase 1 Guardrails

Auction Arena is a **real-time multiplayer IPL player auction web app** built primarily for **mobile users** (with full desktop support).

### Phase 1 Hard Rules (Do Not Violate)
1. **No AI Bidders**: Every participating franchise in an auction room is controlled by a human player. Unclaimed franchises remain vacant and do not bid.
2. **Host-Only Room Settings (changeable live)**: Only the room creator (`hostId`) can change auction mode, purse settings, retained starting prices, auction length, clock speed, or start/pause/reset the auction — in the lobby **and during the auction** (host settings drawer + quick clock presets in the bid console; guests see read-only values). Live-change semantics: clock shifts the current countdown, purse edits preserve spend, retained re-pricing/pool-size affect only unstarted lots, and switching mode resets to the lobby. Guests can claim/switch **unclaimed** franchises in the lobby or mid-auction (not the `complete` phase, and not while their team leads the current lot), bid/pass during live lots, and chat. Identity is credential-based: create/first-join issues a one-time `PRIVATE_CREDENTIAL` (server stores only its SHA-256 hash; client keeps it in `localStorage` per room+participant) required on reconnect — a copied `clientId`/`hostId` alone cannot impersonate, `LEAVE_ROOM` revokes it, disconnects retain claims, and the host is never transferred. The host must claim a franchise before `START` (`HOST_TEAM_REQUIRED`), and `START` validates the full setup server-side (`INVALID_AUCTION_SETUP`).
3. **Shareable Room Codes & Links**: Rooms have a 6-character code (e.g. `K7M9P2`) and a shareable invite URL (`?room=K7M9P2`). Opening the link pre-fills the Join Room flow.
4. **No Player Images (Phase 1)**: Do not render player portrait `<img>` tags, photo preloads, or photo credit modals in the UI. Represent players using crisp typographic initials, country flags, role badges, category pills, and career stats. (Keep `src/data/photos*.json` untouched on disk for future Phase 2 restoration.)
5. **Mobile-First Design**: Target viewport is mobile (`360px–430px` primary, `100dvh`, `44px+` touch targets, thumb-zone sticky bid controls, bottom/segmented views for Stage / Teams / Feed) while keeping a clean multi-column desktop layout (`>= 960px`).

## Tech Stack
- **Frontend**: React 18 + TypeScript + Vite 6 + Lucide React + `flag-icons`
- **Backend**: Authoritative Node.js (`node:http` + `ws`) WebSocket + REST server in `server/` (Node ≥ 22, TypeScript executed via `--experimental-strip-types`; server-graph imports need explicit `.ts` extensions)
  - In dev: Vite proxies `/ws` and `/api` to `http://localhost:3001` (same-origin WS works across LAN/mobile devices).
  - In prod: `server/index.ts` serves built `dist/` static assets plus `/api/*` and `/ws` from one port (`$PORT`, default 3001).
  - **Single-instance only**: rooms/sockets/timers are in-memory — never scale replicas, never deploy the backend to serverless (Vercel Functions). See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
  - **Telemetry/stats**: `GET /api/stats` (aggregate counters, public) and `GET /api/stats?detail=1` (live rooms/users, gated by `ADMIN_TOKEN` bearer/`X-Admin-Token`, loopback-only when unset) backed by `server/telemetry.ts` (`ServerTelemetry`, owned by `RoomManager`); a throttled `[METRIC]` log line is emitted ≤1/min while players are live. Never expose credential hashes/tokens or raw clientIds here.
- **Monitoring (optional, fail-closed, lazy-loaded)**: `posthog-js` (autocapture/pageview/performance + `room_created|room_joined|room_left|room_error|socket_reconnect_scheduled` events) and `@sentry/react` (ErrorBoundary) via `src/monitoring.ts`, plus `@sentry/node` init in `server/index.ts` when `SENTRY_DSN` is set. `POSTHOG_KEY`/`POSTHOG_HOST`/client `SENTRY_DSN` are **build-time** vars inlined by `vite.config.ts` (`define`, no `VITE_` prefix) — unset ⇒ no monitoring code ships; set ⇒ SDKs load as separate chunks. Monitoring must never break create/join/play.
- **Shared Domain**: `src/domain/auction.ts` and `src/domain/types.ts` are pure, deterministic TypeScript modules used by both the server (authoritative engine) and client (selectors, analytics, UI types).
- **Tests**: Vitest (`tests/auction.test.ts`, `tests/multiplayer.test.ts`, `tests/telemetry.test.ts` — 31 tests).

## Commands
- `npm run dev` — Starts both the multiplayer server (`PORT=3001`) and Vite dev server (`0.0.0.0:5173`).
- `npm run server` — Runs the standalone Node multiplayer server (serves `dist/` in production).
- `npm run build` — Type-checks (`tsc -b`) and builds client bundle (`vite build`).
- `npm test` — Runs all Vitest test suites.
- `docker build -t auction-arena . && docker run --rm -p 3001:3001 auction-arena` — Production container (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)).
- `.github/workflows/deploy-railway.yml` — On push to `main`: test + build, then deploy to Railway via CLI (needs `RAILWAY_TOKEN` secret; see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) → CI/CD). Disable Railway's native GitHub auto-deploy if using this, to avoid double deploys.

## Repository Map
- `src/domain/publicRoutes.ts` lists public paths. Vite renders `src/site/` to standalone HTML and the production server serves those exact routes. Keep the public footer on EntryScreen and public documents only. Rebuild after data changes. Keep drafts out of `public/sitemap.xml` until reviewed.
- `src/data/auctionSets.ts` and `src/data/retained-set-classification.json` ? Mini preserves official sets with capped sets first. Scratch uses marquee and role-based sets with separate, sourced retained metadata. See [the full allocation](docs/PLAYER_SET_ALLOCATION.md).
- `src/components/SetIntroductionOverlay.tsx` and `src/domain/setIntroduction.ts` ? Temporary set name, countdown and start animation driven by server timestamps. The server holds the bid clock and blocks bids and passes while an introduction is active.
- `src/domain/types.ts` — Core types (`Player`, `Team`, `RoomState`, `Participant`, `RoomSettings`, `Action`, `ClientMessage`, `ServerMessage`).
- `src/domain/auction.ts` — Pure auction state reducer, eligibility, bid ladder, early lot completion when all active teams pass, analytics.
- `src/domain/auctionFeed.ts` — Room activity & chat message types.
- `src/data/` — Official IPL 2027 dataset (`ipl2027.json`, `ipl2027.ts`, `teams.ts`, `players.ts`, `retained-valuations.json`).
- `src/hooks/useMultiplayerRoom.ts` — WebSocket client hook with auto-reconnect, persistent `clientId`, room creation/joining, and URL `?room=` handling. Invariants: `connectAndSend` must not depend on `playerName` state (fresh-device socket-teardown bug — see ARCHITECTURE.md), and stale-socket events are ignored.
- `src/App.tsx` — Entry (Create/Join), Room Lobby (Host settings + Team Picker + Share), and Mobile-first Live Auction Arena.
- `src/monitoring.ts` — Optional PostHog/Sentry client monitoring: lazy dynamic imports, fail-closed, zero bundle cost when keys are unset (`initializeMonitoring`, `trackEvent`, `MonitoringBoundary`); wired in `src/main.tsx` + `useMultiplayerRoom` events.
- `src/components/HostSettingsPanel.tsx` — Shared host settings (mode, clock presets + custom seconds, pool size, purses, retained prices) used in the lobby and the live settings drawer; set helpers (`getPlayerSetLabel`, `getAuctionSets`, `getCurrentSetInfo`, `getUpcomingPlayers`) live in `src/domain/auction.ts` and power the current-set roster (Upcoming tab only; next player is drawn randomly during the auction, roster shown alphabetically).
- `src/components/EntryScreen.tsx` / `LobbyScreen.tsx` / `SharedWaitingLobby.tsx` — Layered entry→setup→waiting lobby: EntryScreen step 1 (host name / guest code), `HostSetupSteps` + `PlayerJoinSteps` + `LobbyProgress` + `FranchisePicker` stepper in `LobbyScreen`, then the shared waiting lobby (Players/Settings/Rules tabs, invite share, host Start).
- `src/styles.css` — Mobile-first design system (warm paper editorial palette `#f5f2ea` + auction emerald `#155b3b` + crisp tabular typography), with phone-width spacing, wrapping live controls, readable view tabs, and enlarged icon-action touch targets.
- `server/roomManager.ts` — In-memory room store, server-side 1s auction clock & 2.6s lot-result advance timer, host authorization + per-room credential checks, reconnect handling; owns `ServerTelemetry` and exposes `getTelemetrySnapshot()` / `getLiveSnapshot()` for `/api/stats`.
- `server/telemetry.ts` — In-memory server counters (connections, inbound messages with a 5s rolling rate, completed matches, uptime/RSS snapshot) and the throttled `[METRIC]` log line.
- `server/index.ts` — HTTP + WebSocket server entrypoint; serves `GET /api/health`, `GET /api/stats` (+ token-gated `?detail=1`), `GET /api/rooms/:code`, static `dist/`, and `/ws`; optional `@sentry/node` init when `SENTRY_DSN` is set.
- `docs/ARCHITECTURE.md` — Architecture, protocol specification, mobile UI notes, and changelog.
- `docs/DEPLOYMENT.md` — Deployment plan (why not Vercel; Railway/Fly/Render/VPS options, constraints, checklists).
- `Dockerfile` / `.dockerignore` / `.node-version` — Production container (Node 22) and runtime pin.

## Local stability checks

Browser BID/PASS messages include the rendered lotId. Opted-in sockets receive CLOCK for countdown-only changes and full snapshots on other transitions. Preserve both credential checks and legacy snapshot delivery. Run `scripts/audit-auction.mjs` (full Mini), `--parallel` (5 and 10 clients), `--network` (delayed delivery and reconnects) and `scripts/audit-performance.mjs` with Node strip-types and Playwright after building. They only target temporary loopback servers.

## Final reactions

Use licensed MP4 (preferred) or WebM clips with identical rank stems. Check build warnings for missing slots. The results smoke test temporarily serves a browser-generated WebM from dist/memes/ on loopback and removes it on exit.

Use the shared canTeamPass selector for the stage and compact bid bar. All participants see server time and progress, while clock edits remain host-only. Run `node --experimental-strip-types scripts/check-multiplayer.mjs` after a build to check three isolated browser sessions, including reconnects and results.

The complete phase lazy-loads AuctionResults and RankMeme. Preserve getAuctionAnalytics order and averageRating. Use src/domain/rankMemes.ts for reaction slots and licensed local MP4 files under public/memes/. Run node --experimental-strip-types scripts/check-results.mjs after building with Playwright Chromium available.
