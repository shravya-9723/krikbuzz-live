import { Router, type Request, type Response } from 'express';
import { authenticate, authorize } from '../middleware/auth.middleware';

const testRouter = Router();

// Accessible to any authenticated user (fan or admin)
testRouter.get(
  '/protected',
  authenticate,
  authorize('fan', 'admin'),
  (req: Request, res: Response) => {
    res.status(200).json({
      message: 'Protected fan endpoint access granted.',
      user: req.user,
    });
  }
);

// Accessible only to authenticated admin users
testRouter.get(
  '/admin',
  authenticate,
  authorize('admin'),
  (req: Request, res: Response) => {
    res.status(200).json({
      message: 'Admin-only endpoint access granted.',
      user: req.user,
    });
  }
);

export default testRouter;
