# Krikbuzz Live — Live Cricket Match Centre with AI

A full-stack real-time cricket match centre featuring live WebSocket ball-by-ball streaming, deterministic scoreboard recalculation from persisted deliveries, over run-bucket predictions with live scoring & leaderboard, AI-moderated & rate-limited fan chat, and grounded AI commentary & Q&A.

## Tech Stack
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend**: Node.js, Express, native WebSockets (`ws`), Zod validation
- **Database**: PostgreSQL + Prisma ORM (`@prisma/client`, `prisma`)
- **Auth**: JWT bearer tokens (`jsonwebtoken`) + `bcryptjs` password hashing (`fan` and `admin` roles)
- **AI Adapter**: Server-side Gemini API adapter with timeout & deterministic fallback

## Project Structure
```text
krikbuzz-live/
├── backend/
│   ├── prisma/
│   │   ├── migrations/0001_init/migration.sql
│   │   └── schema.prisma
│   ├── src/
│   │   ├── lib/
│   │   │   ├── aiAdapter.js      # Grounded ball commentary, moderation, Ask the Match
│   │   │   ├── auth.js           # bcrypt, JWT, revocation, RBAC middleware
│   │   │   ├── bootstrap.js      # Seed users/matches & 3s demo loop
│   │   │   ├── cricket.js        # Deterministic scoring & over formatting engine
│   │   │   ├── matchEngine.js    # Atomic ball tx, prediction scoring, WS broadcast
│   │   │   ├── rateLimit.js      # Sliding-window 5 msgs / 10s chat limiter
│   │   │   └── wsHub.js          # /ws?matchId=...&since=... replay + live fanout
│   │   ├── routes/
│   │   │   ├── auth.js
│   │   │   └── matches.js
│   │   ├── scripts/
│   │   │   ├── devWithEmbeddedPg.js
│   │   │   └── seed.js
│   │   ├── app.js
│   │   ├── config.js
│   │   ├── db.js
│   │   └── server.js
│   └── tests/
│       ├── cricket.unit.test.js
│       ├── api.integration.test.js
│       ├── testHarness.js
│       └── ws.contract.test.js
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/useMatchSocket.js
│   │   ├── lib/api.js
│   │   └── App.jsx
│   └── vercel.json
├── .env.example
├── render.yaml
├── ARCHITECTURE.md
└── README.md
```

## Installation & Setup

### 1. Environment Variables
Copy `.env.example` to `backend/.env` (and optionally `frontend/.env` for custom remote URLs):

| Variable | Description | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string (Neon pooled `-pooler` URL in cloud) | `postgresql://postgres:postgres@localhost:5432/krikbuzz_live?schema=public` |
| `DATABASE_URL_UNPOOLED` | Direct/unpooled PostgreSQL URL for Prisma migrations (`directUrl`) | Same as `DATABASE_URL` locally |
| `PORT` | Backend HTTP/WS port | `4000` |
| `JWT_SECRET` | Secret used to sign JWT tokens | dev secret (override in prod!) |
| `JWT_EXPIRES_IN` | JWT lifetime | `7d` |
| `CORS_ORIGIN` | Allowed frontend origin(s), comma-separated | `http://localhost:5173` |
| `GEMINI_API_KEY` | Optional Gemini API key (empty uses deterministic fallback) | `""` |
| `GEMINI_MODEL` | Gemini model ID | `gemini-2.5-flash` |
| `AI_TIMEOUT_MS` | Timeout for Gemini / CricketData calls in ms | `4000` |
| `CRICKET_API_KEY` | Optional CricketData.org (CricAPI) key for real live scores | `""` |
| `DEMO_INTERVAL_MS` | Auto-demo ball generation interval in ms | `3000` |
| `DISABLE_DEMO_LOOP` | Set `true` to disable automatic demo ticks | `false` |
| `VITE_API_URL` | Frontend API base URL (empty uses Vite proxy in dev) | `""` |
| `VITE_WS_URL` | Frontend WebSocket base URL | `""` |

### 2. Install Dependencies & Generate Prisma Client
```bash
cd backend
npm install
npx prisma generate

cd ../frontend
npm install
```

### 3. Database Migration & Running Locally

**Option A — Self-contained local run (uses embedded PostgreSQL, no external DB required):**
```bash
cd backend
npm run dev:pg
```
This initializes a local PostgreSQL instance on port `54329`, runs `prisma migrate deploy`, seeds the `demo` match and demo users, and starts the backend on `http://localhost:4000`.

**Option B — Using Neon PostgreSQL or your own PostgreSQL instance:**
1. Set `DATABASE_URL` (pooled `-pooler` connection string on Neon) and `DATABASE_URL_UNPOOLED` (direct connection string without `-pooler` for Prisma migrations) in `backend/.env` or root `.env.local`.
   - Use a development branch (e.g. `neon checkout dev --create`) during development so `production` stays isolated.
2. Run migrations, seed, and start the backend:
```bash
cd backend
npx prisma migrate deploy
npm run seed
npm run dev
```

**Start the Frontend (in a second terminal):**
```bash
cd frontend
npm run dev
```
Open `http://localhost:5173`.

## Demo Login Credentials
Seeded automatically on startup (configurable via `.env`):
- **Admin** (can simulate/control matches): `admin@krikbuzz.live` / `AdminPassword123!`
- **Fan** (can predict, chat, ask match): `fan@krikbuzz.live` / `FanPassword123!`
- Or click **Sign Up** in the UI to register a new `fan` account.

