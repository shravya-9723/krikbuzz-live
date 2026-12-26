import type { Request, Response, NextFunction } from 'express';
import { Match } from '../models/Match';
import { answerMatchQuestion } from '../services/ai.service';
import {
  getSimulatorStatus,
  startBallSimulator,
  stopBallSimulator,
  triggerSingleDelivery,
} from '../services/simulator.service';
import { AppError } from '../utils/AppError';
import {
  validateAskQuestionInput,
  validateSimulateActionInput,
} from '../validators/ai.validator';
import { parseMatchIdParam } from '../validators/match.validator';

export async function askMatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matchId = parseMatchIdParam(req.params.id);
    const { question } = validateAskQuestionInput(req.body);

    const result = await answerMatchQuestion(matchId, question);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function simulateMatch(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matchId = parseMatchIdParam(req.params.id);
    const { action } = validateSimulateActionInput(req.body);

    const matchExists = await Match.exists({ matchId });
    if (!matchExists) {
      throw new AppError(`Match not found: ${matchId}`, 404);
    }

    if (action === 'status') {
      res.status(200).json({
        action,
        status: getSimulatorStatus(),
      });
      return;
    }

    if (action === 'stop') {
      await stopBallSimulator();
      res.status(200).json({
        action,
        message: 'Ball simulator stopped.',
        status: getSimulatorStatus(),
      });
      return;
    }

    if (action === 'tick') {
      const triggered = await triggerSingleDelivery(matchId);
      res.status(200).json({
        action,
        message: `Generated delivery seq #${triggered.ball.sequence} for "${matchId}".`,
        ball: triggered.ball,
        scoreboard: triggered.scoreboard,
        status: triggered.status,
      });
      return;
    }

    // action === 'start' (default) — idempotent, prevents duplicate loops
    const current = getSimulatorStatus();
    if (current.running && current.matchId !== matchId) {
      throw new AppError(
        `Simulator is already running for match "${current.matchId}". Stop it before starting "${matchId}".`,
        409
      );
    }

    const startResult = await startBallSimulator({ matchId });
    res.status(200).json({
      action,
      started: startResult.started,
      alreadyRunning: startResult.alreadyRunning,
      message: startResult.alreadyRunning
        ? `Ball simulator is already running for "${matchId}".`
        : `Ball simulator started for "${matchId}".`,
      status: getSimulatorStatus(),
    });
  } catch (error) {
    next(error);
  }
}
