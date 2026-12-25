# Krikbuzz Live - Architecture & Scaling Notes

## System Overview
- **Frontend (PWA):** Vanilla HTML/CSS/JS broadcast UI (`public/`), native WebSocket client with jittered exponential backoff, modular insight widgets (`match-insights.js`, `match-extras.js`, `theme-pro.css`, `layout-pro.css`, `media-avatars.js`), and cache-versioned Service Worker (`sw.js`).
- **Backend API & WS Hub:** Node.js + Express + native `ws` server. Enforces JWT Bearer auth and role checks on the server.
- **Data Layer:** PostgreSQL (`pg`) for durable users, matches, monotonic ball logs, predictions, chat messages, and innings summaries (with local fallback store for zero-dependency dev).
- **Realtime & Caching:** Redis (`ioredis`) Pub/Sub fans out each new delivery across API instances, and a Redis Sorted Set caches the latest `500` balls per match (`ZADD` / `ZRANGEBYSCORE`) for fast reconnect replay.
- **AI Layer:** Deterministic scorecard engine computes every run, wicket, over, strike rate, and bowling figure from stored balls. The `Ask the Match` prompt passes only this verified fact sheet and instructs the model to refuse missing stats.
- **Push Alerts:** VAPID Web Push sends live wicket notifications to subscribed browsers without polling.

## Production Incident Postmortem (Railway OOM Fix)
- **Symptom:** After the always-live `demo` simulator accumulated `57,500+` ball rows in PostgreSQL, Node crashed with `FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory` at ~416 MB RAM during startup/scorecard reads.
- **Root Cause:** Unbounded `getBallsSince(matchId, 0)` loaded the entire historical ball table into memory on every call. A secondary race occurred when overlapping simulator ticks briefly emitted extra balls before an innings transition finished.
- **Fix:**
  1. Bounded `getBallsSince()` in both `PostgresStore` (subquery `ORDER BY seq DESC LIMIT $2` then re-ordered `ASC`) and `FileStore` to cap reads at `400` recent rows.
  2. Added a `_ticking` overlap lock in `src/engine/simulator.js` so ticks never run concurrently.
- **Result:** Memory stabilized well below the container heap limit with continuous live streaming (`Seq #58,000+`).

## Reconnect & Gapless Replay
1. Every emitted ball carries a strictly increasing integer `seq` per match.
2. Clients track `lastSeq` and reconnect to `/ws?matchId=<id>&since=<lastSeq>` using jittered exponential backoff.
3. On reconnect, the server serves missed balls (`seq > lastSeq`) from the Redis Sorted Set cache (falling back to bounded PostgreSQL query if older), then attaches the socket to the live Pub/Sub stream.

## Preventing AI Hallucinations
- The LLM never queries raw chat or guesses statistics.
- `computeScorecard()` computes exact deterministic totals, batters, bowlers, fall of wickets, and over summaries from stored deliveries.
- The prompt enforces strict grounding: if a requested stat is absent from the fact sheet (e.g., player birthdates, pitch weather, or historical tournament records), the model explicitly refuses.

## What Breaks First at 100,000 Concurrent Fans
1. **Single-process WebSocket fan-out & memory/FD limits:** 100k TLS sockets exceed one Node instance's memory and event-loop budget. Fix: Horizontal WS gateway fleet behind an L4/L7 load balancer, sharded across multiple nodes subscribed to Redis Pub/Sub (or NATS/Kafka) per `matchId`.
2. **Database read storms on reconnect spikes:** After a wicket or network blip, tens of thousands of clients requesting `since=` simultaneously can hammer PostgreSQL. Fix: Serve replays strictly from Redis Sorted Sets/CDN edge caching (`Cache-Control` short TTL on `/scorecard` and `/balls`) plus connection pooling (`PgBouncer`).
3. **Simulation & AI rate limits:** Broadcasting raw LLM calls per fan fails immediately. Fix: Generate innings summaries once per transition and cache answers for identical popular questions; isolate the match simulator into a dedicated single-leader worker process.
4. **Broadcast backpressure:** Slow mobile sockets can buffer outbound frames and blow up heap memory. Fix: Monitor `ws.bufferedAmount`, drop stale frames / force reconnect with `since=lastSeq`, and keep `/api/metrics` alerting wired to p95 fan-out latency.
