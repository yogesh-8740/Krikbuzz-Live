# Krikbuzz Live

A real-time, mobile-first cricket match centre with sub-second WebSocket fan-out, race-free reconnect replay, over-by-over predictions & leaderboard, AI-moderated fan chat, non-blocking AI commentary, and strictly grounded "Ask the match" Q&A.

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Optional: add GEMINI_API_KEY (or GROQ_API_KEY / OPENROUTER_API_KEY) in .env
npm start
```

Open **http://localhost:3000** in your browser.
If `DATABASE_URL` and `REDIS_URL` are omitted locally, Krikbuzz Live automatically runs with atomic JSON file persistence (`./data/store.json`) and in-memory Pub/Sub so you can test in seconds.

### Multi-Instance Production Stack (PostgreSQL + Redis + 2 API Instances + Nginx)

```bash
docker compose up --build
```

Open **http://localhost:8080** — Nginx load-balances HTTP and `/ws` across `api-1` and `api-2`, with Redis Pub/Sub fanning out every ball, commentary update, chat message, and leaderboard change across both instances (`G1`).

## Test Logins (Seeded Automatically)

| Role | Email | Password |
| :--- | :--- | :--- |
| **Admin** | `admin@krikbuzz.live` | `AdminPass123!` |
| **Fan** | `fan@krikbuzz.live` | `FanPass123!` |

You can also create new fan accounts via the UI or `POST /api/auth/signup` (server always assigns `role: "fan"`).

## Running Tests

```bash
# Unit tests (scorecard math, legal balls, predictions, rate limit, moderation, grounding)
npm run test:unit

# Full API contract + 50 concurrent WebSocket clients (<1s latency + reconnect replay)
BASE_URL=http://localhost:3000 npm run test:contract
```

## Feature Status

| Requirement | Status | Implementation Notes |
| :--- | :--- | :--- |
| **M1** Auth & server-side roles | Done | JWT Bearer auth, `bcryptjs` hashing, `requireAdmin` on `POST /api/matches/:id/simulate`. |
| **M2** Live feed & scorecard | Done | Sequenced balls (`UNIQUE(match_id, seq)`), legal-ball overs, run rate, always-live `demo` simulator every 2.8s looping forever. |
| **M3** Realtime & reconnect replay | Done | Native `ws` at `/ws?matchId=<id>&since=<seq>` with race-free buffer + DB replay + dedupe. |
| **M4** Predictions & leaderboard | Done | Buckets `0-5`, `6-10`, `11+`; server-side over lock; unique constraint per fan/over; 10/3/0 scoring on over end. |
| **M5** Fan chat, rate limit & AI moderation | Done | Realtime WS chat, 5 msgs / 10s Redis sliding-window rate limit (HTTP 429), AI moderation blocking abuse (HTTP 422). |
| **M6** Grounded AI features | Done | Async non-blocking 1-line commentary from ball JSON only; "Ask the match" strictly grounded in DB Fact Sheet with refusal guardrails. |
| **M7** Product quality & A11y | Done | Mobile-first responsive UI, loading/empty/error states, ARIA live regions, skip link, keyboard focus rings. |
| **G1** 2-instance WS scaling | Done | Redis Pub/Sub (`src/services/pubsub.js`) + `docker-compose.yml` (`api-1`, `api-2`, `nginx`). |
| **G2** AI innings summary | Done | Generates 3 grounded highlights on innings completion and broadcasts over WS. |
| **Bonus** PWA offline scorecard | Done | `manifest.json`, `sw.js` app-shell cache, and `localStorage` scorecard snapshot with offline banner. |
| **Bonus** Voice "Ask the match" | Done | Browser Web Speech API (`SpeechRecognition`) mic input in the Ask AI tab. |
| **Bonus** Wicket push notifications | Done | Web Push (`web-push` + VAPID keys + `sw.js` push handler) triggered on wickets. |

## Required API & WebSocket Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ "token": "...", "user": {...} }`
- `POST /api/auth/login` `{ email, password }` → `{ "token": "...", "user": {...} }`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` → `{ "balls": [...] }`
- `WebSocket /ws?matchId=<id>&since=<seq>` → JSON messages `{ "type": "ball", "seq": <int>, ... }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }`
- `POST /api/matches/:id/ask` `{ question }` → `{ "answer": "..." }`
- `POST /api/matches/:id/simulate` (Admin only)

## AI Usage Log

- **LLM Runtime Features:** Used Gemini 2.5 Flash (with Groq/OpenRouter compatibility and deterministic grounded fallbacks) for non-blocking ball commentary, chat abuse moderation (HTTP 422), grounded match Q&A, and 3-highlight innings summaries.
- **Development Assistance:** Used AI assistance to scaffold boilerplate, verify edge cases in cricket legal-ball math and WebSocket reconnect race conditions, and draft automated contract/load tests. Every line of application logic, SQL schema, and test coverage was reviewed and validated.
