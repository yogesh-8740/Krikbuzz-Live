# Krikbuzz Live — Architecture & Engineering Trade-offs

## 1. System Architecture

```text
                       ┌───────────────────────────┐
                       │   Mobile / Desktop PWA    │
                       │ (Scorecard, Chat, Ask AI) │
                       └─────────────┬─────────────┘
                                     │ HTTPS + WSS (/ws?matchId=demo&since=N)
                                     ▼
                       ┌───────────────────────────┐
                       │    Nginx Load Balancer    │
                       └──────┬──────────────┬─────┘
                              │              │
                  ┌───────────▼──┐        ┌──▼───────────┐
                  │  API + WS 1  │        │  API + WS 2  │
                  │ (Simulator)  │        │ (Stateless)  │
                  └──┬────┬───┬──┘        └──┬────┬──────┘
                     │    │   │              │    │
            ┌────────▼┐   │   └──────┬───────┘    │
            │PostgreSQL│  │          ▼            │
            │ (Source  │  │   ┌─────────────┐     │
            │ of Truth)│  │   │ Redis PubSub│◄────┘
            └──────────┘  │   │ & RateLimit │
                          │   └─────────────┘
                          ▼
               ┌────────────────────┐
               │   LLM Provider     │
               │ (Gemini / Groq)    │
               │ • Async Commentary │
               │ • Chat Moderation  │
               │ • Grounded Ask Q&A │
               └────────────────────┘
```

## 2. Data Model (`db/schema.sql`)

- **`users`**: Stores `id`, unique lowercase `email`, `password_hash` (bcrypt), `name`, and `role` (`'fan' | 'admin'`, enforced by DB `CHECK` constraint and never writable from signup).
- **`matches`**: Tracks `id` (`'demo'`), teams, venue, `cycle` (increments on infinite demo loop), and `current_innings`.
- **`balls`**: Append-only delivery log with `UNIQUE (match_id, seq)` and index `(match_id, seq ASC)`. `seq` increases monotonically forever even across match cycles so reconnecting clients never experience sequence resets.
- **`predictions`**: Enforces `UNIQUE (match_id, user_id, cycle, innings, over_num)` at the database layer to guarantee one prediction per fan per over under concurrent requests.
- **`chat_messages`**, **`innings_summaries`**, and **`push_subscriptions`**: Persistent chat history, AI innings highlights, and Web Push endpoints.

## 3. Key Walkthrough Design Decisions

### A. How a Reconnecting Fan Gets Every Missed Ball Without Gaps or Duplicates
When a fan loses network on a train or switches cell towers, the client remembers `lastSeq` and reconnects to `/ws?matchId=demo&since=<lastSeq>`.

A naive implementation that queries Postgres first and subscribes to live events second has a race condition: any ball emitted *during* the Postgres query is lost. Krikbuzz Live eliminates this race in `src/services/wsHub.js`:
1. The socket is registered into the match room **immediately** in `replaying = true` mode with a per-socket `pendingLive` array.
2. Any live balls arriving from Redis Pub/Sub while the DB query is in flight are appended to `pendingLive`.
3. Historical balls (`seq > since ORDER BY seq ASC`) are streamed from Postgres, advancing `client.lastSentSeq`.
4. `pendingLive` is drained, skipping any ball with `seq <= client.lastSentSeq` (deduplication), and the socket flips to direct live mode (`replaying = false`).

### B. How We Stop the AI from Inventing Stats ("Ask the Match" & Commentary)
1. **Deterministic Fact Sheet (`src/engine/scorecard.js`):** The LLM never touches raw SQL or invents arithmetic. On `POST /api/matches/:id/ask`, the backend computes exact totals, strike rates, bowling economy, fall of wickets, and the last 12 deliveries from PostgreSQL into a compact JSON Fact Sheet.
2. **Strict Grounding Prompt + Zero Temperature:** The system prompt forbids extrapolation and instructs the model to refuse any question whose answer is absent from the JSON (e.g., weather, crowd size, player age, future results).
3. **Non-Blocking Commentary:** Each ball is published to WebSockets *before* calling the LLM. Commentary is generated asynchronously from that single ball's JSON only and pushed as a separate `{ "type": "commentary", "seq": ..., "commentary": "..." }` patch so LLM latency never impacts the `< 1s` ball fan-out SLA.

### C. What Breaks First at 100,000 Concurrent Fans (and How to Scale It)
1. **Single-node WebSocket memory & OS file descriptors (`ulimit`):** One Node.js process comfortably holds ~10k–30k idle sockets before GC pauses and event-loop serialization lag fan-out past 1s.
   - *Mitigation:* Horizontally scale stateless WebSocket gateway pods behind L4/L7 load balancers using Redis Pub/Sub (already implemented in `docker-compose.yml`), moving to **NATS or Kafka + dedicated fan-out workers** above ~250k sockets.
2. **Reconnect Storm on PostgreSQL (Thundering Herd):** When 30,000 fans on a mobile carrier drop and reconnect simultaneously, hitting Postgres with `SELECT * FROM balls WHERE seq > $1` saturates DB connections and CPU.
   - *Mitigation:* Cache the latest 500 balls per match in a **Redis Sorted Set (`ZADD match:demo:balls <seq> <json>`)** so reconnect replay (`ZRANGEBYSCORE`) serves from RAM in `< 2ms`, paired with jittered exponential backoff on clients.
3. **LLM Rate Limits & Cost on Fan Chat Moderation:** At 100k fans, chat spikes overwhelm external LLM quotas.
   - *Mitigation:* Run fast local regex/embedding toxicity filters first, batch or sample low-risk messages, and route only borderline messages to a small fast moderation model.

## 4. Trade-offs Made

- **Native `ws` vs. Socket.IO:** Chose native `ws` for exact contract compatibility (`/ws?matchId=<id>&since=<seq>`), lower framing overhead, and simpler load testing.
- **Single-origin PWA served by Express:** Eliminates CORS preflight overhead on mobile networks and simplifies deployment to a single always-on URL, while still keeping clean separation between `/api`, `/ws`, and `/public`.
- **PostgreSQL + Local JSON Fallback:** Supports production PostgreSQL (`DATABASE_URL`) and Redis (`REDIS_URL`) seamlessly while allowing zero-config local execution for instant onboarding.
