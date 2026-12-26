import { Ball, type CommentarySource, type DismissalType, type ExtraType } from '../models/Ball';
import { Match } from '../models/Match';
import { AppError } from '../utils/AppError';
import type { BallRecord, ScoreboardDTO } from '../utils/matchDto';
import { calculateScoreboard, countsAsLegalDelivery, formatOvers } from './match.service';

export interface LlmConfig {
  provider: 'gemini' | 'openai';
  apiKey: string;
  model: string;
  baseUrl?: string;
  timeoutMs: number;
}

export interface CommentaryContext {
  matchName: string;
  innings: number;
  over: number;
  ball: number;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  dismissalType: DismissalType;
  isLegalDelivery: boolean;
  score: string;
  overs: string;
  runRate: number;
}

export interface MatchStatsSnapshot {
  matchId: string;
  matchName: string;
  status: string;
  currentInnings: number;
  score: string;
  runs: number;
  runsOffBat: number;
  extras: number;
  wickets: number;
  legalBalls: number;
  totalDeliveries: number;
  overs: string;
  runRate: number;
  fours: number;
  sixes: number;
  dotBalls: number;
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
  penalties: number;
  dismissalBreakdown: Record<string, number>;
  highestOver: { over: number; runs: number } | null;
  latestBall: {
    sequence: number;
    over: number;
    ball: number;
    totalRuns: number;
    extraType: ExtraType;
    isWicket: boolean;
    dismissalType: DismissalType;
  } | null;
  recentBallsSummary: string[];
  unavailableFields: string[];
}

export const UNAVAILABLE_MATCH_FIELDS: string[] = [
  'individual player names (batters/bowlers)',
  'individual player stats or strike rates',
  'toss result',
  'venue, stadium, city, or pitch report',
  'weather or forecast',
  'umpire names or DRS reviews',
  'target score / win probability / projected total',
];

let lastCommentaryLlmCallAt = 0;

/**
 * Reads optional LLM configuration from environment variables.
 * Returns null cleanly when no API key is set so the app never crashes.
 */
