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
   - Every valid `BID` resets the countdown to `bidSeconds` and clears `passedTeamIds`? Wait: if a team already `PASS`ed on the current lot, they stay out for that lot until the next lot opens.
   - **Smart Pass Resolution**: When a team `PASS`es (`PASS` action):
     - If `leaderId !== null` and every other eligible active team has passed (or cannot afford / has full squad), the lot resolves immediately as `SOLD` to `leaderId` without forcing players to sit through dead timer seconds.
     - If `leaderId === null` and every eligible active team has passed, the lot resolves immediately as `UNSOLD`.
   - When `phase === 'result'`, server schedules `NEXT_LOT` after `2600ms`.
5. **Reconnection & Persistence**:
   - Client stores `clientId` in `localStorage` (`auction_arena_client_id`) and display name (`auction_arena_player_name`).
   - On reconnect, `JOIN_ROOM` restores the user's host role and claimed franchise immediately.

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
- **Cleanup**: idle rooms (no sockets for 6h) are pruned automatically; the server process handles `SIGINT`/`SIGTERM` to shut down child servers cleanly.
