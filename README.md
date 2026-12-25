# Krikbuzz Live

Real-time T20 cricket match centre with AI-powered commentary highlights, grounded Q&A, live predictions, moderated fan chat, and broadcast-style visual analytics.

- **Live App:** https://krikbuzz-live-production-3bb60153.up.railway.app
- **Repository:** https://github.com/yogesh-8740/Krikbuzz-Live

## Demo Accounts
| Role | Email | Password |
|------|-------|----------|
| Fan | `fan@krikbuzz.live` | `FanPass123!` |
| Admin | `admin@krikbuzz.live` | `AdminPass123!` |

## Key Features
- **Live Ball-by-Ball Feed & Replay:** Native WebSocket stream at `/ws?matchId=<id>&since=<seq>` backed by Redis Pub/Sub and a Redis Sorted-Set replay cache (500 balls/match) with PostgreSQL persistence. Verified at **306 ms max latency** across 50 concurrent clients.
- **Auth & Roles:** JWT Bearer authentication (`POST /api/auth/signup`, `POST /api/auth/login`) with server-enforced `fan` and `admin` roles (`POST /api/matches/:id/simulate` is admin-only).
- **Predictions & Leaderboard:** Over-run bucket predictions (`0-5`, `6-10`, `11+`), locked once the over starts, one prediction per fan per over, scored `10` exact / `3` adjacent.
- **Moderated Fan Chat:** Rate-limited to `5 messages / 10s` (HTTP `429`) with AI toxicity moderation (HTTP `422`). Moderation executes before rate-limit quota consumption so rejected messages do not penalize clean quotas.
- **Grounded "Ask the Match" AI:** `POST /api/matches/:id/ask` answers strictly from deterministic scorecard facts computed from stored balls and refuses unrecorded stats.
- **Broadcast Dashboard & Analytics:** Full collapsible scorecard, Win Probability meter, SVG Manhattan (runs-per-over) chart, SVG cumulative Run Progression Worm, Over-by-Over summary strip, floating crowd reactions, inline SVG team flags, jersey-colored player initials avatars, and a 60-30-10 design system with a live 4-accent switcher (`Electric Blue`, `Champagne Gold`, `Emerald Teal`, `Warm Coral`).
- **PWA & Bonus Features:** Offline-capable service worker (`sw.js` with cache-busting), VAPID Web Push wicket notifications (verified live in Chrome), and `/api/metrics` observability endpoint.

## API Contract
- `GET /api/health` -> `{ "status": "ok" }`
- `GET /api/metrics` -> uptime, memory, active WS clients, instance metrics
- `POST /api/auth/signup` / `POST /api/auth/login` -> `{ "token", "user" }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` -> `{ "balls": [...] }`
- `GET /api/matches/:id/scorecard` -> computed scorecard, over summaries, batting/bowling cards
- `WS /ws?matchId=<id>&since=<seq>` -> JSON `{ "type": "ball", "seq": <int>, ... }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }`
- `POST /api/matches/:id/ask` `{ question }` -> `{ "answer": "..." }`
- `POST /api/matches/:id/simulate` (admin only)

## Local Setup
1. Install dependencies: `npm install`
2. Copy `.env.example` to `.env` and fill in your values (leave `DATABASE_URL` and `REDIS_URL` blank locally to use the in-memory/file fallback store).
3. Start server: `npm start`
4. Run unit tests: `npm test`
5. Run 50-client contract & load test against a live URL:

    $env:BASE_URL="https://krikbuzz-live-production-3bb60153.up.railway.app"
    npm run test:contract

## Environment Variables (`.env.example`)
- `PORT` (default `8080`)
- `NODE_ENV` (`production` on Railway)
- `DATABASE_URL` (PostgreSQL connection string)
- `REDIS_URL` (Redis connection string)
- `JWT_SECRET` (random signing secret)
- `GEMINI_API_KEY` (Google AI Studio API key)
- `ENABLE_SIMULATOR` (`true` for always-live `demo` match)
- `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` (Web Push wicket alerts)
- `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `FAN_EMAIL` / `FAN_PASSWORD` (demo seed logins)

## AI Usage Log
- AI coding assistance was used to scaffold Express/WS routes, Redis Pub/Sub wiring, edge-case unit tests, CSS 60-30-10 theming, and documentation.
- Runtime AI (Gemini) powers innings highlights, chat moderation (`422` rejection), and grounded `Ask the Match` Q&A strictly constrained to the computed deterministic fact sheet.
- All outputs were manually reviewed, tested locally (`npm test`, `npm run test:contract`), debugged against live Railway logs, and verified in Chrome/Incognito.
