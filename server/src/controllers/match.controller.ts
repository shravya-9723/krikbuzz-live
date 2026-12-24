import type { Request, Response, NextFunction } from 'express';
import { getMatchBalls, getMatches } from '../services/match.service';
import { parseMatchIdParam, parseSinceQuery } from '../validators/match.validator';

export async function listMatches(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matches = await getMatches();
    res.status(200).json({ matches });
  } catch (error) {
    next(error);
  }
}

export async function listMatchBalls(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matchId = parseMatchIdParam(req.params.id);
    const since = parseSinceQuery(req.query.since);

    const result = await getMatchBalls(matchId, since);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