## Running Tests
```bash
cd backend
npm test
```
Runs Vitest across:
- `tests/cricket.unit.test.js` (5 unit tests: overs formatting, run rate, buckets, legal/illegal balls, grounded AI fallbacks)
- `tests/api.integration.test.js` (7 integration tests against PostgreSQL: health, bcrypt/JWT signup/login/logout, admin RBAC, predictions locking & scoring, leaderboard, HTTP 422 moderation, 5/10s rate limit, grounded Ask the Match, match summary, admin match creation, and external feed notice)
- `tests/ws.contract.test.js` (2 WebSocket contract tests: replay-before-live without duplicates, and 50 concurrent clients receiving a live ball within 1 second)

```bash
cd frontend
npm run build
```

## API Contract
- `GET /api/health` → `{"status":"ok"}`
- `POST /api/auth/signup` → `{email, password, name}` → `{"token","user"}`
- `POST /api/auth/login` → `{email, password}` → `{"token","user"}`
- `POST /api/auth/logout` → revokes JWT `jti`
- `GET /api/matches`
- `POST /api/matches` → admin-only match creation (`UPCOMING` fixture)
- `GET /api/matches/external/live` → real-world CricketData.org live matches when `CRICKET_API_KEY` is configured (or unconfigured status notice; never fabricates real live scores)
- `GET /api/matches/:id`
- `GET /api/matches/:id/summary` → grounded AI match summary with 3 key highlights
- `GET /api/matches/:id/balls?since=<seq>` → `{"balls":[...]}`
- `WS /ws?matchId=<id>&since=<seq>`
- `POST /api/matches/:id/predictions` → `{innings, over, bucket}` (`0-5`, `6-10`, `11+`)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` → `{text}` (HTTP 422 on moderation block, HTTP 429 > 5 msgs / 10s)
- `POST /api/matches/:id/ask` → `{question}` → `{"answer":"..."}`
- `POST /api/matches/:id/simulate` → admin-only match simulation/control

## Feature Status Checklist
- [x] Auth (`signup`, `login`, `logout`) with `bcryptjs` + JWT Bearer tokens + `fan`/`admin` RBAC
- [x] Persistent ball-by-ball scoreboard with monotonic `seq`, `X.Y` overs, legal/illegal deliveries
- [x] WebSocket `/ws?matchId=<id>&since=<seq>` with buffered replay-before-live and 50-client `<1s` test
- [x] Always-running `demo` match generating realistic deliveries every 3 seconds
- [x] Over run-bucket predictions (`0-5`, `6-10`, `11+`), start-of-over locking, duplicate prevention, `10`/`3` scoring, live leaderboard
- [x] Real-time Fan Chat with 5 msgs / 10s rate limit and AI + deterministic moderation (`HTTP 422`)
- [x] Async ball commentary, 3-highlight AI match summary, & grounded `Ask the Match` with Gemini adapter + deterministic fallback
- [x] Full batting/bowling scorecard with Fall of Wickets, Over-by-Over progress, Match Schedule modal, and optional CricketData API integration
- [x] Responsive, accessible React + Tailwind frontend
- [x] Deployment configs (`render.yaml`, `frontend/vercel.json`)

## Deployment Instructions (Neon + Render + Vercel)
1. **Database (Neon PostgreSQL)**:
   - Use your **Neon `production` branch** (non-expiring) for hosted deployment.
   - Copy both the **pooled** connection string (`DATABASE_URL`, with `-pooler`) and **direct** connection string (`DATABASE_URL_UNPOOLED`, without `-pooler`) from the Neon Console.
   - Apply migrations and seed once against production:
     ```bash
     cd backend
     npx prisma migrate deploy
     npm run seed
     ```
2. **Backend (Render)**:
   - Connect the GitHub repository to Render using `render.yaml` (deploys a Node Web Service with `rootDir: backend`, `npx prisma generate && npx prisma migrate deploy`, and `/api/health` check).
   - Set external environment variables in Render:
     - `DATABASE_URL` (Neon `production` pooled URL)
     - `DATABASE_URL_UNPOOLED` (Neon `production` direct URL)
     - `CORS_ORIGIN` (your deployed Vercel URL, e.g. `https://krikbuzz-live.vercel.app`)
     - `GEMINI_API_KEY` (optional; leave empty to use deterministic fallback)
     - `CRICKET_API_KEY` (optional; for real-world CricketData.org live scores)
3. **Frontend (Vercel)**:
   - Import the GitHub repository in Vercel with **Root Directory** set to `frontend`.
   - Set `VITE_API_URL=https://<your-render-service>.onrender.com` and `VITE_WS_URL=wss://<your-render-service>.onrender.com`.
   - `frontend/vercel.json` handles SPA routing.

## AI Usage Log
- **AI Assistance During Development**: Used an AI coding assistant to scaffold the monorepo structure, Prisma schema, Express routes, React/Tailwind components, and Vitest test suites, followed by direct local execution and debugging against real PostgreSQL and WebSocket load tests.
- **Runtime AI Integration**: Server-side Gemini API adapter (`backend/src/lib/aiAdapter.js`) handles asynchronous single-ball commentary, chat moderation, and data-grounded `Ask the Match` Q&A, each protected by `AbortController` timeouts and deterministic fallbacks so live feeds never stall or hallucinate unrecorded statistics.
