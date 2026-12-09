# AGENTS.md — Auction Arena Developer & Agent Context

> **Living Context File**: Update this file and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) whenever architecture, state models, WebSocket messages, UI screens, or scripts change.

## Project Vision & Phase 1 Guardrails

Auction Arena is a **real-time multiplayer IPL player auction web app** built primarily for **mobile users** (with full desktop support).

### Phase 1 Hard Rules (Do Not Violate)
1. **No AI Bidders**: Every participating franchise in an auction room is controlled by a human player. Unclaimed franchises remain vacant and do not bid.
2. **Host-Only Room Settings**: Only the room creator (`hostId`) can change auction mode, purse settings, retained starting prices, auction length, clock speed, or start/pause/reset the auction. Guests can claim/switch available franchises in the lobby, bid/pass during live lots, and chat.
3. **Shareable Room Codes & Links**: Rooms have a 6-character code (e.g. `K7M9P2`) and a shareable invite URL (`?room=K7M9P2`). Opening the link pre-fills the Join Room flow.
4. **No Player Images (Phase 1)**: Do not render player portrait `<img>` tags, photo preloads, or photo credit modals in the UI. Represent players using crisp typographic initials, country flags, role badges, category pills, and career stats. (Keep `src/data/photos*.json` untouched on disk for future Phase 2 restoration.)
5. **Mobile-First Design**: Target viewport is mobile (`360px–430px` primary, `100dvh`, `44px+` touch targets, thumb-zone sticky bid controls, bottom/segmented views for Stage / Teams / Feed) while keeping a clean multi-column desktop layout (`>= 960px`).

## Tech Stack
- **Frontend**: React 18 + TypeScript + Vite 6 + Lucide React + `flag-icons`
- **Backend**: Authoritative Node.js (`node:http` + `ws`) WebSocket + REST server in `server/`
  - In dev: Vite proxies `/ws` and `/api` to `http://localhost:3001` (same-origin WS works across LAN/mobile devices).
  - In prod: `server/index.ts` serves built `dist/` static assets plus `/api/*` and `/ws`.
- **Shared Domain**: `src/domain/auction.ts` and `src/domain/types.ts` are pure, deterministic TypeScript modules used by both the server (authoritative engine) and client (selectors, analytics, UI types).
- **Tests**: Vitest (`tests/auction.test.ts`, `tests/multiplayer.test.ts`).

## Commands
- `npm run dev` — Starts both the multiplayer server (`PORT=3001`) and Vite dev server (`0.0.0.0:5173`).
- `npm run server` — Runs the standalone Node multiplayer server (serves `dist/` in production).
- `npm run build` — Type-checks (`tsc -b`) and builds client bundle (`vite build`).
- `npm test` — Runs all Vitest test suites.

## Repository Map
- `src/domain/types.ts` — Core types (`Player`, `Team`, `RoomState`, `Participant`, `RoomSettings`, `Action`, `ClientMessage`, `ServerMessage`).
- `src/domain/auction.ts` — Pure auction state reducer, eligibility, bid ladder, early lot completion when all active teams pass, analytics.
- `src/domain/auctionFeed.ts` — Room activity & chat message types.
- `src/data/` — Official IPL 2027 dataset (`ipl2027.json`, `ipl2027.ts`, `teams.ts`, `players.ts`, `retained-valuations.json`).
- `src/hooks/useMultiplayerRoom.ts` — WebSocket client hook with auto-reconnect, persistent `clientId`, room creation/joining, and URL `?room=` handling.
- `src/App.tsx` — Entry (Create/Join), Room Lobby (Host settings + Team Picker + Share), and Mobile-first Live Auction Arena.
- `src/styles.css` — Mobile-first design system (warm paper editorial palette `#f5f2ea` + auction emerald `#155b3b` + crisp tabular typography).
- `server/roomManager.ts` — In-memory room store, server-side 1s auction clock & 2.6s lot-result advance timer, host authorization checks, reconnect handling.
- `server/index.ts` — HTTP + WebSocket server entrypoint.
- `docs/` — Detailed architecture, protocol specification, and changelog.
