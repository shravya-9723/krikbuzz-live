import { Ball, ILLEGAL_EXTRA_TYPES, type ExtraType } from '../models/Ball';
import { Match, type IMatch, type MatchStatus, type ITeamInfo } from '../models/Match';
import { AppError } from '../utils/AppError';
import {
  toBallDTO,
  toMatchDTO,
  type BallDTO,
  type BallRecord,
  type MatchDTO,
  type ScoreboardDTO,
} from '../utils/matchDto';

export const DEMO_MATCH_ID = 'demo';

export interface SeedDemoMatchInput {
  matchId?: string;
  teamA?: ITeamInfo;
  teamB?: ITeamInfo;
  status?: MatchStatus;
  currentInnings?: number;
}

export type ScoreboardBallInput = {
  sequence: number;
  innings: number;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  isLegalDelivery: boolean;
};

/**
 * Formats legal deliveries into cricket over notation (e.g. 32 balls -> "5.2").
 */
export function formatOvers(legalBalls: number): string {
  const safeBalls = Math.max(0, Math.floor(legalBalls));
  const completedOvers = Math.floor(safeBalls / 6);
  const ballsInCurrentOver = safeBalls % 6;
  return `${completedOvers}.${ballsInCurrentOver}`;
}

/**
 * Checks whether a delivery counts as a legal ball in cricket.
 * Wides and no-balls never count toward legal deliveries.
 */
export function countsAsLegalDelivery(
  ball: Pick<ScoreboardBallInput, 'extraType' | 'isLegalDelivery'>
): boolean {
  if (ILLEGAL_EXTRA_TYPES.has(ball.extraType)) {
    return false;
  }
  return ball.isLegalDelivery;
}

/**
 * Calculates a scoreboard purely from persisted deliveries.
 */
export function calculateScoreboard(
  balls: readonly ScoreboardBallInput[],
  innings: number
): ScoreboardDTO {
  let runs = 0;
  let runsOffBat = 0;
  let extras = 0;
  let wickets = 0;
  let legalBalls = 0;
  let totalDeliveries = 0;
  let lastSequence = 0;

  for (const ball of balls) {
    if (ball.sequence > lastSequence) {
      lastSequence = ball.sequence;
    }

    if (ball.innings !== innings) {
      continue;
    }

    totalDeliveries += 1;
    runsOffBat += ball.runsOffBat;
    extras += ball.extras;
    runs += ball.totalRuns;

    if (ball.isWicket) {
      wickets += 1;
    }

    if (countsAsLegalDelivery(ball)) {
      legalBalls += 1;
    }
  }

  const runRate = legalBalls === 0 ? 0 : Number((runs / (legalBalls / 6)).toFixed(2));

  return {
    innings,
    runs,
    runsOffBat,
    extras,
    wickets,
    legalBalls,
    totalDeliveries,
    overs: formatOvers(legalBalls),
    runRate,
    lastSequence,
  };
}

/**
 * Idempotently creates the `demo` match without overwriting existing progress.
 */
export async function seedDemoMatch(options: SeedDemoMatchInput = {}): Promise<IMatch> {
  const matchId = options.matchId ?? DEMO_MATCH_ID;

  const match = await Match.findOneAndUpdate(
    { matchId },
    {
      $setOnInsert: {
        matchId,
        teamA: options.teamA ?? { id: 'ind', name: 'India' },
        teamB: options.teamB ?? { id: 'aus', name: 'Australia' },
        status: options.status ?? 'upcoming',
        currentInnings: options.currentInnings ?? 1,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
      runValidators: true,
    }
  );

  return match;
}

/**
 * Retrieves all matches with scoreboards derived from persisted Ball documents.
 */
export async function getMatches(): Promise<MatchDTO[]> {
  const matches = await Match.find().sort({ createdAt: -1, matchId: 1 }).lean();
  if (matches.length === 0) {
    return [];
  }

  const matchIds = matches.map((m) => m.matchId);
  const allBalls = await Ball.find({ matchId: { $in: matchIds } })
    .sort({ matchId: 1, sequence: 1 })
    .lean<BallRecord[]>();

  const ballsByMatch = new Map<string, BallRecord[]>();
  for (const ball of allBalls) {
    const existing = ballsByMatch.get(ball.matchId);
    if (existing) {
      existing.push(ball);
    } else {
      ballsByMatch.set(ball.matchId, [ball]);
    }
  }

  return matches.map((match) => {
    const matchBalls = ballsByMatch.get(match.matchId) ?? [];
    const scoreboard = calculateScoreboard(matchBalls, match.currentInnings);
    return toMatchDTO(match, scoreboard);
  });
}

export interface MatchBallsResult {
  matchId: string;
  since: number;
  count: number;
  lastSequence: number;
  balls: BallDTO[];
  scoreboard: ScoreboardDTO;
}

/**
 * Retrieves deliveries for a match strictly after `since` sequence in ascending order,
 * alongside the full scoreboard computed from all persisted deliveries for the current innings.
 */
export async function getMatchBalls(matchId: string, since = 0): Promise<MatchBallsResult> {
  const match = await Match.findOne({ matchId }).lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const allBalls = await Ball.find({ matchId })
    .sort({ sequence: 1 })
    .lean<BallRecord[]>();

  const filteredBalls = allBalls.filter((ball) => ball.sequence > since);
  const scoreboard = calculateScoreboard(allBalls, match.currentInnings);

  return {
    matchId: match.matchId,
    since,
    count: filteredBalls.length,
    lastSequence: scoreboard.lastSequence,
    balls: filteredBalls.map(toBallDTO),
    scoreboard,
  };
}
