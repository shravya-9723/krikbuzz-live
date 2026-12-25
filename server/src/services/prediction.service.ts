import { Ball } from '../models/Ball';
import { Match } from '../models/Match';
import { Prediction, type PredictionBucket } from '../models/Prediction';
import { User } from '../models/User';
import { AppError } from '../utils/AppError';
import { countsAsLegalDelivery } from './match.service';
import type { CreatePredictionInput } from '../validators/prediction.validator';

export const POINTS_PER_CORRECT_PREDICTION = 10;

export const LEADERBOARD_SCORING_RULE =
  '10 points per exact over-runs bucket match (0-5, 6-10, 11+) once an over has 6 legal deliveries (or the match is completed). Pending overs earn 0 points until finished. Ties break by correct predictions, total predictions, earliest prediction timestamp, then name.';

export interface PredictionDTO {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  createdAt: Date;
}

export interface LeaderboardEntryDTO {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
  scoredPredictions: number;
  pendingPredictions: number;
  totalPredictions: number;
  accuracy: number;
}

export interface LeaderboardResult {
  matchId: string;
  scoringRule: string;
  leaderboard: LeaderboardEntryDTO[];
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

interface OverTotals {
  runs: number;
  legalBalls: number;
}

export async function createPrediction(
  userId: string,
  matchId: string,
  input: CreatePredictionInput
): Promise<PredictionDTO> {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  try {
    const created = await Prediction.create({
      userId,
      matchId,
      innings: input.innings,
      over: input.over,
      bucket: input.bucket,
    });

    return {
      id: String(created._id),
      userId: String(created.userId),
      matchId: created.matchId,
      innings: created.innings,
      over: created.over,
      bucket: created.bucket,
      createdAt: created.createdAt,
    };
  } catch (error) {
    const mongoErr = error as { code?: number };
    if (mongoErr && mongoErr.code === 11000) {
      throw new AppError(
        'You have already submitted a prediction for this match, innings, and over.',
        409
      );
    }
    throw error;
  }
}

export async function getMatchLeaderboard(matchId: string): Promise<LeaderboardResult> {
  const match = await Match.findOne({ matchId }).select('matchId status').lean();
  if (!match) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const predictions = await Prediction.find({ matchId })
    .sort({ createdAt: 1, _id: 1 })
    .lean();

  if (predictions.length === 0) {
    return {
      matchId,
      scoringRule: LEADERBOARD_SCORING_RULE,
      leaderboard: [],
    };
  }

  const balls = await Ball.find({ matchId })
    .select('innings over totalRuns extraType isLegalDelivery')
    .lean();

  const overTotals = new Map<string, OverTotals>();
  for (const ball of balls) {
    const key = `${ball.innings}:${ball.over}`;
    const existing = overTotals.get(key) ?? { runs: 0, legalBalls: 0 };
    existing.runs += ball.totalRuns;
    if (countsAsLegalDelivery(ball)) {
      existing.legalBalls += 1;
    }
    overTotals.set(key, existing);
  }

  const userIds = Array.from(new Set(predictions.map((p) => String(p.userId))));
  const users = await User.find({ _id: { $in: userIds } })
    .select('name')
    .lean();
  const namesById = new Map(users.map((u) => [String(u._id), u.name]));

  interface UserAccumulator {
    userId: string;
    name: string;
    points: number;
    correctPredictions: number;
    scoredPredictions: number;
    pendingPredictions: number;
    totalPredictions: number;
    firstPredictionAt: number;
  }

  const statsByUser = new Map<string, UserAccumulator>();

  for (const prediction of predictions) {
    const uid = String(prediction.userId);
    let acc = statsByUser.get(uid);
    if (!acc) {
      acc = {
        userId: uid,
        name: namesById.get(uid) ?? 'Unknown Fan',
        points: 0,
        correctPredictions: 0,
        scoredPredictions: 0,
        pendingPredictions: 0,
        totalPredictions: 0,
        firstPredictionAt: new Date(prediction.createdAt).getTime(),
      };
      statsByUser.set(uid, acc);
    }

    const createdMs = new Date(prediction.createdAt).getTime();
    if (createdMs < acc.firstPredictionAt) {
      acc.firstPredictionAt = createdMs;
    }

    acc.totalPredictions += 1;

    const overKey = `${prediction.innings}:${prediction.over}`;
    const totals = overTotals.get(overKey);
    const isCompleted =
      match.status === 'completed' || (totals !== undefined && totals.legalBalls >= 6);

    if (!isCompleted) {
      acc.pendingPredictions += 1;
      continue;
    }

    acc.scoredPredictions += 1;
    const actualRuns = totals?.runs ?? 0;
    const actualBucket = runsToBucket(actualRuns);
    if (prediction.bucket === actualBucket) {
      acc.correctPredictions += 1;
      acc.points += POINTS_PER_CORRECT_PREDICTION;
    }
  }

  // Deterministic total ordering
  const sorted = Array.from(statsByUser.values()).sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.correctPredictions !== a.correctPredictions) {
      return b.correctPredictions - a.correctPredictions;
    }
    if (b.totalPredictions !== a.totalPredictions) {
      return b.totalPredictions - a.totalPredictions;
    }
    if (a.firstPredictionAt !== b.firstPredictionAt) {
      return a.firstPredictionAt - b.firstPredictionAt;
    }
    const nameCmp = a.name.localeCompare(b.name);
    if (nameCmp !== 0) return nameCmp;
    return a.userId.localeCompare(b.userId);
  });

  const leaderboard: LeaderboardEntryDTO[] = sorted.map((entry, idx) => ({
    rank: idx + 1,
    userId: entry.userId,
    name: entry.name,
    points: entry.points,
    correctPredictions: entry.correctPredictions,
    scoredPredictions: entry.scoredPredictions,
    pendingPredictions: entry.pendingPredictions,
    totalPredictions: entry.totalPredictions,
    accuracy:
      entry.scoredPredictions === 0
        ? 0
        : Math.round((entry.correctPredictions / entry.scoredPredictions) * 100),
  }));

  return {
    matchId,
    scoringRule: LEADERBOARD_SCORING_RULE,
    leaderboard,
  };
}
