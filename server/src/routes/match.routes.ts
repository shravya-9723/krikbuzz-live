import { Router } from 'express';
import { listMatchBalls, listMatches } from '../controllers/match.controller';

const matchRouter = Router();

matchRouter.get('/', listMatches);
matchRouter.get('/:id/balls', listMatchBalls);

export default matchRouter;
