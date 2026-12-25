import type { Request, Response, NextFunction } from 'express';
import {
  createPrediction,
  getMatchLeaderboard,
} from '../services/prediction.service';
import { AppError } from '../utils/AppError';
import { parseMatchIdParam } from '../validators/match.validator';
import { validatePredictionInput } from '../validators/prediction.validator';

export async function submitPrediction(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401);
    }

    const matchId = parseMatchIdParam(req.params.id);
    const input = validatePredictionInput(req.body);
    const prediction = await createPrediction(req.user.id, matchId, input);

    res.status(201).json({ prediction });
  } catch (error) {
    next(error);
  }
}

export async function getLeaderboard(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matchId = parseMatchIdParam(req.params.id);
    const result = await getMatchLeaderboard(matchId);

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
