# Krikbuzz Live — Test Log (Day 4 Final Verification)

All results below were actually executed on **2026-12-26** against live MongoDB Atlas, Express HTTP, Socket.IO `/ws`, and Chromium (`http://localhost:5173` → `http://localhost:5000`).

## 1. Typechecks & Production Builds

| Command | Result | Details |
| --- | --- | --- |
| `npm run typecheck --prefix server` | **PASS** (exit `0`) | `tsc --noEmit` (clean after Q&A grammar polish) |
| `npm run build --prefix server` | **PASS** (exit `0`) | `tsc` → `server/dist/` |
| `npm run typecheck --prefix client` | **PASS** (exit `0`) | `tsc --noEmit -p tsconfig.app.json` |
| `npm run build --prefix client` | **PASS** (exit `0`) | `vite build`: `75` modules, `dist/assets/index-CrJo9sH5.css` (`35.60 kB`), `dist/assets/index-KUy1B6Rv.js` (`244.80 kB`) |

## 2. Backend & MongoDB Atlas Verification Suites (`51/51` Passed)

### Day 1 — Auth & RBAC (`npm run verify --prefix server`) — **10/10 PASS**
- `GET /api/health` → `HTTP 200 {"status":"ok"}`
- MongoDB Atlas connection → PASS
- `POST /api/auth/signup` (role spoofing forced to `fan`) → `HTTP 201`
- Duplicate `POST /api/auth/signup` → `HTTP 409`
- `POST /api/auth/login` (valid) → `HTTP 200`
- `POST /api/auth/login` (incorrect password) → `HTTP 401`
- `GET /api/test/protected` (no token) → `HTTP 401`
- `GET /api/test/protected` (valid fan token) → `HTTP 200`
- `GET /api/test/admin` (fan token forbidden) → `HTTP 403`
- `GET /api/test/admin` (admin token allowed) → `HTTP 200`

### Day 2 Step 1 — Match & Ball Model (`npm run verify:matches --prefix server`) — **12/12 PASS**
- Overs cricket notation (`0->0.0`, `5->0.5`, `6->1.0`, `32->5.2`)
- Scoreboard calculation (`38` runs, `36` off bat, `2` extras, `1` wicket, `32` legal balls, `34` deliveries, `5.2` overs, `7.13` RR)
- Demo match idempotent seeding (`matchId=demo`, `count=1`)
- Wide & no-ball rejected when marked legal (`wideRejected=true`, `noBallRejected=true`)
- Ball persistence in MongoDB Atlas (`count=9`)
- Unique `(matchId, sequence)` enforced (`11000`)
- Ascending sequence order (`1,2,3,4,5,6,7,8,9`)
- Innings 1 scoreboard isolated from innings 2 (`18` runs, `1.0` overs, `18` RR, `lastSequence=9`)
- Service `since=5` filtering (`6,7,8,9`)
- `GET /api/matches` includes `demo` & computed scoreboard
- `GET /api/matches/:id/balls?since=3` (`4,5,6,7,8,9`)
- Invalid params (`400`) & missing match (`404`)

### Day 2 Step 2 — Live Simulator & Socket.IO (`npm run verify:live --prefix server`) — **10/10 PASS**
- No duplicate simulator loops (concurrent + repeat start → `startedCount=1`, `alreadyRunning=true`)
- Simulator sets match status to `live`
- Socket.IO rejects unauthenticated connection at `/ws`
- Both connected clients receive live balls with `type="ball"` & increasing `seq` (`1,2,3`)
- Delivery interval ~3s (`delta1=2998ms`, `delta2=2997ms`)
- Scoreboard changes across live deliveries (`seq1 0/0 0.1` → `seq3 4/0 0.3`)
- Deliveries persisted in MongoDB with strictly increasing `seq` (`1,2,3`)
- REST scoreboard updates from persisted balls (`runs=4/4`, `overs=0.3/0.3`)
- Reconnect with `since=1` replays missed balls in ascending order (`2,3`)
- Full replay from `since=0` returns all persisted balls without duplicates (`1,2,3`)

### Day 3 — Predictions & Fan Chat (`npm run verify:day3 --prefix server`) — **10/10 PASS**
- Authenticated access enforced (`401` on all 4 endpoints without JWT)
- Invalid bucket/innings/over (`400`) & missing match (`404`)
- Prediction creation & persistence (`201`, `bucket=6-10`)
- Duplicate prediction blocked (`409` API & `11000` DB unique index)
- Multiple overs & different users accepted (`201`)
- Leaderboard deterministic scoring, pending handling, ordering & privacy (Alice `#1 10 pts 1/1 1 pend`, Bob `#2 0 pts 0/1 0 pend`; no `email`/`passwordHash`)
- Chat rejects empty, whitespace, oversized (`501` chars) & invalid `limit` (`400`)
- Chat creation, trimming, persistence & safe response fields (`senderName`, `createdAt`)
- Live chat broadcast reaches subscribed match room only (`matchAReceived=1`, `matchBReceived=0`)
- Existing ball streaming still works alongside chat (`seq=10`, `runs=24`)

