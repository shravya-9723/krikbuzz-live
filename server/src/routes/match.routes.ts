import { Router } from 'express';
import { askMatch, simulateMatch } from '../controllers/ai.controller';
import { listChatMessages, sendChatMessage } from '../controllers/chat.controller';
import { listMatchBalls, listMatches } from '../controllers/match.controller';
import { getLeaderboard, submitPrediction } from '../controllers/prediction.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const matchRouter = Router();

// Match & live ball reads (Day 2)
matchRouter.get('/', listMatches);
matchRouter.get('/:id/balls', listMatchBalls);

// Predictions & leaderboard (Day 3 — JWT protected)
matchRouter.post('/:id/predictions', authenticate, submitPrediction);
matchRouter.get('/:id/leaderboard', authenticate, getLeaderboard);

// Fan chat (Day 3 — JWT protected, Day 4 — moderated)
matchRouter.post('/:id/chat', authenticate, sendChatMessage);
matchRouter.get('/:id/chat', authenticate, listChatMessages);

// AI Match Q&A (Day 4 — JWT protected)
matchRouter.post('/:id/ask', authenticate, askMatch);

// Admin simulator control (Day 4 — Admin only)
matchRouter.post('/:id/simulate', authenticate, authorize('admin'), simulateMatch);

export default matchRouter;
