# Auction Arena multiplayer audit

Base commit `7ccff69` on main. Tests used Windows, Node 24.19.0, a local Node server and headless Chromium with separate browser contexts. No Railway room or production session was used. The local build had external font requests blocked. Timing samples are local observations, not production service levels.

## Evidence and scope

- The complete Mini browser run used the regular 282-player starting pool, default clock, real introductions, real settlement delays and three independently controlled teams. GT, RR and RCB all reached 25 players, triggering normal completion. The first run took 100.015 seconds and settled 26 lots. The updated build took 115.132 seconds and settled 27 lots. Both purchased 14 players. Random draws differ. Checks compared initial balances less sales to final purses, enforced squad and overseas limits, checked per-team uniqueness and compared standings across clients.
- The updated run ranked GT first (11.2 average, ₹5.25 Cr remaining), RR second (3.7, ₹18.55 Cr) and RCB third (0, ₹7.40 Cr). Unrated players count as zero under the existing scoring rule.
- Parallel browser tests use two independent rooms on one server, with 5 and 10 browser contexts. The test starts with full Mega validation and then limits the in-memory pool to two lots per room. It exercises code and link joining, duplicate selection disabled in the UI, host controls, independent passes, simultaneous bids and passes, delayed bids, chat isolation and the accelerated round. This is a concurrency fixture, not a full-length Mega game.
- The final instrumented parallel run passed. In both rooms the first player went unsold, the second sold for ₹2.50 Cr and the first returned and sold to the host. Both delayed bids left the new lot at zero. All 15 clients showed the expected personal rank, fallback and leaderboard size. One earlier ten-client run overlapping other browser workloads produced four settlement records rather than three. That run did not capture their player IDs or the lot at each input. A missed clock and a duplicate settlement cannot be distinguished from that evidence. The added boundary assertions passed on the isolated rerun. Keep this as an open load-test observation.
- A separate deterministic reducer test passed all 466 Mega players and all 466 second-chance returns. It used a single franchise and skipped elapsed introduction time. It checks round membership and termination without real sockets.
- A network fixture used three real connections, a 450 ms inbound delivery delay on one client, forced socket termination and 1.8 seconds of Chromium offline emulation per interruption. It recovered the same participant in live, paused and completed states, then checked a completed refresh. An independent browser script also checked live and paused refreshes, guests’ timers against server values, host-first passing, keyboard activation, purchases and matching leaderboards.
- Chromium layout checks covered 320, 360, 375, 390 and 414 CSS pixels. A separate ten-team Mini snapshot checked long populated rosters, price alignment, every reaction, share text and playback with synthetic media. The test used no Instagram assets. Real iOS/Android browsers, virtual keyboards, background suspension and cellular handovers remain untested.
- Vitest passed 64 tests in seven files. The production build passed with the existing chunk warning. Browser scripts are separate checks.

The additional parallel run with timestamped phase traces overlapped the separate three-browser check. Both rooms again recorded exactly three settlements and rejected the held bid. Some transitions ran late under load. For example, the five-client room was observed entering its last result at 20.305 seconds and completion at 26.087 seconds. This 5.782-second observed gap exceeds the configured 2.6-second reveal. The sampler and server share the Node event loop. This does not isolate scheduler delay from sampling delay.

## Confirmed defects and changes

1. A bid held until the next lot raised the wrong player from zero to ₹2 Cr in both parallel rooms. The old message had no lot identity. The browser now attaches a room-local lotId to bids and passes, including keyboard and compact controls. The server rejects mismatches even across resets. Untagged legacy clients retain the previous behavior.
2. The repeating interval kept its old schedule after an accepted bid. A bid 950 ms into a second could lose a second after only 50 ms. The interval restarts only on acceptance. Fake-clock regression checks verify a full second and no extension from duplicate leader bids.
3. After reaching 200 messages the feed generated identical keys for messages in the same millisecond. A 210-message same-time reproduction retained only 190 unique keys among the last 200. The message sequence now advances independently of array length. Auto-scroll watches the latest ID. The regression covers 450 messages.
4. On non-Stage mobile tabs the compact controls showed price and time while the current player name was inside the hidden Stage. The mobile lot header now includes the name on those tabs.
5. Full state broadcasts on ticks repeatedly serialized the roster and caused unchanged team and chat components to render. The browser opts into small CLOCK updates. Other transitions retain full state. Team rows and chat use stable handlers and memoization.

## Local performance

The load probe used an ordinary host page and 14 browser WebSocket peers, split across 5- and 10-person rooms with the full Mega pool. Frames below count outgoing application payloads, excluding WebSocket and TCP overhead. Timing covers a short countdown sample. CPU is process CPU for Node and the test driver, excluding Chromium. Runs varied with machine load.

