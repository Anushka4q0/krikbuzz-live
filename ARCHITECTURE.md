# Krikbuzz Live — Architecture

## 1. System Architecture Diagram

```mermaid
flowchart LR
    U["Browser Clients (React + Vite + Tailwind)"] -->|HTTPS REST /api/*| API["Express API Server"]
    U <-->|WebSocket /ws?matchId=...&since=...| WSHUB["MatchWebSocketHub (ws)"]
    API -->|Prisma ORM| PG[("PostgreSQL Database")]
    WSHUB -->|Replay Missing Balls seq > since| PG
    DEMO["Auto-Demo Loop (3s interval)"] -->|recordNextDelivery| ENG["Cricket Engine + Tx"]
    API -->|Simulate / Predict / Chat| ENG
    ENG -->|Atomic seq + Ball + Scored Predictions| PG
    ENG -->|Immediate Broadcast <1s| WSHUB
    ENG -.->|Async Commentary & Moderation| AI["AI Adapter (Gemini + Fallback)"]
    API -->|Ask the Match Grounded Facts| AI
```

## 2. Database Model (PostgreSQL + Prisma)

Defined in [schema.prisma](file:///c:/Users/Asus/Downloads/krikbuzz-live/backend/prisma/schema.prisma):

- **`User`**: `id`, `email` (unique), `name`, `passwordHash` (bcrypt), `role` (`fan` | `admin`), `createdAt`.
- **`RevokedToken`**: `jti` (PK), `expiresAt`, `createdAt` — backs server-side JWT logout revocation.
- **`Match`**: `id` (`"demo"`, `"eng-sa-t20"`, etc.), `title`, teams, `venue`, `format`, `oversLimit`, `status`, `currentInnings`, `currentCycle`, `battingTeam`, `bowlingTeam`, `targetRuns`, `winner`, `resultSummary`, `isDemo`, `autoPlay`, `lastSeq`.
- **`Ball`**: `id`, `matchId`, `seq` (`@@unique([matchId, seq])`), `cycle`, `innings`, `over` (1-based), `ballInOver` (0..6), `striker`, `nonStriker`, `bowler`, `runsOffBat`, `extras`, `extraType` (`WD` | `NB` | `B` | `LB` | `null`), `totalRuns`, `isLegal`, `isWicket`, `wicketType`, `dismissedPlayer`, `commentary`, `commentarySource`, `createdAt`.
- **`Prediction`**: `id`, `matchId`, `userId`, `cycle`, `innings`, `over`, `bucket` (`0-5` | `6-10` | `11+`), `points` (`0` | `3` | `10` | `null`), `actualRuns`, `actualBucket`, `scoredAt` (`@@unique([matchId, userId, cycle, innings, over])`).
- **`ChatMessage`**: `id`, `matchId`, `userId`, `text`, `createdAt`.

## 3. Core Data Flows

### A. Monotonic Ball Recording & Scoreboard Recalculation
1. Either the automatic demo loop (`3000ms` interval) or an admin calling `POST /api/matches/:id/simulate` invokes `recordNextDelivery(matchId)`.
2. Inside `prisma.$transaction`:
   - `Match.lastSeq` is atomically incremented to obtain the next monotonic `seq`.
   - Legal vs illegal deliveries (`WD`, `NB`) are validated; only legal balls advance `ballInOver` and `legalBalls`.
   - `Ball` is persisted with `cycle`, `innings`, `over`, `ballInOver`, and run/wicket fields.
   - `computeScoreboard(match, cycleBalls)` deterministically recalculates total runs, wickets, overs (`Math.floor(legalBalls / 6) + "." + (legalBalls % 6)`), CRR, batter stats, and bowler figures solely from persisted `Ball` rows.
   - If the over just completed (6 legal balls, all out, or target chased), unscored `Prediction` rows for `(matchId, cycle, innings, over)` are scored transactionally (`10` exact, `3` adjacent, `0` otherwise) using `where: { scoredAt: null }` to prevent duplicate score updates.
3. Immediately after the transaction commits, `wsHub.broadcastBall` pushes `{ type: "ball", seq, ball, scoreboard }` to all connected clients watching that match.
4. Asynchronous AI commentary (`generateBallCommentary`) runs out-of-band so live delivery never blocks on external LLM latency.

### B. Zero-Gap, Zero-Duplicate WebSocket Replay
When a client connects to `/ws?matchId=<id>&since=<seq>`:
1. The client state starts with `lastSentSeq = since` and `ready = false`.
2. While the DB query `WHERE matchId = ? AND seq > since ORDER BY seq ASC` executes, any concurrent live broadcasts for that match are appended to `clientState.buffer`.
3. Once the replay query finishes, replay balls with `seq > lastSentSeq` are sent first, followed by buffered live events with `seq > lastSentSeq`.
4. `clientState.ready` is set to `true`, and all future live broadcasts enforce `ball.seq > clientState.lastSentSeq`.

### C. Prediction Lifecycle
- Fans submit `{ innings, over, bucket }` to `POST /api/matches/:id/predictions`.
- Server locks submissions if any ball already exists for `(matchId, currentCycle, innings, over)` or if `innings < match.currentInnings` (returns `409 Conflict`).
- Uniqueness constraint `@@unique([matchId, userId, cycle, innings, over])` prevents duplicate submissions.

### D. Moderated & Rate-Limited Fan Chat
- `POST /api/matches/:id/chat` enforces a per-user sliding window (`5` messages per `10s`, returning `HTTP 429`).
- `moderateChatMessage` runs a deterministic abuse/spam filter plus optional Gemini moderation (with timeout), returning `HTTP 422` when blocked.
- Approved messages are saved to `ChatMessage` and broadcast as `{ type: "chat", message }` over WebSockets.

### E. Grounded AI Adapter
- **Ball Commentary**: Sends only the single delivery's stored fields to Gemini with an `AbortController` timeout (`AI_TIMEOUT_MS`); falls back deterministically to `buildDeterministicBallCommentary(ball)` if `GEMINI_API_KEY` is unset, errors, or times out.
- **Ask the Match & 3-Highlight Summary**: Builds a structured JSON fact sheet from stored `Ball` aggregates (`buildGroundedMatchFacts`). Both Gemini prompts and the deterministic fallbacks (`answerMatchQuestionDeterministic`, `generateMatchSummaryDeterministic`) strictly use recorded stats and refuse out-of-scope queries (e.g., weather, future predictions, unrecorded trivia).
- **Optional Real-World Cricket Feed (`cricketDataAdapter.js`)**: Calls CricketData.org (`CRICKET_API_KEY`) with `AbortController` timeout when configured; when unconfigured, explicitly informs the UI without fabricating real-world live scores.

## 4. Key Trade-offs & Decisions
- **Monotonic `seq` across continuous demo loops (`currentCycle`)**: Instead of deleting `Ball` rows when the `demo` match finishes and restarting `seq` at `1` (which would break connected clients' `since=<seq>` cursors), `Match.currentCycle` increments while `Ball.seq` keeps increasing monotonically.
- **In-memory WebSocket hub + rate limiter**: Ideal for single-instance deployment (e.g., Render web service) with sub-millisecond fanout. Multi-instance horizontal scaling can swap the `wsHub` broadcast and `ChatRateLimiter` backing store to Redis Pub/Sub and Redis sorted sets without changing API routes or client behavior.
- **bcryptjs over native bcrypt**: Pure JS bcrypt avoids native C++ toolchain compilation issues on Windows and cloud containers while producing standard `$2b$`/`$2a$` bcrypt hashes.
