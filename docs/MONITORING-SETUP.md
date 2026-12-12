# Monitoring Setup Guide — for non-technical users

**Goal:** after following this guide, you (a human, not a developer) will be able to answer
these questions about your Auction Arena website at any time:

1. Is the website up, or is it down?
2. How many people are using it right now, and in which rooms?
3. Did anyone get an error/crash while using it?
4. Did *something* break that I need to fix by restarting or redeploying?

You do **not** need to know programming for this guide. Just follow the steps in order,
copy-paste values where told, and tick things off.

> **How long:** about 30–45 minutes the first time. Most of it is creating free accounts
> and copying two keys into Railway.

---

## Words used in this guide (plain English)

| Word | Means |
| --- | --- |
| **Server** | The computer program that runs your website (it lives on Railway, 24×7) |
| **Deploy / redeploy** | Publishing the website to the internet / publishing a fresh copy. Redeploying restarts the server (live rooms are lost, so redeploy **between** auctions) |
| **Environment variable** | A setting stored on Railway (not in the code). Example: a password-like token. In Railway: service → **Variables** tab |
| **Token** | A long random password. Your `ADMIN_TOKEN` is the password for viewing live-user details |
| **API key / Project key** | A code that identifies *your* project to a service like PostHog. It looks like `phc_xxxx…`. This one is safe to be inside a website (by design — see Safety rules) |
| **DSN** | A long address-code that tells the website where to send error reports (Sentry). Also safe to be inside a website by design |
| **Build / build-time** | When Railway prepares (builds) the website files before publishing. Some settings are *printed into* the website at build time (PostHog key, Sentry DSN) — changing those ✔ needs a fresh redeploy to take effect |
| **Dashboard** | A web page with charts/live numbers (PostHog, Sentry, Railway all have dashboards) |
| **Health check** | An automatic "are you alive?" ping to `https://YOUR-DOMAIN/api/health` |
| **Replica** | A copy of the server. You must run exactly **1** — rooms live in memory, copies would split players into different rooms that can't see each other |

---

## The 4 tools, and what each one does for you

| Tool | One-line job | Cost assumption |
| --- | --- | --- |
| **Railway** | Hosts the website. Also holds the settings below | Hobby usage billing (check your usage page) |
| **Built-in `/api/stats`** | Live counters from the server itself: players online, rooms open, memory, uptime | Free — already built into the app |
| **PostHog** | Counts people: visits, rooms created/joined, auctions started | Free tier with monthly event quota (check usage in your project) |
| **Sentry** | Error reports: if the app crashes for a user, you get the report | Free tier with monthly event quota (check usage) |
| **UptimeRobot** | Watchdog: pings your site every few minutes and emails you if it's down | Free tier is enough |

You mainly need accounts for **PostHog**, **Sentry**, and **UptimeRobot**. Railway you already have.

### Before you start — checklist

- [ ] Your site's public address, written like `https://your-app.up.railway.app` (call it **YOUR-DOMAIN** below)
- [ ] Login access to that Railway project
- [ ] A safe place to paste secrets temporarily (a private note on your own device — not a shared chat)
- [ ] About 30 minutes, ideally *between* auctions (redeploying drops live rooms)

---

## Part 1 — Create PostHog (counts your users)

1. Go to **posthog.com** → Sign up (free) → create a project named e.g. `Auction Arena`.
   If it asks **US Cloud or EU Cloud**, pick one and **remember which** — Part 4 needs the matching address.
2. In the left sidebar click the **gear / Settings** icon → **Project** settings.
   Find **Project API Key** — it starts with `phc_`. Copy it. *(This goes into Railway as `POSTHOG_KEY`.)*
3. Note your host address:
   - US Cloud → `https://us.i.posthog.com`
   - EU Cloud → `https://eu.i.posthog.com`
   *(This goes into Railway as `POSTHOG_HOST`. Picking the wrong one means events silently go nowhere.)*

What PostHog will record automatically once connected: page visits, clicks, and these named events from the app — `room_created`, `room_joined`, `auction_started`, `room_left`, `room_error`, `socket_reconnect_scheduled`. No player names or passwords are sent.

---

## Part 2 — Create Sentry (reports crashes/errors)

1. Go to **sentry.io** → Sign up (free) → **Create Project**.
2. When asked for a platform, choose **JavaScript** (or **React** if offered).
3. The wizard shows a **DSN** — a long address starting with `https://`. Copy the whole thing.
   *(If you closed the wizard: **Settings** (gear, top-right) → **Projects** → your project → **Client Keys** — the DSN is listed there.)*
