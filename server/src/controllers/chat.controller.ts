import type { Request, Response, NextFunction } from 'express';
import {
  createChatMessage,
  getMatchChatMessages,
} from '../services/chat.service';
import { broadcastChatMessage } from '../socket';
import { AppError } from '../utils/AppError';
import { parseChatLimitQuery, validateChatMessageInput } from '../validators/chat.validator';
import { parseMatchIdParam } from '../validators/match.validator';

export async function sendChatMessage(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Authentication required.', 401);
    }

    const matchId = parseMatchIdParam(req.params.id);
    const { text } = validateChatMessageInput(req.body);

    // Persist to MongoDB BEFORE broadcasting to match room.
    const message = await createChatMessage(req.user.id, matchId, text);
    broadcastChatMessage(message);

    res.status(201).json({ message });
  } catch (error) {
    next(error);
  }
}

export async function listChatMessages(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const matchId = parseMatchIdParam(req.params.id);
    const limit = parseChatLimitQuery(req.query.limit);
    const messages = await getMatchChatMessages(matchId, limit);

    res.status(200).json({
      matchId,
      count: messages.length,
      messages,
    });
  } catch (error) {
    next(error);
  }
}