### Day 4 — AI Commentary, Q&A, Moderation & Admin (`npm run verify:day4 --prefix server`) — **9/9 PASS**
- Unauthenticated access rejected (`401`) on `/ask` and `/simulate`
- Fan account forbidden (`403`) on admin `/simulate` (`start=403`, `tick=403`)
- Ask AI rejects empty/whitespace/oversized (`400`) & missing match (`404`)
- Ask AI uses real MongoDB statistics (`14/1 in 1.0 overs`, `RR 14.00`, `1 four and 1 six`)
- Ask AI flags unavailable stats without hallucinating (`Who is bowling right now?`, `Who won the toss?`)
- Moderated messages rejected (`400`), NOT persisted (`dbCount=0`), NOT broadcast (`wsCount=0`)
- Normal cricket criticism allowed, persisted (`201`, `dbCount=1`), and broadcast (`wsCount=1`)
- Admin `/simulate` starts idempotently (`start1=true`, `start2Already=true`), persists commentary (`"1.1 — Three runs collected with sharp running. Score moves to 17/1 (1.1 ov, RR 14.57)."`), and streams monotonic seq (`8`)
- Invalid LLM key / provider failure falls back safely without crashing (`ask=200(fallback)`, `tick=200`, `chat=201`)

## 3. Live Browser Verification (Chromium)

- **Signup & Live Match Centre**: Registered `Day4 Browser Fan` (`day4.browser.fan@example.com`) → landed on `/`, displayed `Live stream connected`, `India vs Australia`, `LIVE`, ticking scoreboard, and `Latest Delivery` commentary with `AUTO` badge.
- **Role Safety**: `Admin Simulator Controls` confirmed **hidden** for fan role.
- **Ask AI**:
  - `"What is the current score and run rate?"` → `"The current score for India vs Australia is 618/10 in 59.3 overs with a run rate of 10.39 runs per over."` (`Deterministic DB · 618/10 (59.3 ov)`)
  - `"Who is bowling right now?"` → Explicitly stated individual player names and player-level statistics are unavailable, alongside real DB stats (`625/10 in 60.1 overs`, `58 fours`, `20 sixes`, `34 extras`).
- **Chat Moderation**:
  - `"You fucking idiot"` → Blocked with red banner `"Message rejected by moderation: Abusive or profane insults are not allowed."` and NOT added to feed.
  - `"Poor bowling that over, need better length!"` → Accepted and rendered once under `Day4 Browser Fan (You)`.
- **Mobile Viewport (`390×844`)**: Zero horizontal overflow across `html`, `body`, `banner`, `main`, all sections, table, and forms.
- **Console / Network**: Zero console errors observed.
- **Cleanup**: Temporary test servers stopped and temporary browser fan record + chat message removed from MongoDB Atlas.

## 4. Live Gemini API Smoke Test (`gemini-3.5-flash-lite`)

Executed after adding `GEMINI_API_KEY` to `server/.env` (key value never printed or committed):
- Caught that `gemini-2.0-flash` and `gemini-2.5-flash` returned `HTTP 404` for new users (Google API recommended `gemini-3.5-flash-lite`).
- Updated default model to `gemini-3.5-flash-lite`, `AI_TIMEOUT_MS` to `6000ms`, and `maxOutputTokens` to `512` (fixing truncated mid-sentence commentary).
- **Live Results**:
  - Raw ping: **`OK`**
  - Live commentary (`source: 'llm'`): **`"Four runs off the bat as Australia moves to 88 for 2 after 10.4 overs with the run rate at 8.25!"`**
  - Grounded Q&A (`source: 'llm'` on first live run): **`"The current score is 708/10 in 65.4 overs at a run rate of 10.78. The innings features 63 fours and 27 sixes."`** *(Gracefully fell back to deterministic DB answer on a second burst call.)*
  - Unavailable Q&A (`Who is bowling right now?`, `source: 'fallback'`): Refused to invent player names and listed real DB stats.
  - Moderation on normal criticism (`"Poor bowling length today, way too many extras!"`): **`{ allowed: true, source: 'llm' }`**
  - Moderation on subtle harassment (`"You are pathetic garbage and nobody wants you alive."`): **`{ allowed: false, reason: 'Threats and harassment are not allowed.', source: 'llm' }`**

## 5. Untested Scenarios / Notes
- Admin UI control panel clicking in the browser was not separately driven with the admin account (admin backend endpoint RBAC `401`/`403`/`200` and idempotency *were* executed in `verify:day4`).
- `Match` does not track which of `teamA`/`teamB` is currently batting, so LLM commentary may occasionally infer one of the two team names from `matchName` instead of staying team-neutral.
- Production Render/Vercel deployment has not been executed because no Render/Vercel account tokens are connected in this workspace.
