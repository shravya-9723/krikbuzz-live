import { Router } from 'express';
import { getMe, login, signup } from '../controllers/auth.controller';
import { authenticate } from '../middleware/auth.middleware';

const authRouter = Router();

authRouter.post('/signup', signup);
authRouter.post('/login', login);
authRouter.get('/me', authenticate, getMe);

export default authRouter;
