import type { Request, Response, NextFunction } from 'express';
import { User, type UserRole } from '../models/User';
import { AppError } from '../utils/AppError';
import { verifyAuthToken } from '../utils/jwt';
import { toPublicUser } from '../utils/userDto';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new AppError('Authentication required. Please provide a Bearer token.', 401);
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new AppError('Authentication token is missing.', 401);
    }

    let payload;
    try {
      payload = verifyAuthToken(token);
    } catch {
      throw new AppError('Invalid or expired authentication token.', 401);
    }

    const user = await User.findById(payload.sub);
    if (!user) {
      throw new AppError('User associated with this token no longer exists.', 401);
    }

    req.user = toPublicUser(user);
    next();
  } catch (error) {
    next(error);
  }
}

export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError('Authentication required.', 401));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(
        new AppError('Forbidden. You do not have permission to access this resource.', 403)
      );
      return;
    }

    next();
  };
}
