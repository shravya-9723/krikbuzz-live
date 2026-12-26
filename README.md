# Krikbuzz Live

**Krikbuzz Live** is a full-stack real-time cricket match centre featuring JWT authentication and RBAC, MongoDB-backed ball-by-ball simulation, race-free Socket.IO streaming with reconnect replay, over-runs predictions and leaderboard, moderated live fan chat, DB-grounded AI commentary & match Q&A, and admin simulator controls.

## Features

- **Authentication & RBAC (Day 1)**: Signup (forced `fan` role), login, `bcryptjs` hashing (cost 12), HS256 JWT auth, protected fan & admin endpoints, and secure env-driven admin seeding.
- **Match & Ball Ledger + Live Streaming (Day 2)**: Mongoose `Match` & `Ball` models with unique `(matchId, sequence)`, cricket overs notation (`5.2`), wides/no-balls excluded from legal deliveries, automatic 3-second `demo` simulator persisting before broadcasting, and Socket.IO v4 at `/ws` with race-free replay + live buffering.
- **Mobile-First Live Match Centre (Day 2)**: Responsive scoreboard (`390px` mobile-ready), live delivery timeline (auto-scrolls to newest ball), connection/reconnection status, REST catch-up on reconnect, deduplication by sequence number, loading/empty/error states.
- **Over Predictions & Leaderboard (Day 3)**: Predict `0-5`, `6-10`, or `11+` runs per innings/over with DB-enforced uniqueness (`409 Conflict`) and deterministic scoring (`10 pts` exact match once an over completes).
- **Live Fan Chat & Moderation (Days 3–4)**: Persistent match-scoped chat rooms over Socket.IO with zero cross-match leakage, duplicate protection, and pre-persistence moderation blocking abuse/hate/threats while allowing normal cricket criticism.
- **AI Commentary & Match Q&A (Day 4)**: Grounded live commentary persisted with deliveries (cost-gated to high-impact balls + deterministic fallback), plus `POST /api/matches/:id/ask` answering strictly from persisted MongoDB stats and flagging unavailable fields without hallucinating.
- **Admin Simulator Controls (Day 4)**: Admin-only `POST /api/matches/:id/simulate` (`start`, `tick`, `stop`, `status`) returning `403` to fans, plus an admin-only UI control card.

## Technology Stack

- **Frontend (`client/`)**: React 18, TypeScript, Vite 6, Tailwind CSS v4, `socket.io-client`
- **Backend (`server/`)**: Node.js, Express 4, TypeScript, Socket.IO v4, Helmet, CORS
- **Database & Auth**: MongoDB Atlas, Mongoose 9, JWT (`jsonwebtoken`), `bcryptjs`
- **AI (Optional)**: Native `fetch` to Google Gemini (`gemini-3.5-flash-lite`) or OpenAI-compatible API, with safe deterministic fallbacks when no key is set

## Project Structure

```text
krikbuzz-live/
├── client/                  # React + Vite + Tailwind frontend (vercel.json included)
├── server/                  # Express + TypeScript + Socket.IO backend
├── render.yaml              # Render blueprint for backend deployment
├── .env.example             # Complete safe environment template
├── .gitignore               # Excludes node_modules, .env, build artifacts
├── README.md                # Setup, API docs, deployment guide
├── ARCHITECTURE.md          # Diagrams, flows, data models, walkthrough points
├── AI_USAGE.md              # AI provider, grounding, moderation, fallbacks
└── TEST_LOG.md              # Actual executed commands and test outputs
```

## Prerequisites

- Node.js 18+ (tested with Node.js `v24.11.1`)
- npm 9+
- A MongoDB Atlas cluster (or compatible MongoDB instance)
- Optional: Gemini or OpenAI API key for LLM-enhanced commentary/Q&A/moderation

## Local Setup

```bash
# 1. Install dependencies
cd server && npm install
cd ../client && npm install

# 2. Configure environment files (never commit .env!)
cp server/.env.example server/.env
cp client/.env.example client/.env
```

Fill in `MONGODB_URI`, a strong 32+ char `JWT_SECRET`, and `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `server/.env`. Leave `GEMINI_API_KEY` blank to run on safe deterministic fallbacks.

```bash
# 3. Seed initial admin account and demo match (idempotent)
cd server
npm run seed
npm run seed:demo

# 4. Run backend (Terminal 1)
cd server
npm run dev

# 5. Run frontend (Terminal 2)
cd client
npm run dev
```

Open **`http://localhost:5173`**.

## Scripts

