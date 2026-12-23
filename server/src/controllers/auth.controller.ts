import type { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { User } from '../models/User';
import { AppError } from '../utils/AppError';
import { signAuthToken } from '../utils/jwt';
import { toPublicUser } from '../utils/userDto';
import { validateLoginInput, validateSignupInput } from '../validators/auth.validator';

const BCRYPT_SALT_ROUNDS = 12;

export async function signup(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { name, email, password } = validateSignupInput(req.body);

    const existingUser = await User.findOne({ email }).lean();
    if (existingUser) {
      throw new AppError('An account with this email already exists.', 409);
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

    // Public signup always assigns the 'fan' role; admin role cannot be self-selected.
    const user = await User.create({
      name,
      email,
      passwordHash,
      role: 'fan',
    });

    const publicUser = toPublicUser(user);
    const token = signAuthToken({
      sub: publicUser.id,
      email: publicUser.email,
      role: publicUser.role,
    });

    res.status(201).json({
      token,
      user: publicUser,
    });
  } catch (error) {
    next(error);
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, password } = validateLoginInput(req.body);

    const user = await User.findOne({ email }).select('+passwordHash');
    if (!user) {
      throw new AppError('Invalid email or password.', 401);
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordValid) {
      throw new AppError('Invalid email or password.', 401);
    }

    const publicUser = toPublicUser(user);
    const token = signAuthToken({
      sub: publicUser.id,
      email: publicUser.email,
      role: publicUser.role,
    });

    res.status(200).json({
      token,
      user: publicUser,
    });
  } catch (error) {
    next(error);
  }
}

export function getMe(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    next(new AppError('Authentication required.', 401));
    return;
  }

  res.status(200).json({ user: req.user });
}
