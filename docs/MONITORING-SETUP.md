# Production monitoring

The site works without analytics, error reporting or administrator access. Keep one Railway replica. Schedule restarts between auctions because rooms live in memory. Never paste credentials into chat, logs, screenshots, public files or command arguments.

## Activate only after approval

1. In PostHog, use an existing project or a free Product Analytics project. Check usage limits and leave paid features off. In project settings copy the project token (phc_ prefix) and the ingestion host shown by the JavaScript installation page. Do not use a personal key or add a snippet.
2. In Sentry, select or create React and Node projects within your plan. Open each project's Settings, Client Keys (DSN) and copy the public DSN. Skip replay, tracing and source uploads. Use a shared project only if needed.
3. In Railway open the production service, Variables. Set the values below and review the staged changes. Generate ADMIN_TOKEN with a password manager using at least 32 random bytes. Store it in a secret vault and Railway only. Rotate immediately if disclosed.
4. Use an approved build that contains these changes. Rebuild and deploy once between auctions. Changing browser settings requires rebuilding. A server-only restart cannot update compiled settings. Railway uses Dockerfile build arguments for browser settings. For local development leave all values empty. Vite dev and tests disable browser monitoring. A production preview uses the settings compiled into its bundle.
5. Verify with consenting test users before reporting success. To disable, clear the corresponding variables including legacy fallback values and rebuild. Avoid sending real exceptions during testing.

| Variable | Scope | Value |
| --- | --- | --- |
| POSTHOG_KEY | Build | Project token |
| POSTHOG_HOST | Build | https://us.i.posthog.com (default) or https://eu.i.posthog.com matching the project |
| SENTRY_FRONTEND_DSN | Build | React project DSN |
| SENTRY_BACKEND_DSN | Runtime | Node project DSN |
| SENTRY_DSN | Both | Legacy fallback when either corresponding setting is empty. Leave blank for independent control. |
| ADMIN_TOKEN | Runtime only | Secret for both stats endpoints |
| NODE_ENV | Runtime | production in Docker |

## Verification

- GET /api/health must return 200 without credentials. Use this endpoint for uptime checks. GET /api/stats and GET /api/stats?detail=1 must return 401 without credentials, even on loopback or if ADMIN_TOKEN is missing. In a trusted HTTPS client use its secret store to send Authorization with the Bearer scheme or X-Admin-Token. Expect 200 with a valid token. Never put it in a URL. Detail includes names and room codes and is for operators only.
- Aggregate counters include activePlayers, activeRooms, activeSockets (attached room sockets), totalConnections, matchesCompleted, uptimeSeconds, memoryUsageMB and the five-second messagesPerSecond rate. Counters reset on restart. Inspect Railway [METRIC] logs for load while players are connected.
- Open a fresh browser profile. Before opting in there should be no PostHog requests. Check the optional analytics box on the entry page, then create a room. Use a second consenting browser for one invalid join and one valid join. Claim teams and start, pause, resume, reconnect and finish an auction. Check PostHog activity for one room_created, room_join_failed, room_joined, auction_started and auction_completed. Check participants against claimed teams. Verify room_left for explicit leave, unexpected_disconnect for a lost active socket and connection_failed for failed connection attempts. A host offline at transition time cannot emit that metric. Compare with server counters for full completion coverage.
- Inspect outgoing payloads with disposable test data. Do not retain network exports. Confirm no names, URL parameters, chat, tokens or credentials. Uncheck the box to stop new events and remove the browser identifier. Existing records remain subject to project retention. Configure provider retention, region and data access before launch. Review local consent and disclosure obligations for IP processing, browser storage and separately enabled error diagnostics.
- Test a synthetic browser error and an isolated disposable Node process in staging with the matching DSNs. Check Sentry Issues for Application error, exception category and numeric line information. Verify request headers, URLs, breadcrumbs and raw messages are absent. Never crash the live auction server. Error reporting is independent of analytics consent.
- Investigate missing events by checking build-time variables, consent, blocking extensions, project region and provider quotas. Never bypass user preferences. The Capture API receives a network IP and may derive country. No raw referrer, location or user agent is added to the event payload.

## Dashboard recipe

Create an Auction Arena Production dashboard. Use unique distinct IDs on $pageview by day, week and month. Break down pageviews by returning, source, device and country when available. Count room_created, auction_started and auction_completed events. Graph average participants on starts. Use a unique-browser funnel from $pageview to room_created. For completion use completed events divided by starts in the same period. This is an approximate period ratio because auctions can cross boundaries and disconnected hosts can miss transitions. Use visit_ended.duration_seconds for document lifetime, including background time. A reload begins another visit. Abrupt closes may lose the end event. Returning means the same stored browser ID was previously seen. Static SEO documents do not run analytics.

## Offline browser regression

Use a clean shell with no real settings and Playwright Chromium available. Set PLAYWRIGHT_MODULE to an existing Playwright module URL if needed. The test intercepts external requests. In PowerShell run

```powershell
$env:POSTHOG_KEY='phc_local_test_only'
$env:POSTHOG_HOST='https://us.i.posthog.com'
$env:SENTRY_FRONTEND_DSN='https://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa@errors.invalid/1'
npm.cmd run build
node --experimental-strip-types scripts/check-monitoring.mjs
```

Close that shell and rebuild without the dummy settings. Never publish the test build.

## Optional — Add the watchdog (UptimeRobot emails you if the site dies)

1. Go to **uptimerobot.com** → Sign up → **Add New Monitor**.
2. Type **HTTP(s)**, give it a name like `Auction Arena`, URL = `https://YOUR-DOMAIN/api/health`, interval **5 minutes** (free tier), → Create.
3. Confirm the alert email address it shows (your account email) — that's where the "down" email goes.
4. Test it once: the monitor's first check should show **Up**. *(To test the email path you can pause the monitor — the "paused" notice is *not* a down alert, so don't rely on that; simply trust the confirmed email.)*
