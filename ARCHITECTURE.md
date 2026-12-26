# Krikbuzz Live — Architecture & Walkthrough Guide

This document describes the complete system architecture for **Krikbuzz Live** (Days 1–4), including components, REST and Socket.IO flows, database models, AI data grounding, and the core technical walkthrough answers.

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (client/) — React + TypeScript + Vite + Tailwind v4"]
    AuthUI["Login / Signup / Account Dashboard"]
    LiveUI["LiveMatchPage (Scoreboard · Commentary · Ask AI)"]
    Panels["PredictionsPanel · Leaderboard · FanChatPanel · AdminControlsPanel"]
    Hook["useLiveMatch (REST catch-up + single /ws Socket)"]
    Storage["localStorage (JWT)"]

    AuthUI --> Storage
    LiveUI --> Hook
    Panels --> Hook
    Hook <--> Storage
  end

  subgraph Server["Backend (server/) — Node.js + Express + TypeScript"]
    HTTP["HTTP Server"]
    MW["Helmet · CORS · JSON Parser · Centralized Error Handler"]
    AuthMW["authenticate (JWT) · authorize (RBAC)"]
    REST["REST Routes (/api/health, /api/auth, /api/matches/*)"]
    Sim["Ball Simulator (3s loop, single-loop guards)"]
    AI["AI Service (Commentary · Q&A · Fallback)"]
    Mod["Moderation Service (Rules · LLM · Fallback)"]
    IO["Socket.IO Server (path: /ws)"]

    HTTP --> MW --> REST
    HTTP --> IO
    REST --> AuthMW
    REST --> Mod
    REST --> AI
    REST --> Sim
    Sim --> AI
    Sim --> IO
    REST --> IO
  end

  DB[("MongoDB Atlas\nUsers · Matches · Balls · Predictions · ChatMessages")]
  LLM["Optional LLM Provider\n(Gemini / OpenAI-compatible)"]

  Hook -- "HTTPS JSON + Bearer JWT" --> HTTP
  Hook <-- "Socket.IO /ws (ball + chat events)" --> IO
  REST <--> DB
  Sim <--> DB
  IO <--> DB
  AI -. "Optional (timeout + fallback)" .-> LLM
  Mod -. "Optional (timeout + fallback)" .-> LLM