4. *(This goes into Railway as `SENTRY_DSN`. The same value is used for both the website and the server — that's intended.)*

---

## Part 3 — Make your ADMIN_TOKEN (the password for live-user details)

This token is the **only real secret** in this guide. Anyone who has it can see display names
of players currently online. Make it long and random — don't reuse a password you use elsewhere.

Easiest safe ways:

- **Terminal (Mac/Linux):** open Terminal, run `openssl rand -hex 32`, copy the output.
- **Windows:** open PowerShell, run
  `[Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32)).ToLower()`
- Or use a password-generator app on your own device (32+ characters, letters+numbers+symbols).

Save it somewhere private. *(This goes into Railway as `ADMIN_TOKEN`.)*

---

## Part 4 — Put the settings into Railway

1. Open **railway.app** → your project → click your **service** (the app).
2. Open the **Variables** tab → **+ New Variable** for each row below:

   | Name (type exactly) | Value |
   | --- | --- |
   | `ADMIN_TOKEN` | The token from Part 3 |
   | `POSTHOG_KEY` | The `phc_…` key from Part 1 |
   | `POSTHOG_HOST` | The host matching your PostHog cloud (Part 1, step 3) |
   | `SENTRY_DSN` | The DSN from Part 2 |

3. Open the service **Settings** tab and confirm:
   - **Healthcheck Path** = `/api/health`
   - **Replicas / instances = 1** (never more — see glossary)

> ⚠️ `POSTHOG_KEY`, `POSTHOG_HOST`, `SENTRY_DSN` are **build-time** settings: they are printed
> into the website files when Railway builds it. `ADMIN_TOKEN` is read by the running server.
> If you change a build-time key later, you must redeploy (Part 5) or nothing changes.

---

## Part 5 — Redeploy (so the settings take effect)

1. Railway → your service → **Deployments** tab → **⋯ menu on the latest deployment → Redeploy**
   (or simply push any new commit to `main` — CI redeploys automatically).
2. Wait until the deployment shows **healthy/success** (usually a few minutes).
3. Do this **between auctions** — redeploying ends any room currently in progress.

---

## Part 6 — Check everything works (do all five)

Replace `YOUR-DOMAIN` with your real address (e.g. `your-app.up.railway.app`).

| # | Check | How | Expected result |
| --- | --- | --- | --- |
| 1 | Site is alive | Open `https://YOUR-DOMAIN/api/health` in a browser | Page shows `{"ok":true}` |
| 2 | Built-in counters | Open `https://YOUR-DOMAIN/api/stats` in a browser | A page of numbers (`activePlayers`, `activeRooms`, `uptimeSeconds`, …) — no login needed, and no names shown |
| 3 | Live-user detail is locked | Open `https://YOUR-DOMAIN/api/stats?detail=1` in a browser | An error like `401 … Admin token required` — **this is correct**, it proves strangers can't see your players |
| 4 | PostHog receives events | PostHog → **Events** page (live feed). On your phone, open the site and **create a room** | Within ~1–2 minutes you see `$pageview`, then `room_created`. Nothing after 5 minutes → see Troubleshooting |
| 5 | Sentry receives errors | On a laptop browser open your site → press **F12** → **Console** tab → paste `setTimeout(() => { throw new Error('test') })` and Enter. Then check **sentry.io → Issues** | A new issue titled `test` appears (you can delete/resolve it after). Nothing → see Troubleshooting |

**Seeing the actual live user list** (only you, with your token):

- Mac/Linux terminal:
  `curl -H "Authorization: Bearer YOUR_ADMIN_TOKEN" "https://YOUR-DOMAIN/api/stats?detail=1"`
- Windows PowerShell:
  `curl.exe -H "Authorization: Bearer YOUR_ADMIN_TOKEN" "https://YOUR-DOMAIN/api/stats?detail=1"`

You'll see each live room with its players' display names, teams, and connected/not-connected status. Refresh the command to update.

---

## Part 7 — Add the watchdog (UptimeRobot emails you if the site dies)

1. Go to **uptimerobot.com** → Sign up → **Add New Monitor**.
2. Type **HTTP(s)**, give it a name like `Auction Arena`, URL = `https://YOUR-DOMAIN/api/health`, interval **5 minutes** (free tier), → Create.
3. Confirm the alert email address it shows (your account email) — that's where the "down" email goes.
4. Test it once: the monitor's first check should show **Up**. *(To test the email path you can pause the monitor — the "paused" notice is *not* a down alert, so don't rely on that; simply trust the confirmed email.)*

---

## Part 8 — Using this on auction day

**Before the auction**
- [ ] Open `https://YOUR-DOMAIN/api/stats?detail=1` with your token (Part 6). If players from a previous session are still in rooms, know that a redeploy would end their rooms — deploy only when `activeRooms` is 0.
- [ ] Glance at PostHog **Events** and Sentry **Issues** — any red/new errors since last time?

**During the auction** (open these in tabs, refresh as needed)
- Railway → service → **Logs**: every minute while people play you'll see a line like
  `[METRIC] active_players=8 active_rooms=1 msg_per_sec=3 rss_mb=112`. Silence when nobody plays is normal.