| Measure | Baseline | Updated |
| --- | ---: | ---: |
| Window | 5.060 s | 5.054 s |
| Countdown frames across both rooms | 75 | 75 |
| Bytes per frame | 305,512–307,044 | 85–86 |
| Total countdown bytes | 22,989,980 | 6,405 |
| Node process CPU in window | 673 ms | 46 ms |
| RSS at end of window | 168.9 MiB | 187.4 MiB |
| Heap used at end of window | 55.9 MiB | 75.2 MiB |
| React function fibers marked as worked per sampled commit | 38–41 | 29 |

The countdown still sends one update per second per client. The payload reduction is about 99.97% for countdown-only frames. Full snapshots remain large during bids and chat. CPU and memory measurements include harness overhead and garbage collection. The fiber counter uses React’s DevTools hook and performed-work flag, so it is a proxy for render activity, not a duration profiler.

Four fresh-context load samples in the updated run gave load-event times of 167, 74, 80 and 269 ms and first contentful paints of 1,588, 228, 276 and 424 ms. A single throttled sample at 150 ms latency, 200,000 bytes/s download and 90,000 bytes/s upload measured 3,361 ms load and 3,500 ms FCP.

The first raw burst submitted 12 bids over 10 sockets in one task. It recorded 10 bids, failing an assumption that all 12 must be accepted. The same burst with arrival tracing reproduced 10 accepted bids. CSK and MI each arrived twice consecutively, so the second bid from each was correctly ignored while leading. All 12 requests were accounted for. The accepted amounts strictly increased. Separating the final two submissions by 250 ms in a separate run yielded 12 accepted actions. Outgoing frames across both rooms including ticks were 135 and 145 respectively over approximately one second.

The traced repeat again measured 6,405 bytes across 75 countdown updates, 29 worked function fibers per sampled commit, 204 ms Node CPU in 5.052 seconds, 123.4 MiB RSS and 55.3 MiB heap at the end of the tick sample. The variation illustrates why CPU and RSS should be sampled over a longer period.

After the burst, RSS reached 202.8 MiB and was 206.1 MiB after simulated expiry, without forced GC. A separate 50-room create/disconnect check aged the test records by seven hours in batches of ten and invoked normal pruning. Socket counts and room counts returned to zero. Forced-GC heap went from 24,500,784 bytes after ten rooms to 24,636,488 bytes after fifty. No unbounded retention was demonstrated. This was not a multi-hour soak or a test of the real six-hour wait.

The final entry chunk is 516,118 bytes minified and 95,532 bytes gzipped. Results are loaded separately (8,745 / 3,337 bytes). An intermediate Rollup module inspection reported the largest rendered inputs as ipl2027.json (184,497), React DOM (133,838) and retained-valuations.json (108,724). These pre-minification module lengths are not additive final transfer sizes. The local server serves raw assets. Gzip sizes are computed, not measured over Railway.

## Remaining work

- **High** — Review the [449 missing ratings](MISSING_RATINGS.csv) before relying on scores for competitive comparisons. The current rating lookup matches normalized names to legacy profiles. Only 17 of 466 players have ratings. The missing list includes 281 auction-pool and 168 retained players. Obtain verified data separately. No scores or source records were edited.
- **High** — Measure full snapshots and socket backlogs on a sustained slow link. Consider resynchronization and bounded buffering before a high-concurrency rollout. Retire untagged legacy actions only after planning compatibility.
- **High** — Repeat the parallel test under CPU contention with timestamped client actions and lot results to investigate the isolated four-settlement observation.
- **Medium** — Profile deferring setup-only valuation data and splitting the game from the entry page. Measure time to first playable room before adopting changes. Run a longer process and browser heap soak plus physical-device keyboard testing.
- **Low** — Provide licensed first, second, middle, third-last, second-last and last MP4 files under public/memes. Captions remain the available reaction while files are absent.

## Changed files

- Server and shared protocol — `server/roomManager.ts`, `src/domain/types.ts`, `src/domain/auction.ts`.
- Browser — `src/hooks/useMultiplayerRoom.ts`, `src/components/AuctionRoom.tsx`, `src/components/RoomChat.tsx`.
- Tests and measurements — `tests/stability.test.ts`, `scripts/audit-auction.mjs`, `scripts/audit-performance.mjs`.
- Documentation — `AGENTS.md`, `docs/ARCHITECTURE.md`, `docs/MULTIPLAYER_AUDIT.md`, `docs/MISSING_RATINGS.csv`.

## Reproduction

Run `npm test` and `npm run build`. Use an existing Playwright Chromium installation, optionally setting PLAYWRIGHT_MODULE to its module URL. Run the following separately so unrelated browser loads do not compete for CPU.

```sh
node --experimental-strip-types scripts/check-multiplayer.mjs
node --experimental-strip-types scripts/check-results.mjs
node --experimental-strip-types scripts/audit-auction.mjs
node --experimental-strip-types scripts/audit-auction.mjs --parallel
node --experimental-strip-types scripts/audit-auction.mjs --network
node --experimental-strip-types scripts/audit-performance.mjs
```