export function getLlmConfig(): LlmConfig | null {
  const providerRaw = process.env.LLM_PROVIDER?.trim().toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const genericKey = process.env.LLM_API_KEY?.trim();
  const apiKey = genericKey || geminiKey || '';

  if (!apiKey) {
    return null;
  }

  const parsedTimeout = Number.parseInt(process.env.AI_TIMEOUT_MS?.trim() || '6000', 10);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout >= 500 && parsedTimeout <= 15000
      ? parsedTimeout
      : 6000;

  if (providerRaw === 'openai') {
    return {
      provider: 'openai',
      apiKey,
      model: process.env.LLM_MODEL?.trim() || 'gpt-4o-mini',
      baseUrl: (process.env.LLM_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(
        /\/+$/,
        ''
      ),
      timeoutMs,
    };
  }

  return {
    provider: 'gemini',
    apiKey,
    model: process.env.LLM_MODEL?.trim() || 'gemini-3.5-flash-lite',
    timeoutMs,
  };
}

/**
 * Calls the configured LLM provider with a strict AbortController timeout.
 * Throws on any error so callers cleanly switch to deterministic fallbacks.
 */
export async function callLlmText(
  systemInstruction: string,
  userPrompt: string,
  timeoutOverrideMs?: number
): Promise<string> {
  const config = getLlmConfig();
  if (!config) {
    throw new Error('LLM provider is not configured.');
  }

  const timeoutMs = timeoutOverrideMs ?? config.timeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (config.provider === 'openai') {
      const response = await fetch(`${config.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
        },
        body: JSON.stringify({
          model: config.model,
          temperature: 0.2,
          max_tokens: 512,
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: userPrompt },
          ],
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`OpenAI request failed with HTTP ${response.status}`);
      }

      const data = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim();
      if (!text) {
        throw new Error('Empty response from OpenAI provider.');
      }
      return text;
    }

    // Gemini REST generateContent
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.model
    )}:generateContent?key=${encodeURIComponent(config.apiKey)}`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 512,
        },
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Gemini request failed with HTTP ${response.status}`);
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      throw new Error('Empty response from Gemini provider.');
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

function formatDismissalText(dismissalType: DismissalType): string {
  return dismissalType.replace(/-/g, ' ');
}

/**
 * Deterministic, hallucination-free ball commentary template.
 */
export function buildFallbackCommentary(ctx: CommentaryContext): string {
  const overLabel = `${ctx.over}.${ctx.ball}`;
  const scoreTail = `Score moves to ${ctx.score} (${ctx.overs} ov, RR ${ctx.runRate.toFixed(2)}).`;

  if (ctx.isWicket) {
    const method = ctx.dismissalType !== 'none' ? ` (${formatDismissalText(ctx.dismissalType)})` : '';
    return `${overLabel} — WICKET${method}! Major breakthrough in ${ctx.matchName}. ${scoreTail}`;
  }

  if (ctx.extraType === 'wide') {
    return `${overLabel} — Wide ball, ${ctx.totalRuns} extra run${ctx.totalRuns === 1 ? '' : 's'} added. Ball to be re-bowled. ${scoreTail}`;
  }

  if (ctx.extraType === 'no-ball') {
    const batNote = ctx.runsOffBat > 0 ? ` plus ${ctx.runsOffBat} off the bat` : '';
    return `${overLabel} — No-ball! ${ctx.extras} extra${batNote} (${ctx.totalRuns} total). Free delivery remains. ${scoreTail}`;
  }

  if (ctx.extraType === 'leg-bye') {
    return `${overLabel} — ${ctx.extras} leg bye${ctx.extras === 1 ? '' : 's'} taken. ${scoreTail}`;
  }

  if (ctx.extraType === 'bye') {
    return `${overLabel} — ${ctx.extras} bye${ctx.extras === 1 ? '' : 's'} taken. ${scoreTail}`;
  }

  if (ctx.runsOffBat === 6) {
    return `${overLabel} — SIX! Massive hit over the boundary for 6 runs. ${scoreTail}`;
  }

  if (ctx.runsOffBat === 4) {
    return `${overLabel} — FOUR! Crisp stroke races to the boundary for 4 runs. ${scoreTail}`;
  }

  if (ctx.runsOffBat === 3) {
    return `${overLabel} — Three runs collected with sharp running. ${scoreTail}`;
  }

  if (ctx.runsOffBat === 2) {
    return `${overLabel} — Two runs added to the total. ${scoreTail}`;
  }

  if (ctx.runsOffBat === 1) {
    return `${overLabel} — Single taken to rotate the strike. ${scoreTail}`;
  }

  return `${overLabel} — Dot ball, no run scored. ${scoreTail}`;
}

function isHighImpactDelivery(ctx: CommentaryContext): boolean {
  return (
    ctx.isWicket ||
    ctx.runsOffBat >= 4 ||
    ctx.extraType === 'no-ball'
  );
}

/**
 * Generates ball commentary using only structured persisted match/ball context.
 * Controls cost/rate limits by calling the LLM only on high-impact deliveries (unless
 * AI_COMMENTARY_ALL_BALLS=true) with a cooldown, falling back to deterministic templates.
 */
export async function generateBallCommentary(
  ctx: CommentaryContext
): Promise<{ text: string; source: CommentarySource }> {
  const config = getLlmConfig();
  const forceAll = process.env.AI_COMMENTARY_ALL_BALLS === 'true';
  const minIntervalMs = Number.parseInt(
    process.env.AI_MIN_INTERVAL_MS?.trim() || '10000',
    10
  );

  const shouldCallLlm =
    config !== null &&
    (forceAll || isHighImpactDelivery(ctx)) &&
    Date.now() - lastCommentaryLlmCallAt >= (Number.isFinite(minIntervalMs) ? minIntervalMs : 10000);

  if (!shouldCallLlm) {
    return { text: buildFallbackCommentary(ctx), source: 'fallback' };
  }

  lastCommentaryLlmCallAt = Date.now();

  const systemInstruction =
    'You are a concise cricket commentator. Write exactly 1 short energetic sentence (max 220 chars) describing ONLY the structured JSON delivery data provided. NEVER invent player names, venues, bowling styles, shot names not implied, or extra statistics.';

  try {
    const generated = await callLlmText(
      systemInstruction,
      JSON.stringify(ctx),
      Math.min(config.timeoutMs, 3500)
    );
    const cleaned = generated.replace(/\s+/g, ' ').trim().slice(0, 380);
    if (!cleaned) {
      return { text: buildFallbackCommentary(ctx), source: 'fallback' };
    }
    return { text: cleaned, source: 'llm' };
  } catch {
    return { text: buildFallbackCommentary(ctx), source: 'fallback' };
  }
}

/**
 * Aggregates authoritative match statistics directly from persisted Match + Ball records.
 */
export function buildMatchStatsSnapshot(
  match: {
    matchId: string;
    teamA: { name: string };
    teamB: { name: string };
    status: string;
    currentInnings: number;
  },
  allBalls: readonly BallRecord[]
): MatchStatsSnapshot {
  const scoreboard: ScoreboardDTO = calculateScoreboard(allBalls, match.currentInnings);

  let fours = 0;
  let sixes = 0;
  let dotBalls = 0;
  let wides = 0;
  let noBalls = 0;
  let byes = 0;
  let legByes = 0;
  let penalties = 0;
  const dismissalBreakdown: Record<string, number> = {};
  const runsByOver = new Map<number, number>();

  const inningsBalls = allBalls.filter((b) => b.innings === match.currentInnings);

  for (const ball of inningsBalls) {
    if (ball.runsOffBat === 4) fours += 1;
    if (ball.runsOffBat === 6) sixes += 1;
    if (ball.totalRuns === 0 && countsAsLegalDelivery(ball)) dotBalls += 1;

    if (ball.extraType === 'wide') wides += 1;
    if (ball.extraType === 'no-ball') noBalls += 1;
    if (ball.extraType === 'bye') byes += 1;
    if (ball.extraType === 'leg-bye') legByes += 1;
    if (ball.extraType === 'penalty') penalties += 1;

    if (ball.isWicket) {
      const key = ball.dismissalType || 'unknown';
      dismissalBreakdown[key] = (dismissalBreakdown[key] ?? 0) + 1;
    }

    runsByOver.set(ball.over, (runsByOver.get(ball.over) ?? 0) + ball.totalRuns);
  }

  let highestOver: { over: number; runs: number } | null = null;
  for (const [over, runs] of runsByOver.entries()) {
    if (!highestOver || runs > highestOver.runs) {
      highestOver = { over, runs };
    }
  }

  const latest = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1] : null;
  const recentBallsSummary = inningsBalls.slice(-6).map((b) => {
    const label = b.isWicket
      ? `W(${b.dismissalType})`
      : b.extraType !== 'none'
      ? `${b.extraType}+${b.totalRuns}`
      : `${b.totalRuns}`;
    return `${b.over}.${b.ball}: ${label}`;
  });

  return {
    matchId: match.matchId,
    matchName: `${match.teamA.name} vs ${match.teamB.name}`,
    status: match.status,
    currentInnings: match.currentInnings,
    score: `${scoreboard.runs}/${scoreboard.wickets}`,
    runs: scoreboard.runs,
    runsOffBat: scoreboard.runsOffBat,
    extras: scoreboard.extras,
    wickets: scoreboard.wickets,
    legalBalls: scoreboard.legalBalls,
    totalDeliveries: scoreboard.totalDeliveries,
    overs: scoreboard.overs,
    runRate: scoreboard.runRate,
    fours,
    sixes,
    dotBalls,
    wides,
    noBalls,
    byes,
    legByes,
    penalties,
    dismissalBreakdown,
    highestOver,
    latestBall: latest
      ? {
          sequence: latest.sequence,
          over: latest.over,
          ball: latest.ball,
          totalRuns: latest.totalRuns,
          extraType: latest.extraType,
          isWicket: latest.isWicket,
          dismissalType: latest.dismissalType,
        }
      : null,
    recentBallsSummary,
    unavailableFields: UNAVAILABLE_MATCH_FIELDS,
  };
}

const UNAVAILABLE_STAT_PATTERNS: readonly { pattern: RegExp; label: string }[] = [
  {
    pattern:
      /\b(who is batting|who is bowling|batter|batsman|bowler|striker|non-striker|player|captain|kohli|rohit|bumrah|cummins|smith|head|starc|maxwell|top scorer|highest scorer|strike rate|man of the match|player of the match|partnership)\b/i,
    label: 'individual player names and player-level statistics',
  },
  {
    pattern: /\b(toss|who won the toss)\b/i,
    label: 'toss information',
  },
  {
    pattern: /\b(venue|stadium|city|ground|pitch|where is the match)\b/i,
    label: 'venue or pitch report data',
  },
  {
    pattern: /\b(weather|rain|temperature|forecast|humidity)\b/i,
    label: 'weather data',
  },
  {
    pattern: /\b(umpire|drs|review|third umpire|injury|injured)\b/i,
    label: 'umpire, DRS, or injury information',
  },
  {
    pattern: /\b(win probability|who will win|predict winner|projected score|target|required run rate|rrr)\b/i,
    label: 'target scores, win probability, or projected totals',
  },
];

export function detectUnavailableStatRequest(question: string): string | null {
  for (const item of UNAVAILABLE_STAT_PATTERNS) {
    if (item.pattern.test(question)) {
      return item.label;
    }
  }
  return null;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Deterministic grounded Q&A responder built exclusively from MatchStatsSnapshot.
 */
export function buildFallbackAnswer(
  stats: MatchStatsSnapshot,
  question: string
): string {
  const unavailable = detectUnavailableStatRequest(question);
  if (unavailable) {
    return `Sorry, ${unavailable} is unavailable in the match database right now. Available data for ${stats.matchName}: ${stats.score} in ${stats.overs} overs (RR ${stats.runRate.toFixed(2)}), ${plural(stats.fours, 'four')}, ${plural(stats.sixes, 'six', 'sixes')}, ${plural(stats.extras, 'extra')} (${plural(stats.wides, 'wide')}, ${plural(stats.noBalls, 'no-ball')}), and ${plural(stats.dotBalls, 'dot ball')}.`;
  }

  const q = question.toLowerCase();

  if (/\b(boundar\w*|four\w*|six\w*|4s|6s)\b/.test(q)) {
    return `${stats.matchName} (innings ${stats.currentInnings}) has ${plural(stats.fours, 'four')} and ${plural(stats.sixes, 'six', 'sixes')} (${stats.fours + stats.sixes} total boundaries) in ${stats.overs} overs.`;
  }

  if (/\b(wide\w*|no[- ]?ball\w*|extra\w*|bye\w*|leg[- ]?bye\w*)\b/.test(q)) {
    return `Extras in ${stats.matchName}: ${stats.extras} total (${plural(stats.wides, 'wide')}, ${plural(stats.noBalls, 'no-ball')}, ${plural(stats.legByes, 'leg-bye')}, ${plural(stats.byes, 'bye')}, ${stats.penalties} penalty).`;
  }

  if (/\b(wicket\w*|out|dismissal\w*|fall)\b/.test(q)) {
    const breakdown = Object.entries(stats.dismissalBreakdown)
      .map(([type, count]) => `${count} ${type}`)
      .join(', ');
    return `${plural(stats.wickets, 'wicket')} ${stats.wickets === 1 ? 'has' : 'have'} fallen in ${stats.overs} overs${breakdown ? ` (${breakdown})` : ''}. Current score: ${stats.score}.`;
  }

  if (/\b(dot\w*)\b/.test(q)) {
    return `There have been ${plural(stats.dotBalls, 'dot ball')} across ${stats.legalBalls} legal deliveries (${stats.overs} overs).`;
  }

  if (/\b(best over|highest over|biggest over|most runs in an over)\b/.test(q)) {
    if (!stats.highestOver) {
      return `No deliveries have been recorded yet for ${stats.matchName}, so highest-over statistics are unavailable.`;
    }
    return `The highest-scoring recorded over so far is Over ${stats.highestOver.over} (${stats.highestOver.over}.1–${stats.highestOver.over}.6) with ${plural(stats.highestOver.runs, 'run')}.`;
  }

  if (/\b(recent|last ball|latest|last over|summary)\b/.test(q)) {
    if (!stats.latestBall) {
      return `No deliveries have been persisted yet for ${stats.matchName}. Current status: ${stats.status}.`;
    }
    return `${stats.matchName} is ${stats.status}: ${stats.score} in ${stats.overs} overs (RR ${stats.runRate.toFixed(2)}). Recent deliveries: ${stats.recentBallsSummary.join(', ')}.`;
  }

  if (/\b(run rate|rr)\b/.test(q)) {
    return `The current score for ${stats.matchName} is ${stats.score} in ${formatOvers(stats.legalBalls)} overs with a run rate of ${stats.runRate.toFixed(2)} runs per over.`;
  }

  if (/\b(score|runs|over\w*|status|match|how many|what)\b/.test(q)) {
    return `${stats.matchName} (${stats.status}, innings ${stats.currentInnings}): ${stats.score} in ${stats.overs} overs at a run rate of ${stats.runRate.toFixed(2)}. Runs off bat: ${stats.runsOffBat}, Extras: ${stats.extras}, Boundaries: ${plural(stats.fours, 'four')} & ${plural(stats.sixes, 'six', 'sixes')}.`;
  }

  return `Based on persisted database records for ${stats.matchName} (${stats.status}, innings ${stats.currentInnings}): ${stats.score} in ${stats.overs} overs (RR ${stats.runRate.toFixed(2)}), ${plural(stats.extras, 'extra')}, ${plural(stats.fours, 'four')}, ${plural(stats.sixes, 'six', 'sixes')}. Statistics not stored in the database (such as player names, venue, toss, or win probability) are unavailable.`;
}

export interface AskMatchResult {
  matchId: string;
  answer: string;
  source: CommentarySource;
  stats: Pick<MatchStatsSnapshot, 'score' | 'overs' | 'runRate' | 'status'>;
}

/**
 * Answers a fan question using real MongoDB match & ball statistics only.
 */
export async function answerMatchQuestion(
  matchId: string,
  question: string
): Promise<AskMatchResult> {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const allBalls = await Ball.find({ matchId })
    .sort({ sequence: 1 })
    .lean<BallRecord[]>();

  const stats = buildMatchStatsSnapshot(match, allBalls);

  // Guard unavailable requests deterministically before calling any LLM so it can never hallucinate.
  const unavailable = detectUnavailableStatRequest(question);
  if (unavailable) {
    return {
      matchId,
      answer: buildFallbackAnswer(stats, question),
      source: 'fallback',
      stats: {
        score: stats.score,
        overs: stats.overs,
        runRate: stats.runRate,
        status: stats.status,
      },
    };
  }

  const config = getLlmConfig();
  if (!config) {
    return {
      matchId,
      answer: buildFallbackAnswer(stats, question),
      source: 'fallback',
      stats: {
        score: stats.score,
        overs: stats.overs,
        runRate: stats.runRate,
        status: stats.status,
      },
    };
  }

  const systemInstruction =
    'You are the Krikbuzz Live stats assistant. Answer ONLY using facts in the JSON matchStats object below. Keep answers concise (1-3 sentences). If any requested statistic is missing or listed under unavailableFields, explicitly state it is unavailable. Never invent player names, scores, wickets, venues, tosses, or predictions.';

  try {
    const answer = await callLlmText(
      systemInstruction,
      JSON.stringify({ question, matchStats: stats })
    );
    return {
      matchId,
      answer,
      source: 'llm',
      stats: {
        score: stats.score,
        overs: stats.overs,
        runRate: stats.runRate,
        status: stats.status,
      },
    };
  } catch {
    return {
      matchId,
      answer: buildFallbackAnswer(stats, question),
      source: 'fallback',
      stats: {
        score: stats.score,
        overs: stats.overs,
        runRate: stats.runRate,
        status: stats.status,
      },
    };
  }
}
