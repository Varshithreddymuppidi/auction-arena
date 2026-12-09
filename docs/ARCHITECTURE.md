# Architecture & Multiplayer Protocol

## Overview
Auction Arena uses an **authoritative server architecture**. All mutable auction state lives in `server/roomManager.ts`, which wraps the pure domain reducer in `src/domain/auction.ts`. Clients never mutate auction state directly; they send typed intent messages over WebSocket (`/ws`) and render the latest authoritative `RoomState` broadcast by the server.

## Room Lifecycle
1. **Create Room** (WS `CREATE_ROOM`):
   - Generates a unique 6-character uppercase room code (alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, avoiding `0/O/1/I/L`).
   - Assigns `hostId = clientId`.
   - Initializes `RoomState` with `phase: 'lobby'`, default `scratch` mode, empty chat feed, and the host as the first participant.
2. **Join Room** (`GET /api/rooms/:code` check + WS `JOIN_ROOM`):
   - Validates room existence.
   - Reconnects existing `clientId` (preserving `isHost`, `teamId`, and connection status) or adds a new participant.
   - Guests cannot mutate `mode`, `purseSettings`, `retainedPriceSettings`, `clockSettings`, or trigger `START` / `TOGGLE_PAUSE` / `RESET`.
3. **Team Claiming (`SELECT_TEAM`)**:
   - Allowed only in `lobby` phase (or if `teamId` is unassigned).
   - Prevents claiming a team already held by another participant.
   - Passing `teamId: null` releases the participant's current team back to the open pool.
   - `activeTeamIds` = teams currently claimed by participants. Only active teams participate in bidding and minimum-squad completion checks.
4. **Live Auction (`START` -> `live` -> `result` -> `NEXT_LOT` -> `complete`)**:
   - Server runs a `1000ms` interval per active room while `phase === 'live'` (`TICK` action).
   - Every valid `BID` resets the countdown to `bidSeconds`. A team that already `PASS`ed on the current lot stays out for that lot until the next lot opens (`passedTeamIds` is per-lot).
   - **Smart Pass Resolution**: When a team `PASS`es (`PASS` action):
     - If `leaderId !== null` and every other eligible active team has passed (or cannot afford / has full squad), the lot resolves immediately as `SOLD` to `leaderId` without forcing players to sit through dead timer seconds.
     - If `leaderId === null` and every eligible active team has passed, the lot resolves immediately as `UNSOLD`.
   - When `phase === 'result'`, server schedules `NEXT_LOT` after `2600ms`.
5. **Reconnection & Persistence**:
   - Client stores `clientId` in `localStorage` (`auction_arena_client_id`) and display name (`auction_arena_player_name`).
   - On reconnect, `JOIN_ROOM` restores the user's host role and claimed franchise immediately.
   - **Hook invariants (`useMultiplayerRoom`)** — do not regress these (they caused a fresh-device join/select/bid failure):
     - `connectAndSend` must **not** depend on the `playerName` state. On a first-time device, saving the name changes state; if `connectAndSend` identity changes with it, effect cleanup closes the just-opened socket (stuck at "Connecting…", or a lobby whose taps go nowhere). The name is read via `playerNameRef` instead.
     - Session auto-join is **mount-only**; socket cleanup runs only on unmount.
     - Socket handlers ignore events from stale sockets (`wsRef.current !== ws`), so an old socket's `onclose` can never clear the new socket's timers or schedule a bogus reconnect.
     - `send()` on a dead socket triggers an immediate `JOIN_ROOM` reconnect (when a room is active) instead of silently swallowing the action.

## Mobile Auction UI Notes
- Segmented mobile tabs (Stage / Teams / Feed & Sales) apply below the `960px` desktop breakpoint; above it all three columns render together.
- On the **Stage** tab, the right rail (room feed/chat, Latest Sales, Top Buys) is also visible below the lot/bid controls — the rail gets `mobile-visible` for both `stage` and `feed` tabs. The Feed tab remains as a rail-only view. Do not duplicate `RoomChat` instances to achieve this; toggling the existing rail is enough.

## WebSocket Protocol (`/ws`)

### Client -> Server (`ClientMessage`)
- `{ type: 'CREATE_ROOM', clientId, name }`
- `{ type: 'JOIN_ROOM', roomCode, clientId, name }`
- `{ type: 'SELECT_TEAM', teamId: string | null }`
- `{ type: 'SET_MODE', mode: AuctionMode }` *(Host only)*
- `{ type: 'CONFIGURE_PURSE', settings: PurseSettings }` *(Host only)*
- `{ type: 'CONFIGURE_RETAINED_PRICES', settings: RetainedPriceSettings }` *(Host only)*
- `{ type: 'CONFIGURE_CLOCK', settings: ClockSettings }` *(Host only)*
- `{ type: 'START' }` *(Host only)*
- `{ type: 'TOGGLE_PAUSE' }` *(Host only)*
- `{ type: 'RESET' }` *(Host only)*
- `{ type: 'BID' }` *(Participant with claimed team)*
- `{ type: 'PASS' }` *(Participant with claimed team)*
- `{ type: 'CHAT', text: string }`
- `{ type: 'PING' }` *(keep-alive, answered with `PONG`)*

