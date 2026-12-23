import jwt, { type SignOptions } from 'jsonwebtoken';
import { getJwtConfig } from '../config/env';
import type { UserRole } from '../models/User';

export interface JwtTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export function signAuthToken(payload: JwtTokenPayload): string {
  const { secret, expiresIn } = getJwtConfig();
  const options: SignOptions = {
    algorithm: 'HS256',
    expiresIn: expiresIn as SignOptions['expiresIn'],
  };

  return jwt.sign(payload, secret, options);
}

export function verifyAuthToken(token: string): JwtTokenPayload {
  const { secret } = getJwtConfig();
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });

  if (
    typeof decoded !== 'object' ||
    decoded === null ||
    typeof decoded.sub !== 'string' ||
    typeof decoded.email !== 'string' ||
    (decoded.role !== 'fan' && decoded.role !== 'admin')
  ) {
    throw new Error('Invalid token payload.');
  }

  return {
    sub: decoded.sub,
    email: decoded.email,
    role: decoded.role,
  };
}
