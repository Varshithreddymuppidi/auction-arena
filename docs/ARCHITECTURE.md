# Architecture & Multiplayer Protocol

## Overview
Auction Arena uses an **authoritative server architecture**. All mutable auction state lives in `server/roomManager.ts`, which wraps the pure domain reducer in `src/domain/auction.ts`. Clients never mutate auction state directly; they send typed intent messages over WebSocket (`/ws`) and render the latest authoritative `RoomState` broadcast by the server.

## Public content

The Vite plugin in `vite.config.ts` renders `src/site/content.ts` and `render.tsx` with React static markup in development and emits one HTML file per public route during builds. The shared head comes from the part of `index.html` before the page metadata marker. The Node server resolves only paths listed in `src/domain/publicRoutes.ts` (with an optional trailing slash) after API handling. Invitations at `/?room=…` still load the application. EntryScreen and the homepage noscript fallback share PublicFooter with these documents.

The directories use full initial room pools from the reducer without creating server rooms. Classification runs before Mega overwrites the source set codes. Only public player fields reach the generated HTML. The directory script filters existing rows locally. No game bootstrap or monitoring SDK runs on these documents.

Set `SITE_ORIGIN` at build time (Docker build argument) to replace the Railway origin in canonical links, Open Graph URLs and built sitemap and robots files. Rebuild after changing it. Keep reviewed, indexable routes in `public/sitemap.xml`. Privacy, terms and contact carry noindex until the owner reviews the drafts and supplies a contact channel. Run `npm test` and `npm run build` to check the page inventory and generated rosters.