- `/api/stats?detail=1` (with token): who's online, in which room, on which team, connected or dropped.
- PostHog **Events**: `room_joined`, `auction_started` arriving = the funnel is flowing.
- Sentry **Issues**: anything new = a crash you should look at after the auction.

**After the auction**
- PostHog: how many distinct people joined (`room_joined` events / unique users), how many auctions started.
- Sentry: resolve or note any new issues.
- Railway usage page: roughly how much the day cost.

**Numbers that mean "pay attention"** (baseline when idle is ~100–125 MB memory):

| What you see | What it probably means | What to do |
| --- | --- | --- |
| `rss_mb` keeps climbing past ~400 during one evening | Server memory leak or stuck rooms | Restart/redeploy **after** the auction; note it down |
| UptimeRobot "down" email | Server process died or Railway hiccup | Open Railway logs/deployments; redeploy if needed |
| PostHog lots of `room_error` with `AUTHENTICATION_FAILED` | Players stuck (expired/old invite links, second-tab confusion) | Check Sentry/contexts; remind players to use a fresh link |
| Lots of `socket_reconnect_scheduled` | Connections dropping (player network or proxy timeout) | Usually passes; if constant, check Railway service events |
| `msg_per_sec` sustained very high (100+) | Something spamming the server | Look at logs; consider restarting between auctions |

---

## Part 9 — "Something looks wrong" troubleshooting

| Symptom | Most likely cause | Fix |
| --- | --- | --- |
| PostHog shows nothing after creating a room | Keys were set *after* the last deploy, or wrong cloud host | Re-check `POSTHOG_KEY`/`POSTHOG_HOST` in Railway (Part 4), then **redeploy** (Part 5). Try a phone/private window (ad-blockers can block PostHog) |
| Sentry test error doesn't appear | DSN not present at build time | Re-check `SENTRY_DSN` in Railway, **redeploy**, repeat Part 6 check 5 |
| `?detail=1` with token still says 401 | Token typo (extra spaces/special chars) or the wrong token | Copy the Railway `ADMIN_TOKEN` value again exactly; no quotes needed around it |
| `?detail=1` works in your browser with **no** token | `ADMIN_TOKEN` is not set on Railway (detail then allows your own machine only — still lock it down) | Set `ADMIN_TOKEN` in Part 4; verify from your phone on mobile data that it now refuses without a token |
| Site loads but stats claim 0 players while a friend is in a room | Friend's connection dropped, or you pasted the wrong domain (staging vs prod) | Refresh stats; confirm the domain; check the friend's reconnect banner in the app |
| PostHog/Sentry fine, but UptimeRobot says down | Health endpoint blocked/wrong URL | URL must be exactly `https://YOUR-DOMAIN/api/health` and return `{"ok":true}` in your browser |
| Everything was fine, then broke right after a deploy | Bad deploy, or a redeploy mid-auction ended rooms | Railway → Deployments → redeploy the previous version (rollback); rooms lost either way, so redeploy between auctions |

---

## Part 10 — Safety rules (which keys are secret?)

- 🔴 **Keep secret: `ADMIN_TOKEN`.** It is the password to your live player list. Never put it in
  code, GitHub, screenshots, or group chats. If you shared it by accident: change it in Railway
  Variables (Part 4) — that's the whole fix.
- 🟢 **Safe to be public: PostHog `phc_…` key and Sentry DSN.** They end up inside the website
  files by design; they only let browsers *send you* events/errors, they grant no access to
  your accounts. Don't reuse them as passwords anywhere.
- Player display names are visible to anyone with the token while a room is live — that's the
  trade-off of the live view, and why the token matters.
- PostHog also records page addresses like `…?room=K7M9P2` and button clicks (autocapture).
  Fine for a friends-and-community launch; revisit if room codes ever become sensitive.

---

## Quick reference card

```
Variables (Railway → service → Variables):
  ADMIN_TOKEN   = <your long random token>          (secret — Part 3)
  POSTHOG_KEY   = phc_…                              (Part 1)
  POSTHOG_HOST  = https://us.i.posthog.com  OR  https://eu.i.posthog.com   (match your PostHog cloud)
  SENTRY_DSN    = https://…@o….ingest.sentry.io/…   (Part 2)
Settings: Healthcheck Path = /api/health · Replicas = 1 · After changing keys → Redeploy

Check:        https://YOUR-DOMAIN/api/health        → {"ok":true}
Counters:     https://YOUR-DOMAIN/api/stats         → numbers, no names
Live users:   https://YOUR-DOMAIN/api/stats?detail=1  + Authorization: Bearer <ADMIN_TOKEN>
People:       posthog.com → Events / Insights
Crashes:      sentry.io → Issues
Watchdog:     uptimerobot.com → monitor on /api/health every 5 min
```

*Developer detail lives in [`ARCHITECTURE.md`](ARCHITECTURE.md) → “Monitoring, Telemetry & Live Users”
and [`DEPLOYMENT.md`](DEPLOYMENT.md) → “Environment variables / Operations”.*