```

## Database Data Models

| Collection / Model | Key Fields & Constraints | Purpose |
| --- | --- | --- |
| `users` ([User.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/models/User.ts)) | `name`, unique lowercased `email`, `passwordHash` (`select: false`), `role` (`fan`/`admin`), timestamps | Auth accounts and RBAC. Public signup always forces `fan`. |
| `matches` ([Match.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/models/Match.ts)) | Unique `matchId`, `teamA { id, name }`, `teamB { id, name }`, `status` (`upcoming`/`live`/`completed`), `currentInnings`, timestamps | Match metadata including `demo`. |
| `balls` ([Ball.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/models/Ball.ts)) | `matchId`, unique compound `(matchId, sequence)`, `innings`, `over`, `ball`, `runsOffBat`, `extras`, `extraType`, `totalRuns`, `isWicket`, `dismissalType`, `isLegalDelivery`, optional `commentary` + `commentarySource`, `timestamp` | Append-only delivery ledger; all scoreboards are derived from this collection. |
| `predictions` ([Prediction.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/models/Prediction.ts)) | `userId`, `matchId`, `innings`, `over`, `bucket` (`0-5`/`6-10`/`11+`), `createdAt`. Unique compound `(userId, matchId, innings, over)` | Over-runs fan predictions with DB-enforced duplicate prevention. |
| `chatmessages` ([ChatMessage.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/models/ChatMessage.ts)) | `userId`, `matchId`, trimmed `text` (`1..500`), `createdAt`. Indexed `(matchId, createdAt)` | Persisted moderated fan chat history scoped per match. |

## REST & WebSocket Flows

1. **Ball persistence before broadcast**: The simulator writes each `Ball` (including grounded `commentary`) to MongoDB first, calculates the authoritative scoreboard from persisted deliveries, and *then* broadcasts `{ type: 'ball', seq, matchId, ball, scoreboard }` to clients in that match.
2. **Moderation before persistence**: `POST /api/matches/:id/chat` validates length, runs `moderateChatMessage(text)`, rejects inappropriate text with `400` without saving or broadcasting, and only persists + emits `'chat'` to `match:${matchId}` when allowed.
3. **Scoped match rooms**: On `/ws` handshake, JWT is verified, `matchId` and `since` are validated, the socket joins `match:${matchId}`, and chat events are emitted strictly via `io.to('match:' + matchId)`.

---

## Technical Walkthrough Highlights

### 1. Reconnection & Replay Using Sequence Numbers

Every delivery persisted for a match receives a strictly increasing integer `sequence` enforced by a MongoDB unique compound index `{ matchId: 1, sequence: 1 }`.

- **Initial / Reconnect Flow**:
  1. The client tracks the highest sequence seen (`lastSeqRef`) and a deduplication set (`seenSeqsRef`).
  2. When connecting to Socket.IO at `path: '/ws'`, the client passes `query: { matchId, since: lastSeq }` and `auth: { token: jwt }`.
  3. On the server, the socket registers in `activeStreamsByMatch` **synchronously before** running any `await` against MongoDB.
  4. Any new live ball broadcast while the replay query is in flight is pushed into that socket's `buffer`.
  5. The server replays every persisted ball with `sequence > since` in ascending order, then **synchronously drains** `state.buffer` (no `await` between replay and drain) using a strict monotonic check `msg.seq > state.lastSentSeq`.
  6. On disconnect, the frontend displays connection status, refreshes match metadata and missed deliveries via `GET /api/matches/:id/balls?since=<lastSeq>`, and opens a fresh `/ws` connection with the updated `since`.
- **Result**: Zero lost balls, zero duplicate deliveries, and strictly ascending order across disconnects and server restarts.

### 2. How AI Avoids Hallucinating Match Statistics

1. **Database-First Retrieval**: `POST /api/matches/:id/ask` fetches the real `Match` and all persisted `Ball` documents from MongoDB *before* building any response.
2. **Deterministic Aggregation**: Exact values (`score`, `runsOffBat`, `extras`, `wickets`, `overs`, `runRate`, `fours`, `sixes`, `dotBalls`, `wides`, `noBalls`, `dismissalBreakdown`, `highestOver`) are computed in TypeScript — the LLM never computes math from raw events.
3. **Explicit Unavailable Guard**: Requests for unmodeled facts (player names, bowler/batter identity, toss, venue, weather, pitch report, DRS, win probability) are intercepted deterministically and answered as `"unavailable"` without invoking the LLM.
4. **Constrained Prompt & Fallback**: When an LLM key is configured, it receives only the structured JSON snapshot with `temperature: 0.2` and explicit instructions to never invent fields. If the LLM is absent, times out, or errors, deterministic templates return the exact persisted statistics cleanly.
5. **Commentary Grounding**: Commentary uses only the single persisted delivery + updated scoreboard context and is saved with the delivery so replays never drift.

### 3. Bottlenecks at 100,000 Concurrent Fans & How to Scale

| Bottleneck at 100k Concurrent Fans | Why It Breaks Today | Production Scaling Strategy |
| --- | --- | --- |
| **Single Node.js Socket.IO process** | One event loop and RAM store (`activeStreamsByMatch`) cannot hold 100k live TCP/WebSocket connections safely (memory, file descriptors, CPU fan-out). | Run horizontally scaled Socket.IO nodes behind an L4/L7 load balancer (with WebSocket sticky sessions or Redis adapter `@socket.io/redis-adapter` + Redis Pub/Sub). Offload broadcasting to dedicated edge/gateway pods. |
| **Full-collection ball reads on every tick & replay** | `persistAndBroadcastNextBall()`, `getMatchBalls()`, `getMatchLeaderboard()`, and replay read all `Ball` docs per call. Fine for ~300 balls/match, expensive at 100k reconnect storms. | Maintain materialized scoreboard snapshots (updated atomically in MongoDB + cached in Redis per `matchId`), cache `GET /api/matches` and recent ball windows with short TTLs / CDN, and paginate replays (`limit` + cursor `since`). |
| **Reconnect thundering herd** | If a gateway restarts, 100k clients reconnecting simultaneously overwhelm MongoDB auth lookups (`User.findById`) and replay queries. | Use jittered exponential backoff on client reconnect, verify stateless JWT signatures without hitting MongoDB on every handshake (pair with short TTL + Redis revocation list), and serve replay chunks from Redis/CDN before falling back to MongoDB. |
| **Chat fan-out & write bursts** | Every chat message triggers a DB write + broadcast to 100k sockets in one room. | Add per-user rate limiting, shard hot match rooms or fan out through Redis Pub/Sub/Kafka, batch chat persistence if needed, and keep moderation async/cached on repeated spam phrases. |
| **Simulator lifecycle in multi-instance deployments** | Running `startBallSimulator()` on every replica would compete for the same match sequence. | Run the simulator/scorer as a single elected worker service (leader lock in Redis or dedicated worker process), never inside horizontally scaled API/WS replicas. |
| **AI/LLM API latency & rate limits** | Concurrent `ask` or per-ball commentary calls can hit provider quotas. | Already gated to high-impact balls with cooldown; at scale, generate commentary once per ball in the worker (never per fan), cache popular Q&A intents per `(matchId, lastSequence)`, and apply per-user rate limits on `/ask`. |
