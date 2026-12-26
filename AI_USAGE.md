# Krikbuzz Live — AI Usage & Grounding Strategy

This document explains where AI is used in Krikbuzz Live, how providers are configured, how prompts prevent hallucination, how costs/failures are handled, and known limitations.

## Where AI Is Used

| Feature | Module | Purpose |
| --- | --- | --- |
| Live ball commentary | [ai.service.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/services/ai.service.ts) | Generates a concise 1-sentence commentary line for persisted deliveries, stored on `Ball.commentary` and broadcast over Socket.IO. |
| Match Q&A (`POST /api/matches/:id/ask`) | [ai.service.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/services/ai.service.ts) | Answers authenticated fan questions strictly from live MongoDB `Match` + `Ball` statistics. |
| Fan chat moderation | [moderation.service.ts](file:///c:/Users/shrav/OneDrive/Desktop/krikbuzz-live/server/src/services/moderation.service.ts) | Screens chat messages before persistence or Socket.IO broadcast; blocks abuse, hate speech, threats, and explicit content while allowing normal cricket criticism. |

## Provider & Model Configuration

Krikbuzz Live uses **native Node `fetch`** (zero extra SDK dependencies) and supports two optional providers configured via `server/.env`:

- **Google Gemini (default)**: `LLM_PROVIDER=gemini`, `GEMINI_API_KEY=<key>`, `LLM_MODEL=gemini-3.5-flash-lite`
- **OpenAI-compatible API**: `LLM_PROVIDER=openai`, `LLM_API_KEY=<key>`, `LLM_MODEL=gpt-4o-mini`, optional `LLM_BASE_URL`

If **no API key is configured**, the app starts normally and operates cleanly using deterministic local logic (`source: "fallback"`).

## Prompting & Anti-Hallucination Strategy

1. **Ball Commentary**:
   - Passes only structured JSON from the persisted delivery and calculated scoreboard (`matchName`, `innings`, `over`, `ball`, `runsOffBat`, `extras`, `extraType`, `totalRuns`, `isWicket`, `dismissalType`, `isLegalDelivery`, `score`, `overs`, `runRate`).
   - System instruction forbids inventing player names, venues, bowling styles, shot names not implied, or extra statistics.
   - Commentary is persisted in MongoDB (`Ball.commentary` + `Ball.commentarySource`) before broadcasting, so replays show identical commentary without re-calling the LLM.

2. **Match Q&A**:
   - Queries MongoDB **before** calling any LLM to build a `MatchStatsSnapshot` (`score`, `runs`, `runsOffBat`, `extras`, `wickets`, `overs`, `legalBalls`, `runRate`, `fours`, `sixes`, `dotBalls`, `wides`, `noBalls`, `byes`, `legByes`, `dismissalBreakdown`, `highestOver`, `recentBallsSummary`, and `unavailableFields`).
   - A deterministic pre-check detects questions about data **not stored** in the database (player names, bowler/batter identity, toss, venue, weather, pitch report, umpire/DRS, win probability/projected totals) and returns an explicit `"unavailable"` answer **without calling the LLM**.
   - When the LLM *is* called, low temperature (`0.2`) and strict system rules restrict responses exclusively to the provided JSON snapshot.

3. **Chat Moderation**:
   - Runs a fast deterministic rule filter first (blocks threats, self-harm encouragement, severe profanity/abuse, slurs/hate speech, explicit spam).
   - Uses word-boundary checks designed to **allow** normal cricket discussion and criticism (e.g. `"poor bowling"`, `"terrible shot selection"`, `"what a collapse"`).
   - When an LLM key is configured, performs a secondary structured JSON check (`{"allowed": boolean, "reason": string}`).
   - Any rejected message returns `HTTP 400`, is **never saved** to MongoDB, and is **never broadcast**.

## Cost, Latency & Failure Handling

- **High-impact gating**: By default (`AI_COMMENTARY_ALL_BALLS=false`), commentary LLM requests run only on wickets, fours, sixes, and no-balls — routine dots, singles, doubles, triples, and wides use instant templates.
- **Rate-limit cooldown**: `AI_MIN_INTERVAL_MS` (default `10000ms`) prevents bursting the LLM API.
- **Strict timeouts**: Every LLM HTTP call uses `AbortController` bounded by `AI_TIMEOUT_MS` (default `4500ms`, capped at `1800ms` for live commentary and `2500ms` for chat moderation).
- **Zero-crash fallbacks**: Missing API keys, HTTP errors, invalid JSON, or timeouts automatically fall back to deterministic templates/answers/rules.

## Limitations

- Live Gemini API calls were smoke-tested with `gemini-3.5-flash-lite` (commentary, grounded Q&A, subtle harassment moderation, and normal cricket criticism). Under burst latency or timeouts, calls safely degrade to deterministic fallbacks (`source: "fallback"`).
- The database intentionally models match-level and delivery-level stats only (no player rosters, venues, toss records, or explicit `battingTeam` field), so player-specific questions truthfully report data as unavailable — and LLM commentary may occasionally infer one of the two team names from `matchName`.
- Deterministic regex moderation covers common clear violations but cannot catch subtle sarcasm, coded slurs, or non-English abuse without an enabled LLM moderation provider.