## Room Lifecycle
1. **Create Room** (WS `CREATE_ROOM`):
   - Generates a unique 6-character uppercase room code (alphabet `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, avoiding `0/O/1/I/L`).
   - Assigns `hostId = clientId`.
   - Initializes `RoomState` with `phase: 'lobby'`, default `scratch` mode, empty chat feed, and the host as the first participant.
2. **Join Room** (`GET /api/rooms/:code` check + WS `JOIN_ROOM`):
   - Validates room existence.
   - Reconnects existing `clientId` (preserving `isHost`, `teamId`, and connection status) or adds a new participant.
   - **Per-room credentials (do not regress)**: `CREATE_ROOM` and first-time `JOIN_ROOM` are answered with a one-time `PRIVATE_CREDENTIAL` message (64-hex token, `role: 'host' | 'participant'`). The server stores only its SHA-256 hash (`hostCredentialHash` / `participantCredentialHashes` in `RoomRecord`); the client stores the token in `localStorage` under `auction_arena_room_credential:<ROOM>:<participantId>` (`useMultiplayerRoom`). Any later join/reconnect presenting an existing `clientId` must send `credential` — a wrong/missing one, a token issued to a different participant, or a *new* socket claiming `clientId === hostId` is rejected with `AUTHENTICATION_FAILED`. Copying a public `clientId`/`hostId` therefore cannot impersonate anyone. `LEAVE_ROOM` revokes the credential (returning needs a fresh `clientId`); an ordinary disconnect does **not** revoke it and retains the team claim. The host is never transferred (`hostId` is immutable for the room's life).
   - Guests cannot mutate `mode`, `purseSettings`, `retainedPriceSettings`, `clockSettings`, or trigger `START` / `TOGGLE_PAUSE` / `RESET` (`HOST_ONLY`).
3. **Team Claiming (`SELECT_TEAM`)**:
   - Allowed in any phase except `complete` (lobby claim/switch, plus late claim/switch of an *unclaimed* franchise mid-auction from the Teams board).
   - Prevents claiming a team already held by another participant.
   - Passing `teamId: null` releases the participant's current team back to the open pool.
   - A participant whose team currently leads the live lot (`leaderId`) cannot release/switch teams until the lot settles.
   - `activeTeamIds` = teams currently claimed by participants. Only active teams participate in bidding and minimum-squad completion checks.
4. **Live Auction (`START` -> `live` -> `result` -> `NEXT_LOT` -> `complete`)**:
   - At auction start and when the next lot belongs to a new set, the server schedules an introduction. It runs the 1000 ms lot interval only after the introduction ends and the phase is live.
   - `START` is additionally guarded server-side: the host must have claimed a franchise first (`HOST_TEAM_REQUIRED`), and `hasValidAuctionSetup` must pass (non-empty pool/teams, valid mode/clock/purse/retained settings — `INVALID_AUCTION_SETUP`). Guests hitting a guard get the `ERROR` message and the room stays in the lobby.
   - Every valid `BID` resets the countdown to `bidSeconds`. A team that already `PASS`ed on the current lot stays out for that lot until the next lot opens (`passedTeamIds` is per-lot).
   - **Smart Pass Resolution**: When a team `PASS`es (`PASS` action):
     - If `leaderId !== null` and every other eligible active team has passed (or cannot afford / has full squad), the lot resolves immediately as `SOLD` to `leaderId` without forcing players to sit through dead timer seconds.
     - If `leaderId === null` and every eligible active team has passed, the lot resolves immediately as `UNSOLD`.
   - When `phase === 'result'`, server schedules `NEXT_LOT` after `2600ms`.
   - **Host settings are changeable live** (`SET_MODE` / `CONFIGURE_PURSE` / `CONFIGURE_RETAINED_PRICES` / `CONFIGURE_CLOCK`, host-only at any phase; same-mode `SET_MODE` is a no-op). Semantics: clock applies immediately (current countdown shifts by the delta, custom `openSeconds`/`bidSeconds` clamp 3–60s); purse edits preserve spend (`remaining = newPurse − spent`, floored at 0); retained re-pricing and pool-size changes touch only unstarted lots (pool resize trims/extends the tail, preserving started lots and accelerated-round copies); switching mode resets to the lobby.
   - **Set allocation and nomination**. Mini keeps the official 39 sets and moves the capped sets before the uncapped sets. Scratch allocates the full 466-player pool into marquee and regular sets using a separate classification file. Capped sets precede uncapped sets. Quick (100), Standard (200) and Full (466) include all 24 marquee players. The reducer draws nominees from the active set using the room seed. See [all set rosters and classification evidence](PLAYER_SET_ALLOCATION.md). The current set roster and lot ranges appear in Upcoming.
   - **Introduction timing**. Room broadcasts include `serverTime` and, during an introduction, `introduction` with the set code, start and end timestamps, opening flag and optional pause timestamp. Clients render the overlay from those timestamps, including after reconnect. The server rejects bids with `SET_INTRODUCTION` and ignores passes while the introduction is active. Host pause freezes the sequence and resume shifts its timestamps. Reset, mode switch and room disposal clear the introduction timer.
5. **Reconnection & Persistence**:
   - Client stores `clientId` in `localStorage` (`auction_arena_client_id`) and display name (`auction_arena_player_name`).
   - On reconnect, `JOIN_ROOM` restores the user's host role and claimed franchise immediately.
   - **Hook invariants (`useMultiplayerRoom`)** — do not regress these (they caused a fresh-device join/select/bid failure):
     - `connectAndSend` must **not** depend on the `playerName` state. On a first-time device, saving the name changes state; if `connectAndSend` identity changes with it, effect cleanup closes the just-opened socket (stuck at "Connecting…", or a lobby whose taps go nowhere). The name is read via `playerNameRef` instead.
     - Session auto-join is **mount-only**; socket cleanup runs only on unmount.
     - Socket handlers ignore events from stale sockets (`wsRef.current !== ws`), so an old socket's `onclose` can never clear the new socket's timers or schedule a bogus reconnect.
     - `send()` on a dead socket triggers an immediate `JOIN_ROOM` reconnect (when a room is active) instead of silently swallowing the action.

## Entry & Lobby Flows (layered, since 2026-12-12)

The entry/lobby is a stepped flow, not one long form. All steps reuse the same WebSocket actions — this is presentation/flow only, the server protocol above is unchanged:

- **Step 1 — `EntryScreen`**: host enters only a display name to create; guest enters only the 6-character room code to connect (name comes later). Client-side validation requires a non-empty host name / exactly-6-char code; a submit lock prevents double-submit while connecting.
- **Host setup — `LobbyScreen` + `HostSetupSteps` + `LobbyProgress`**: `franchise → auction (mode/pool/purse/retained via `HostSettingsPanel`) → timer (clock presets/custom) → review → waiting`. The host's franchise claim (`SELECT_TEAM`) is required before `START` (server enforces this too).
- **Player join — `LobbyScreen` + `PlayerJoinSteps`**: `name` (sends `SET_NAME`, lobby-only, ≤24 chars server-side) `→ franchise (`FranchisePicker`) → review → waiting`. Players joining mid-auction skip straight to the live room — these steps are lobby-phase only.
- **Shared waiting lobby — `SharedWaitingLobby`** (both roles, final lobby step): Players / Settings / Rules tabs (`AuctionSettingsSummary` + read-only `HostSettingsPanel` for guests), online/claimed counts, copyable invite link + `navigator.share`, Leave, and (host only, franchise claimed) Start. Leaving the waiting lobby is not possible backwards into setup steps — use Leave/rejoin.

## Mobile Auction UI Notes
- Segmented mobile tabs (Stage / Teams / Feed & Sales) apply below the `960px` desktop breakpoint; above it all three columns render together.
- Phone-width refinements (`<= 600px`) tighten entry and lobby spacing, wrap live top-bar actions as needed, and give icon-only actions larger touch targets with clearer icon sizing. Auction tabs keep all four views reachable, and the fixed bid bar reserves space for safe-area insets. These are presentation-only changes; room actions and screen content are unchanged.
- The Settings button (top bar) opens a host-settings drawer in the live auction (bottom sheet on mobile, side drawer on desktop) reusing `HostSettingsPanel` from the lobby; guests see read-only values. The host also gets quick clock presets in the bid console. Do not duplicate `RoomChat` to achieve this; the drawer is separate from chat.
- The set introduction overlay temporarily displays the set code and name, then a countdown and start label. The existing toolbar stays available to the host.
- The auction tabs are **Stage / Upcoming / Teams / Feed & Sales**. The current-set roster + auction-sets list live **only** in the dedicated upcoming column shown by the Upcoming tab (with the set's remaining count) — they are not rendered in the Stage column or the right rail. On mobile the tab bar is the segmented nav; on desktop the same tab bar stays visible and Upcoming swaps the right rail for the upcoming column (`auction-layout.upcoming-active`).
- On the **Stage** tab, the right rail (room feed/chat, Latest Sales, Top Buys) is also visible below the lot/bid controls — the rail gets `mobile-visible` for both `stage` and `feed` tabs. The Feed tab remains as a rail-only view. Do not duplicate `RoomChat` instances to achieve this; toggling the existing rail is enough.

## WebSocket Protocol (`/ws`)

### Client -> Server (`ClientMessage`)
- `{ type: 'CREATE_ROOM', clientId, name, clockUpdates?: boolean }`
- `{ type: 'JOIN_ROOM', roomCode, clientId, name, credential?: string, clockUpdates?: boolean }` *(credential required when reconnecting an existing participant — see Room Lifecycle)*
- `{ type: 'SET_NAME', name }` *(lobby phase only)*
- `{ type: 'LEAVE_ROOM' }` *(releases the claimed franchise unless leading the current lot, revokes the credential, closes the participant's sockets)*
- `{ type: 'SELECT_TEAM', teamId: string | null }`
- `{ type: 'SET_MODE', mode: AuctionMode }` *(Host only)*
- `{ type: 'CONFIGURE_PURSE', settings: PurseSettings }` *(Host only)*
- `{ type: 'CONFIGURE_RETAINED_PRICES', settings: RetainedPriceSettings }` *(Host only)*
- `{ type: 'CONFIGURE_CLOCK', settings: ClockSettings }` *(Host only)*
- `{ type: 'START' }` *(Host only)*
- `{ type: 'TOGGLE_PAUSE' }` *(Host only)*
- `{ type: 'RESET' }` *(Host only)*
- `{ type: 'BID', lotId?: number }` *(Participant with claimed team)*
- `{ type: 'PASS', lotId?: number }` *(Participant with claimed team)*
- `{ type: 'CHAT', text: string }`
- `{ type: 'PING' }` *(keep-alive, answered with `PONG`)*

### Server -> Client (`ServerMessage`)
- `{ type: 'PRIVATE_CREDENTIAL', roomCode, participantId, role: 'host' | 'participant', credential }` *(sent once, only to the socket that created/joined; never included in `ROOM_STATE` broadcasts)*
- `{ type: 'ROOM_STATE', state: RoomState }`
- `{ type: 'CLOCK', roomCode, lotId, seconds, serverTime }` for countdown-only changes on sockets that opted in. The hook applies the server value only to a matching live lot. Join, reconnect, bid, pause, settlement and other transitions send full snapshots. Older clients continue receiving snapshots on ticks.

- `{ type: 'ERROR', code: string, message: string }` *(codes: `BAD_JSON`, `INVALID_CLIENT`, `INVALID_JOIN`, `ROOM_NOT_FOUND`, `AUTHENTICATION_FAILED`, `NOT_IN_ROOM`, `HOST_ONLY`, `HOST_TEAM_REQUIRED`, `INVALID_AUCTION_SETUP`, `SET_INTRODUCTION`, `INVALID_NAME`, `STALE_LOT`)*
- `{ type: 'PONG' }`

The browser sends the displayed lotId on each bid and pass. It increases on start and settlement, and survives lobby resets. The server rejects a mismatched value with STALE_LOT before applying the action. Legacy clients without a lotId cannot get this protection. Accepted bids restart the interval so the first second is complete.

## REST API (`/api`)
- `GET /api/health` — returns `{ ok: true }`
- `GET /api/rooms/:code` — returns room summary `{ roomCode, phase, mode, participantCount, claimedCount }` (404 if unknown)
- `GET /api/stats` — aggregate server telemetry (no token needed, no identities): `{ bootTime, uptimeSeconds, totalConnections, activePlayers, activeSockets, activeRooms, matchesCompleted, messagesPerSecond, memoryUsageMB }`
- `GET /api/stats?detail=1` — the above plus `rooms[]` live detail (`roomCode, phase, mode, lotIndex, leaderId, lastActivityAt, socketCount, participants[]` with `name, isHost, teamId, connected, joinedAt`). **Gated**: requires `Authorization: Bearer <ADMIN_TOKEN>` (or `X-Admin-Token`) when the `ADMIN_TOKEN` env var is set; when it is not set, detail is loopback-only (127.0.0.1/::1) so it works in local dev but cannot be enumerated publicly in prod. Unauthorised detail requests get `401`. Credential hashes/tokens and raw `clientId`s are never included.
- Rooms are created and mutated exclusively over WebSocket; there is no `POST /api/rooms` endpoint.

## Monitoring, Telemetry & Live Users

Four complementary views — use whichever matches the question:

| Question | Where | How |
| --- | --- | --- |
| Is the server up? How loaded is it right now? | `GET /api/stats` | `curl https://<domain>/api/stats` — uptime, connections, live players/rooms/sockets, completed matches, msg/s (5s rolling), RSS MB |
| Who is live, in which room, on which team? | `GET /api/stats?detail=1` | `curl -H "Authorization: Bearer $ADMIN_TOKEN" "https://<domain>/api/stats?detail=1"` (locally with no `ADMIN_TOKEN` set, loopback works without a header) |
| Is it healthy over time / should I restart? | Platform logs | A `[METRIC] active_players=… active_rooms=… msg_per_sec=… rss_mb=…` line is logged at most once a minute **and only while players are connected** (`ServerTelemetry.logIfActive` in `server/telemetry.ts`, driven by a 60s timer in `server/index.ts`); the boot line is `Auction Arena multiplayer server listening on …` |
| How many distinct people/devices use the app, sessions, funnels? | PostHog dashboard (your project) | Client `posthog-js` autocapture + pageview + performance, plus custom events below |
| Why did the UI crash? | Sentry dashboard (your project) | `@sentry/react` `ErrorBoundary`; `@sentry/node` on the server when `SENTRY_DSN` is set at runtime |

**Server telemetry (`server/telemetry.ts`, owned by `RoomManager`)**: `connectionOpened()` on every WS connect, `messageReceived()` on every inbound WS message (incl. `PING`), `matchCompleted()` when a room's phase transitions into `complete` (from both client actions and the lot timers). `activePlayers` counts participants with `connected: true` across all rooms; `activeSockets` counts raw sockets (one participant can hold several). All counters are in-memory — a restart resets them with the rooms.

**Client monitoring (`src/monitoring.ts`)**: `initializeMonitoring()` is called in `src/main.tsx` and the app is wrapped in `MonitoringBoundary`. Both SDKs are **lazy-loaded and fail-closed**: with no keys configured, no monitoring code ships in the bundle at all; with keys, the SDKs load as separate chunks that must never break create/join/play. Custom PostHog events (no names, codes, or credentials): `room_created` / `room_joined` (`{role}`), `auction_started`, `room_left`, `room_error` (`{code}`), `socket_reconnect_scheduled` — enough for a pageview → joined → started funnel. The production `Dockerfile` declares `ARG POSTHOG_KEY/POSTHOG_HOST/SENTRY_DSN` in its build stage so those build-time keys can be passed in (`docker build --build-arg …` or same-named platform service variables); `ADMIN_TOKEN` is runtime-only and is never a build arg.

**Env vars** (see DEPLOYMENT.md for the full table; non-technical step-by-step setup in [`MONITORING-SETUP.md`](MONITORING-SETUP.md)): `POSTHOG_KEY` / `POSTHOG_HOST` and the client half of `SENTRY_DSN` are **build-time** — `vite.config.ts` inlines them via `define` (`loadEnv(..., '')`, so *not* `VITE_`-prefixed), meaning they must be present when `npm run build` runs; setting them only at runtime does nothing until a rebuild. `SENTRY_DSN` is additionally read by the server at runtime. `ADMIN_TOKEN` is runtime-only.

## Dev & Production
- **Dev** (`npm run dev`, `scripts/dev.mjs`): starts the Node multiplayer server on `PORT=3001` and Vite on `0.0.0.0:5173`. Vite proxies `/api` and `/ws` to `http://127.0.0.1:3001`, so same-origin WebSocket works across LAN/mobile devices.
- **Prod** (`npm run server`): `server/index.ts` serves the built `dist/` static assets plus `/api/*` and `/ws`. Run `npm run build` first.
- **Runtime**: Node ≥ 22 (server executes TypeScript via `--experimental-strip-types`; see `.node-version`). Server-graph imports (`server/`, `src/domain/`, `src/data/`) must use explicit `.ts` extensions — Node ESM does not resolve extensionless paths like Vite.
- **Cleanup**: idle rooms (no sockets for 6h) are pruned automatically (10-minute sweep). Signal handling lives in `scripts/dev.mjs` only (it `SIGTERM`s its server+Vite children on `SIGINT`/`SIGTERM`); the production `server/index.ts` installs no signal handler — platforms stop it with `SIGTERM` and the process exits, dropping in-memory rooms as designed. `RoomManager.dispose()` clears room timers/cleanup interval (used by tests).

## Deployment Topology
- The app deploys as **one long-lived Node process** serving frontend + `/api` + `/ws` on `$PORT` (default 3001). See [`DEPLOYMENT.md`](DEPLOYMENT.md) for the full plan (Railway recommended; Fly.io via the committed `Dockerfile`; Render; VPS).
- **Single-instance only**: rooms/sockets/timers are in-memory (`RoomManager`). Never scale replicas and never deploy the backend to serverless (e.g. Vercel Functions) — see DEPLOYMENT.md for why.
- Restarts/redeploys drop live rooms; deploy between auctions.
- LAN testing note: if the app loads on the host but times out on phones, check the host firewall first (`sudo ufw allow 3001/tcp`) — self-connections succeed even when inbound LAN traffic is dropped.
- **CI/CD**: `.github/workflows/deploy-railway.yml` runs tests + build on push to `main` and, only if green, deploys via the Railway CLI (`railway up`, needs the `RAILWAY_TOKEN` secret). Disable Railway's native GitHub auto-deploy when using the workflow, or pushes will deploy twice. Setup/troubleshooting: [`DEPLOYMENT.md`](DEPLOYMENT.md) → “CI/CD”.

## Changelog

### 2026-12-12 — Floating scroll-to-active-player button
- `AuctionRoom`: fixed circular button at the vertical middle of the right edge (`right: 20px` desktop, `12px` at ≤640px, `top: 50%` with `translateY(-50%)`) that switches mobile to the Stage tab and smooth-scrolls the active player card into view. Hidden while the squad drawer, All Squads overlay, or host-settings drawer is open so it never covers their controls.
- Mobile Feed tab label shortened from “Feed & Sales” to `Feed (n)` so all four tabs (Stage / Teams / Upcoming / Feed) stay readable on narrow screens.

### 2026-12-12 — Telemetry wired up (foundation commit was dead code)
- The monitoring foundation commit (`faca476`) added `server/telemetry.ts` + `src/monitoring.ts` and the PostHog/Sentry deps but **never wired them in** — nothing imported `ServerTelemetry`, and `main.tsx` never called `initializeMonitoring()`, so no telemetry actually flowed. (Locally the build also failed until `npm install`/`npm ci` was re-run, since `node_modules` predated the new deps.)
- Server: `RoomManager` now owns a `ServerTelemetry` (connections, inbound messages, completions on entering `complete`), exposes `getTelemetrySnapshot()` / `getLiveSnapshot()`, and `server/index.ts` serves `GET /api/stats` (aggregate public; `?detail=1` live rooms/users gated by `ADMIN_TOKEN`, loopback-only when unset), emits the throttled `[METRIC]` log line, and optionally inits `@sentry/node` when `SENTRY_DSN` is set. See “Monitoring, Telemetry & Live Users”.
- Client: `main.tsx` calls `initializeMonitoring()` and wraps the app in `MonitoringBoundary`; `useMultiplayerRoom` emits `room_created`/`room_joined`/`room_left`/`room_error`/`socket_reconnect_scheduled`. SDKs are dynamic-imported so unset keys ship zero monitoring code and set keys load as lazy chunks (main bundle unchanged). New `tests/telemetry.test.ts`. Tests: 31 passing; production build passes (with and without dummy monitoring keys).

### 2026-12-12 — Layered multiplayer lobby flows + per-room credentials
- Entry is now stepped: `EntryScreen` (host name-only / guest code-only) → `LobbyScreen` host steps (`HostSetupSteps`: franchise → auction → timer → review) or player steps (`PlayerJoinSteps`: name → franchise → review) → `SharedWaitingLobby` (Players/Settings/Rules, invite share, host Start). New components: `HostSetupSteps`, `PlayerJoinSteps`, `LobbyProgress`, `FranchisePicker`, `AuctionSettingsSummary`, `SharedWaitingLobby`.
- Server/client credential auth: `PRIVATE_CREDENTIAL` handshake, SHA-256-hashed server-side, `credential` on `JOIN_ROOM` reconnects, `SET_NAME` (lobby-only name correction) and `LEAVE_ROOM` (release + revoke) messages, host-franchise and valid-setup guards on `START`. Tests grew to cover impersonation, leave/revoke, disconnect-claim retention, and host non-transfer.

### 2026-12-11 — IPL 2027 PBKS/GT trade data update
- `src/data/ipl2027.json` refreshed for the PBKS/GT trades (data-only; pool/retained/scoring derivations unchanged).

### 2026-12-11 — Mobile navigation tab icons
- `src/styles.css` only: fixed-size (18px tab / 20px icon-action) SVG icons in mobile section/auction tabs and top-bar icon buttons, 44px touch targets preserved, no layout or behaviour change.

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

## Final rank reactions

On completion, close live drawers and return to the top so every participant sees their own result. All clients derive ranks from the same room snapshot. A missing video keeps the caption visible. Mobile result cards wrap names and show the full roster with a separate price column.

The bid console and compact bar share the same per-franchise pass selector and display the server countdown even for guests. The compact bar also covers mobile tabs where the stage is hidden. Pause freezes the displayed clock. Only the host can change it.

After building, run `node --experimental-strip-types scripts/check-multiplayer.mjs` with Playwright Chromium available (or set PLAYWRIGHT_MODULE as below). It opens three independent browser sessions against a temporary local server, shortens the test room to three lots after setup validation and checks passes, timing, reconnects and final standings.

AuctionRoom lazy-loads AuctionResults only at completion. RankMeme uses the shared analytics team order, including existing tie breaks, and shows the local participant?s team first. Spectators start on the highest ranked team. One keyed player is mounted at a time. Switching pauses the old clip and starts muted where allowed. Reduced motion disables autoplay and the winner animation. Text reactions remain available without assets. Sharing uses only the team, place, team count, average rating, caption and home URL.

Track licensed clips in public/memes/ and rebuild. Vite warns for each slot without a nonempty MP4 or WebM in dist/memes/. Docker copies this directory with dist. The selected rank tries MP4 first, then the same filename with .webm on media error. Both support byte ranges. A Play button works before metadata arrives, including when reduced motion disables autoplay. If both sources fail, the caption remains and sharing stays available. The matching Instagram reference IDs are listed for editorial context only.

| File | Reference |
| --- | --- |
| first.mp4 | DMrToBD0C9G |
| second.mp4 | DagC5BchO9A |
| middle.mp4 | DB_LJ2RtEyA |
| third-last.mp4 | DSsY6k7jaYE |
| second-last.mp4 | DEUPIYhBbyE |
| last.mp4 | C1HYLejt4zA |

server/memes.ts streams local files with byte ranges and returns 404 for missing clips. No additional multiplayer messages or server ranking data are used. For a solo auction the participant wins. Two participants receive first and last. Run node --experimental-strip-types scripts/check-results.mjs after the production build for responsive layout and playback checks. The test accepts PLAYWRIGHT_MODULE as a module specifier for an existing Playwright installation and uses synthetic media.