### Backend (`server/`)
| Script | Purpose |
| --- | --- |
| `npm run dev` | Start development server with `tsx watch` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled production server (`node dist/index.js`) |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run seed` | Seed initial admin user from `ADMIN_*` env vars |
| `npm run seed:demo` | Idempotently seed the `demo` match |
| `npm run verify` | Day 1 Auth checks (run while server is listening) |
| `npm run verify:matches` | Day 2 Step 1 Match/Ball model & REST checks |
| `npm run verify:live` | Day 2 Step 2 Simulator & `/ws` Socket.IO checks |
| `npm run verify:day3` | Day 3 Predictions, Leaderboard, Chat & room-isolation checks |
| `npm run verify:day4` | Day 4 AI Q&A, Moderation, Admin RBAC & fallback checks |

### Frontend (`client/`)
| Script | Purpose |
| --- | --- |
| `npm run dev` | Start Vite dev server on port `5173` |
| `npm run build` | Typecheck + Vite production build to `dist/` |
| `npm run preview` | Preview production build locally |
| `npm run typecheck` | Run `tsc --noEmit -p tsconfig.app.json` |

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check (`{"status":"ok"}`) |
| `POST` | `/api/auth/signup` | Public | Register fan account (forces `role: "fan"`) |
| `POST` | `/api/auth/login` | Public | Sign in and return `{ token, user }` |
| `GET` | `/api/auth/me` | JWT | Return current authenticated user |
| `GET` | `/api/test/protected` | JWT | Fan/admin test route |
| `GET` | `/api/test/admin` | Admin | Admin-only test route (`403` for fans) |
| `GET` | `/api/matches` | Public | List matches with computed scoreboards |
| `GET` | `/api/matches/:id/balls?since=0` | Public | Ascending deliveries after `since` + scoreboard |
| `POST` | `/api/matches/:id/predictions` | JWT | Submit over-runs bucket (`0-5`, `6-10`, `11+`) |
| `GET` | `/api/matches/:id/leaderboard` | JWT | Deterministic leaderboard from persisted data |
| `POST` | `/api/matches/:id/chat` | JWT | Moderated chat submit (`400` if blocked) |
| `GET` | `/api/matches/:id/chat?limit=50` | JWT | Chronological chat history |
| `POST` | `/api/matches/:id/ask` | JWT | DB-grounded match Q&A (`{ answer, source, stats }`) |
| `POST` | `/api/matches/:id/simulate` | Admin | Simulator control (`start`, `tick`, `stop`, `status`) |

### Socket.IO Protocol (`path: '/ws'`)
- URL: `<VITE_API_URL>` with `path: '/ws'`
- Query: `matchId` (default `demo`), `since` (default `0`)
- Auth: `auth: { token: '<JWT>' }` (or `Authorization: Bearer <JWT>` header)
- Events: `'ball'` (`{ type: 'ball', seq, matchId, ball, scoreboard }`), `'chat'` (`{ type: 'chat', matchId, message }`), `'sync_complete'`, `'stream_error'`

## Environment Variable Checklist

See [.env.example](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/.env.example) for the complete annotated template.

**Backend (`server/.env` / Render):**
- Required: `MONGODB_URI`, `JWT_SECRET` (32+ random chars), `CLIENT_URL` (exact frontend origin, no trailing slash)
- Runtime defaults: `PORT` (`5000` local / `10000` Render), `NODE_ENV`, `JWT_EXPIRES_IN` (`7d`)
- Admin seed only: `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
- Optional AI: `LLM_PROVIDER`, `GEMINI_API_KEY` (or `LLM_API_KEY`), `LLM_MODEL`, `LLM_BASE_URL`, `AI_TIMEOUT_MS`, `AI_COMMENTARY_ALL_BALLS`, `AI_MIN_INTERVAL_MS`

**Frontend (`client/.env` / Vercel):**
- `VITE_API_URL` (exact backend URL, no trailing slash). **Never put secrets in `VITE_*` variables.**

## Production Deployment Guide

Deployment configs are included ([render.yaml](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/render.yaml) and [client/vercel.json](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/client/vercel.json)).

### 1. MongoDB Atlas Production Setup
1. Create or reuse a MongoDB Atlas cluster and database user with least-privilege `readWrite` access to `krikbuzz-live`.
2. In **Network Access**, allow your Render service's outbound IPs (or `0.0.0.0/0` temporarily for initial assessment deployment).
3. Copy the SRV connection string for `MONGODB_URI`.

### 2. Deploy Backend (Render)
1. Push this repo to GitHub.
2. In Render → **New → Blueprint** (or **Web Service**) pointing to this repository (`render.yaml` auto-configures `rootDir: server`, build `npm ci && npm run build`, start `npm start`, health check `/api/health`).
3. Set secret environment variables (`MONGODB_URI`, `JWT_SECRET`, `ADMIN_*`, optional `GEMINI_API_KEY`). Set `CLIENT_URL` to your deployed frontend URL (after step 3).
4. Once live, run `npm run seed` once via Render Shell (or locally pointing at prod `MONGODB_URI`) to create the admin account securely.
5. Verify `GET https://<your-backend-url>/api/health` returns `{"status":"ok"}`.

### 3. Deploy Frontend (Vercel)
1. In Vercel → **Add New Project** → import this GitHub repository.
2. Set **Root Directory** to `client`.
3. Build Command: `npm run build`, Output Directory: `dist` (`client/vercel.json` handles SPA rewrites).
4. Add environment variable: `VITE_API_URL=https://<your-backend-url>`.
5. Deploy, then copy the live Vercel URL back into Render's `CLIENT_URL` env var and redeploy backend so CORS & Socket.IO accept the production origin.
