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
   - Allowed in any phase except `complete` (lobby claim/switch, plus late claim/switch of an *unclaimed* franchise mid-auction from the Teams board).
   - Prevents claiming a team already held by another participant.
   - Passing `teamId: null` releases the participant's current team back to the open pool.
   - A participant whose team currently leads the live lot (`leaderId`) cannot release/switch teams until the lot settles.
   - `activeTeamIds` = teams currently claimed by participants. Only active teams participate in bidding and minimum-squad completion checks.
4. **Live Auction (`START` -> `live` -> `result` -> `NEXT_LOT` -> `complete`)**:
   - Server runs a `1000ms` interval per active room while `phase === 'live'` (`TICK` action).
   - Every valid `BID` resets the countdown to `bidSeconds`. A team that already `PASS`ed on the current lot stays out for that lot until the next lot opens (`passedTeamIds` is per-lot).
   - **Smart Pass Resolution**: When a team `PASS`es (`PASS` action):
     - If `leaderId !== null` and every other eligible active team has passed (or cannot afford / has full squad), the lot resolves immediately as `SOLD` to `leaderId` without forcing players to sit through dead timer seconds.
     - If `leaderId === null` and every eligible active team has passed, the lot resolves immediately as `UNSOLD`.
   - When `phase === 'result'`, server schedules `NEXT_LOT` after `2600ms`.
   - **Host settings are changeable live** (`SET_MODE` / `CONFIGURE_PURSE` / `CONFIGURE_RETAINED_PRICES` / `CONFIGURE_CLOCK`, host-only at any phase; same-mode `SET_MODE` is a no-op). Semantics: clock applies immediately (current countdown shifts by the delta, custom `openSeconds`/`bidSeconds` clamp 3–60s); purse edits preserve spend (`remaining = newPurse − spent`, floored at 0); retained re-pricing and pool-size changes touch only unstarted lots (pool resize trims/extends the tail, preserving started lots and accelerated-round copies); switching mode resets to the lobby.
   - **Sets, random draw & current-set roster**: Lots run set-by-set in official list order (`orderPool` groups by `getPlayerSetLabel` — official set code, normalised — or `Retained squad` for set-less retained players; pool order inside a set is preserved). The next player is **drawn randomly during the auction** at `START` and at each `NEXT_LOT` (`drawFromCurrentSet` picks uniformly from the still-unstarted players of the current set's remaining block and swaps them into the lot slot; the room seed advances per draw, and each room gets a random seed in `RoomManager.createRoom`). Teams can see exactly who is in the current set but not the draw order: `getCurrentSetInfo` returns the set's full roster with sold/unsold/current/remaining status, shown alphabetically in the Stage strip and the right-rail “Current set” panel. Mini (`mini-2027`) has 39 sets / 282 lots; Mega (`scratch`, full pool) has the same 39 sets plus a final 184-player `Retained squad` set (40 sets / 466 lots; Quick/Standard pool sizes sample subsets). `getAuctionSets` lists every set's lot range.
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
- Phone-width refinements (`<= 600px`) tighten entry and lobby spacing, wrap live top-bar actions as needed, and give icon-only actions larger touch targets with clearer icon sizing. Auction tabs keep all four views reachable, and the fixed bid bar reserves space for safe-area insets. These are presentation-only changes; room actions and screen content are unchanged.
- The Settings button (top bar) opens a host-settings drawer in the live auction (bottom sheet on mobile, side drawer on desktop) reusing `HostSettingsPanel` from the lobby; guests see read-only values. The host also gets quick clock presets in the bid console. Do not duplicate `RoomChat` to achieve this; the drawer is separate from chat.
- The auction tabs are **Stage / Upcoming / Teams / Feed & Sales**. The current-set roster + auction-sets list live **only** in the dedicated upcoming column shown by the Upcoming tab (with the set's remaining count) — they are not rendered in the Stage column or the right rail. On mobile the tab bar is the segmented nav; on desktop the same tab bar stays visible and Upcoming swaps the right rail for the upcoming column (`auction-layout.upcoming-active`).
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

### 2026-12-10 — Mobile spacing and icon sizing polish
- Refined entry, lobby, and live-auction spacing for phone widths; made top-bar controls wrap instead of crowding, improved tab readability, and enlarged icon-only tap targets while keeping every existing action and view available. No auction behavior or features changed.

### 2026-12-10 — Current set & auction sets live only in the Upcoming tab
- Moved `CurrentSetRailSection` + `AuctionSetsRailSection` out of the right rail (Stage view) into a dedicated `upcoming-column` that renders only when the Upcoming tab is active: on mobile it is the tab's view; on desktop the auction tab bar is now visible and Upcoming swaps the right rail for the upcoming column (`upcoming-active` layout). Tests: 25 passing; production build passes.

### 2026-12-10 — Upcoming tab for the current-set roster
- Added a fourth mobile auction tab, **Upcoming (N)**, beside Stage/Teams/Feed & Sales. It shows only the current-set roster + sets list (`upcoming-only` rail on mobile); the strip below the stage card was removed. Lobby tabs and desktop layout are unchanged. Tests: 25 passing; production build passes.

### 2026-12-10 — Random draw during the auction + current-set roster
- Draw moved from upfront pool shuffling to lot time: `START` and each `NEXT_LOT` call `drawFromCurrentSet`, picking uniformly from the current set's still-unstarted players (seeded RNG in room state; per-room random seed in `RoomManager.createRoom`). `orderPool` now only groups sets contiguously in list order.
- New `getCurrentSetInfo` (full current-set roster with sold/unsold/current/remaining status); Stage strip and right rail now show the current set's players alphabetically (composition public, draw order hidden) instead of the ordered upcoming sequence. Tests: 24 passing; production build passes.

### 2026-12-10 — Official sets: set-by-set order, random draw within each set
- `orderPool` now groups the pool by set (`getPlayerSetLabel`: normalised official set code such as `BA1`/`UFA2`, or `Retained squad` for set-less retained players), keeps sets in official list order, and shuffles within each set — so the next lot is always a random remaining player from the current set. Mini = 39 sets/282 lots; Mega (scratch full) = same 39 sets + final 184-player `Retained squad` set (40/466).
- `getNextSetPlayers` groups by set label (not category phase); new `getAuctionSets` lists every set with count + lot range. UI: top-bar lot label and sold log show normalised set codes, right rail gains an “Auction sets” chip list (done/current/next), and the settings summary shows the set count. Tests: 22 passing; production build passes.

### 2026-12-10 — Next-set preview + live-changeable host settings
- Auction room now shows upcoming lots: Stage “Up next” strip (next 5 lots) and right-rail “Next set” panel (remaining lots in the current phase, then the following phase preview), backed by `getUpcomingPlayers` / `getNextSetPlayers` / `getPlayerPhaseLabel` in `src/domain/auction.ts`.
- Host settings (`SET_MODE`, `CONFIGURE_PURSE`, `CONFIGURE_RETAINED_PRICES`, `CONFIGURE_CLOCK`, pool size) are editable during `live`/`paused`/`result`/`complete` via the shared `HostSettingsPanel` (lobby + live settings drawer + bid-console quick clock presets, incl. custom open/bid seconds). Live semantics: clock shifts the current countdown; purses preserve spend; retained prices and pool size affect only unstarted lots; mode switch resets to lobby (same-mode is a no-op).
- `SELECT_TEAM` now also allows claiming/switching to an unclaimed franchise mid-auction (not in `complete`; not while leading the current lot).
- Fixed `orderPool` dropping players with role `Unknown` (pool is back to all 466 scratch players; leftover players are appended rather than dropped). Tests: 21 passing; production build passes.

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
