import { Ball, ILLEGAL_EXTRA_TYPES, type DismissalType, type ExtraType } from '../models/Ball';
import { Match, type IMatch, type MatchStatus, type ITeamInfo } from '../models/Match';
import { AppError } from '../utils/AppError';
import {
  toBallDTO,
  toMatchDTO,
  type ActivePlayersDTO,
  type BallDTO,
  type BallRecord,
  type BatterStatsDTO,
  type BowlerStatsDTO,
  type MatchDTO,
  type PlayerIdentityDTO,
  type ScoreboardDTO,
} from '../utils/matchDto';

export const DEMO_MATCH_ID = 'demo';

export interface DemoPlayersConfig {
  batters: readonly [PlayerIdentityDTO, PlayerIdentityDTO];
  bowler: PlayerIdentityDTO;
}

// Clearly fictional demo roster — no real player identities.
export const DEMO_PLAYERS: DemoPlayersConfig = {
  batters: [
    { id: 'bat-1', name: 'Aarav Rao' },
    { id: 'bat-2', name: 'Kabir Mehta' },
  ],
  bowler: { id: 'bowl-1', name: 'Rohan Iyer' },
};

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
  dismissalType?: DismissalType;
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
 * Returns true if the runs scored on a delivery cause the batters to cross (odd runs).
 * - Standard delivery: odd runsOffBat
 * - Wide: odd additional running extras (extras - 1)
 * - No-ball: odd runsOffBat
 * - Bye / Leg-bye: odd extras
 */
export function shouldRotateStrikeForRuns(
  ball: Pick<ScoreboardBallInput, 'extraType' | 'runsOffBat' | 'extras'>
): boolean {
  if (ball.extraType === 'wide') {
    return Math.max(0, ball.extras - 1) % 2 === 1;
  }
  if (ball.extraType === 'no-ball') {
    return ball.runsOffBat % 2 === 1;
  }
  if (ball.extraType === 'bye' || ball.extraType === 'leg-bye') {
    return ball.extras % 2 === 1;
  }
  if (ball.extraType === 'penalty') {
    return false;
  }
  return ball.runsOffBat % 2 === 1;
}

/**
 * Derives fictional demo batting and bowling statistics and active strike
 * deterministically by replaying persisted deliveries in ascending sequence order.
 */
export function calculateActivePlayers(
  balls: readonly ScoreboardBallInput[],
  innings: number,
  roster: DemoPlayersConfig = DEMO_PLAYERS
): ActivePlayersDTO {
  const ordered = [...balls]
    .filter((b) => b.innings === innings)
    .sort((a, b) => a.sequence - b.sequence);

  const batters: [
    { id: string; name: string; runs: number; balls: number; fours: number; sixes: number },
    { id: string; name: string; runs: number; balls: number; fours: number; sixes: number },
  ] = [
    { id: roster.batters[0].id, name: roster.batters[0].name, runs: 0, balls: 0, fours: 0, sixes: 0 },
    { id: roster.batters[1].id, name: roster.batters[1].name, runs: 0, balls: 0, fours: 0, sixes: 0 },
  ];

  let strikerIdx: 0 | 1 = 0;
  let bowlerLegalBalls = 0;
  let bowlerRunsConceded = 0;
  let bowlerWickets = 0;
  let teamWickets = 0;

  for (const ball of ordered) {
    const striker = batters[strikerIdx];

    // Wides do not count as balls faced by the batter.
    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }

    // Only runs off the bat credit the batter.
    striker.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) striker.fours += 1;
    if (ball.runsOffBat === 6) striker.sixes += 1;

    // Bowler accounting.
    const isLegal = countsAsLegalDelivery(ball);
    if (isLegal) {
      bowlerLegalBalls += 1;
    }

    // Byes, leg-byes, and penalty runs are not charged against the bowler.
    if (
      ball.extraType !== 'bye' &&
      ball.extraType !== 'leg-bye' &&
      ball.extraType !== 'penalty'
    ) {
      bowlerRunsConceded += ball.totalRuns;
    }

    if (ball.isWicket) {
      teamWickets += 1;
      if (ball.dismissalType !== 'run-out' && bowlerWickets < 10 && teamWickets <= 10) {
        bowlerWickets += 1;
      }
    }

    // Rotate striker on odd runs.
    if (shouldRotateStrikeForRuns(ball)) {
      strikerIdx = strikerIdx === 0 ? 1 : 0;
    }

    // Rotate striker at the end of each completed over (6 legal balls).
    if (isLegal && bowlerLegalBalls % 6 === 0) {
      strikerIdx = strikerIdx === 0 ? 1 : 0;
    }
  }

  const toBatterDto = (
    raw: (typeof batters)[number],
    isStriker: boolean
  ): BatterStatsDTO => ({
    ...raw,
    strikeRate:
      raw.balls === 0 ? 0 : Number(((raw.runs / raw.balls) * 100).toFixed(1)),
    isStriker,
  });

  const batter0 = toBatterDto(batters[0], strikerIdx === 0);
  const batter1 = toBatterDto(batters[1], strikerIdx === 1);
  const striker = strikerIdx === 0 ? batter0 : batter1;
  const nonStriker = strikerIdx === 0 ? batter1 : batter0;

  const bowler: BowlerStatsDTO = {
    id: roster.bowler.id,
    name: roster.bowler.name,
    overs: formatOvers(bowlerLegalBalls),
    legalBalls: bowlerLegalBalls,
    runsConceded: bowlerRunsConceded,
    wickets: bowlerWickets,
    economy:
      bowlerLegalBalls === 0
        ? 0
        : Number((bowlerRunsConceded / (bowlerLegalBalls / 6)).toFixed(2)),
  };

  return {
    isFictionalDemo: true,
    striker,
    nonStriker,
    batters: [batter0, batter1],
    bowler,
  };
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
  const players = calculateActivePlayers(balls, innings);

  return {
    innings,
    runs,
    runsOffBat,
    extras,
    wickets: Math.min(10, wickets),
    legalBalls,
    totalDeliveries,
    overs: formatOvers(legalBalls),
    runRate,
    lastSequence,
    players,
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
