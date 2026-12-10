# AGENTS.md — Auction Arena Developer & Agent Context

> **Living Context File**: Update this file and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever architecture, state models, WebSocket messages, UI screens, or scripts change.

## Project Vision & Phase 1 Guardrails

Auction Arena is a **real-time multiplayer IPL player auction web app** built primarily for **mobile users** (with full desktop support).

### Phase 1 Hard Rules (Do Not Violate)
1. **No AI Bidders**: Every participating franchise in an auction room is controlled by a human player. Unclaimed franchises remain vacant and do not bid.
2. **Host-Only Room Settings (changeable live)**: Only the room creator (`hostId`) can change auction mode, purse settings, retained starting prices, auction length, clock speed, or start/pause/reset the auction — in the lobby **and during the auction** (host settings drawer + quick clock presets in the bid console; guests see read-only values). Live-change semantics: clock shifts the current countdown, purse edits preserve spend, retained re-pricing/pool-size affect only unstarted lots, and switching mode resets to the lobby. Guests can claim/switch **unclaimed** franchises in the lobby or mid-auction (not the `complete` phase, and not while their team leads the current lot), bid/pass during live lots, and chat.
3. **Shareable Room Codes & Links**: Rooms have a 6-character code (e.g. `K7M9P2`) and a shareable invite URL (`?room=K7M9P2`). Opening the link pre-fills the Join Room flow.
4. **No Player Images (Phase 1)**: Do not render player portrait `<img>` tags, photo preloads, or photo credit modals in the UI. Represent players using crisp typographic initials, country flags, role badges, category pills, and career stats. (Keep `src/data/photos*.json` untouched on disk for future Phase 2 restoration.)
5. **Mobile-First Design**: Target viewport is mobile (`360px–430px` primary, `100dvh`, `44px+` touch targets, thumb-zone sticky bid controls, bottom/segmented views for Stage / Teams / Feed) while keeping a clean multi-column desktop layout (`>= 960px`).

## Tech Stack
- **Frontend**: React 18 + TypeScript + Vite 6 + Lucide React + `flag-icons`
- **Backend**: Authoritative Node.js (`node:http` + `ws`) WebSocket + REST server in `server/` (Node ≥ 22, TypeScript executed via `--experimental-strip-types`; server-graph imports need explicit `.ts` extensions)
  - In dev: Vite proxies `/ws` and `/api` to `http://localhost:3001` (same-origin WS works across LAN/mobile devices).
  - In prod: `server/index.ts` serves built `dist/` static assets plus `/api/*` and `/ws` from one port (`$PORT`, default 3001).
  - **Single-instance only**: rooms/sockets/timers are in-memory — never scale replicas, never deploy the backend to serverless (Vercel Functions). See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).
- **Shared Domain**: `src/domain/auction.ts` and `src/domain/types.ts` are pure, deterministic TypeScript modules used by both the server (authoritative engine) and client (selectors, analytics, UI types).
- **Tests**: Vitest (`tests/auction.test.ts`, `tests/multiplayer.test.ts`).

## Commands
- `npm run dev` — Starts both the multiplayer server (`PORT=3001`) and Vite dev server (`0.0.0.0:5173`).
- `npm run server` — Runs the standalone Node multiplayer server (serves `dist/` in production).
- `npm run build` — Type-checks (`tsc -b`) and builds client bundle (`vite build`).
- `npm test` — Runs all Vitest test suites.
- `docker build -t auction-arena . && docker run --rm -p 3001:3001 auction-arena` — Production container (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)).
- `.github/workflows/deploy-railway.yml` — On push to `main`: test + build, then deploy to Railway via CLI (needs `RAILWAY_TOKEN` secret; see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) → CI/CD). Disable Railway's native GitHub auto-deploy if using this, to avoid double deploys.

## Repository Map
- `src/domain/types.ts` — Core types (`Player`, `Team`, `RoomState`, `Participant`, `RoomSettings`, `Action`, `ClientMessage`, `ServerMessage`).
- `src/domain/auction.ts` — Pure auction state reducer, eligibility, bid ladder, early lot completion when all active teams pass, analytics.
- `src/domain/auctionFeed.ts` — Room activity & chat message types.
- `src/data/` — Official IPL 2027 dataset (`ipl2027.json`, `ipl2027.ts`, `teams.ts`, `players.ts`, `retained-valuations.json`).
- `src/hooks/useMultiplayerRoom.ts` — WebSocket client hook with auto-reconnect, persistent `clientId`, room creation/joining, and URL `?room=` handling. Invariants: `connectAndSend` must not depend on `playerName` state (fresh-device socket-teardown bug — see ARCHITECTURE.md), and stale-socket events are ignored.
- `src/App.tsx` — Entry (Create/Join), Room Lobby (Host settings + Team Picker + Share), and Mobile-first Live Auction Arena.
- `src/components/HostSettingsPanel.tsx` — Shared host settings (mode, clock presets + custom seconds, pool size, purses, retained prices) used in the lobby and the live settings drawer; set helpers (`getPlayerSetLabel`, `getAuctionSets`, `getCurrentSetInfo`, `getUpcomingPlayers`) live in `src/domain/auction.ts` and power the current-set roster (Stage strip + right rail; next player is drawn randomly during the auction, roster shown alphabetically).
- `src/styles.css` — Mobile-first design system (warm paper editorial palette `#f5f2ea` + auction emerald `#155b3b` + crisp tabular typography), with phone-width spacing, wrapping live controls, readable view tabs, and enlarged icon-action touch targets.
- `server/roomManager.ts` — In-memory room store, server-side 1s auction clock & 2.6s lot-result advance timer, host authorization checks, reconnect handling.
- `server/index.ts` — HTTP + WebSocket server entrypoint.
- `docs/ARCHITECTURE.md` — Architecture, protocol specification, mobile UI notes, and changelog.
- `docs/DEPLOYMENT.md` — Deployment plan (why not Vercel; Railway/Fly/Render/VPS options, constraints, checklists).
- `Dockerfile` / `.dockerignore` / `.node-version` — Production container (Node 22) and runtime pin.