### Server -> Client (`ServerMessage`)
- `{ type: 'ROOM_STATE', state: RoomState }`
- `{ type: 'ERROR', code: string, message: string }`
- `{ type: 'PONG' }`

## REST API (`/api`)
- `GET /api/health` — returns `{ ok: true }`
- `GET /api/rooms/:code` — returns room summary `{ roomCode, phase, mode, participantCount, claimedCount }` (404 if unknown)
- Rooms are created and mutated exclusively over WebSocket; there is no `POST /api/rooms` endpoint.

## Dev & Production
- **Dev** (`npm run dev`, `scripts/dev.mjs`): starts the Node multiplayer server on `PORT=3001` and Vite on `0.0.0.0:5173`. Vite proxies `/api` and `/ws` to `http://127.0.0.1:3001`, so same-origin WebSocket works across LAN/mobile devices.
- **Prod** (`npm run server`): `server/index.ts` serves the built `dist/` static assets plus `/api/*` and `/ws`. Run `npm run build` first.
- **Runtime**: Node ≥ 22 (server executes TypeScript via `--experimental-strip-types`; see `.node-version`). Server-graph imports (`server/`, `src/domain/`, `src/data/`) must use explicit `.ts` extensions — Node ESM does not resolve extensionless paths like Vite.
- **Cleanup**: idle rooms (no sockets for 6h) are pruned automatically; the server process handles `SIGINT`/`SIGTERM` to shut down child servers cleanly.

## Deployment Topology
- The app deploys as **one long-lived Node process** serving frontend + `/api` + `/ws` on `$PORT` (default 3001). See [`DEPLOYMENT.md`](DEPLOYMENT.md) for the full plan (Railway recommended; Fly.io via the committed `Dockerfile`; Render; VPS).
- **Single-instance only**: rooms/sockets/timers are in-memory (`RoomManager`). Never scale replicas and never deploy the backend to serverless (e.g. Vercel Functions) — see DEPLOYMENT.md for why.
- Restarts/redeploys drop live rooms; deploy between auctions.
- LAN testing note: if the app loads on the host but times out on phones, check the host firewall first (`sudo ufw allow 3001/tcp`) — self-connections succeed even when inbound LAN traffic is dropped.
- **CI/CD**: `.github/workflows/deploy-railway.yml` runs tests + build on push to `main` and, only if green, deploys via the Railway CLI (`railway up`, needs the `RAILWAY_TOKEN` secret). Disable Railway's native GitHub auto-deploy when using the workflow, or pushes will deploy twice. Setup/troubleshooting: [`DEPLOYMENT.md`](DEPLOYMENT.md) → “CI/CD”.

## Changelog

### 2026-12-10 — Merge-conflict cleanup, fresh-device join fix, deployment prep
- **Resolved committed merge conflicts** in `src/App.tsx`, `src/domain/auction.ts`, `src/styles.css`, and `tests/auction.test.ts` (from the multiplayer integration merge). Kept the multiplayer (`RoomState`/component-based) side throughout; deleted the old single-player monolith that was spliced into these files.
- `src/domain/auction.ts`: removed duplicate `getAuctionAnalytics(AuctionState)`, `simulateSeason`, `pickSeededAITeamId`, and the incomplete `prepareAI`/`AuctionState` AI code (Phase 1: no AI bidders); fixed a stray `}` after `bidReserve` and a missing `}` that left `playerScore` unclosed.
- `src/data/teams.ts`: removed duplicated `RULES`/`CLOCK_PRESETS` block.
- `src/domain/types.ts`: split `}export type BidEntry` onto separate lines.
- Added `.ts` extensions to server-graph imports so `node server/index.ts` starts under Node ESM strip-types (Vite was unaffected).
- `tests/auction.test.ts`: purse-reserve boundary corrected to ₹7.09/₹7.10 Cr (₹2 Cr bid + 17 reserve slots × ₹0.3 Cr `minPrice`), matching both parent branches' `RULES`.
- `src/hooks/useMultiplayerRoom.ts`: fixed fresh-device race where first-time name save closed the just-opened socket (see hook invariants above). Verified end-to-end in headless Chromium with fresh profiles at a mobile viewport: guest join → claim franchise → host start → guest bid.
- `src/components/AuctionRoom.tsx`: mobile Stage tab now also shows the right rail (room feed, latest sales, top buys).
- Deployment: added `docs/DEPLOYMENT.md`, `Dockerfile`, `.dockerignore`, `.node-version` (Node 22). Docker image smoke-tested (health, static bundle, WS room creation). All 14 tests pass; production build passes.
