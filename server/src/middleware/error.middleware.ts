import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { AppError } from '../utils/AppError';

interface MongoDuplicateKeyError {
  code?: number;
  keyPattern?: Record<string, number>;
}

interface JsonSyntaxError extends SyntaxError {
  status?: number;
  body?: unknown;
}

export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  // Malformed JSON request body
  if (
    err instanceof SyntaxError &&
    (err as JsonSyntaxError).status === 400 &&
    'body' in (err as JsonSyntaxError)
  ) {
    res.status(400).json({ error: 'Invalid JSON payload in request body.' });
    return;
  }

  // MongoDB duplicate key violation (e.g. unique email, matchId, or match sequence)
  const mongoErr = err as MongoDuplicateKeyError;
  if (mongoErr && mongoErr.code === 11000) {
    const fields = mongoErr.keyPattern ? Object.keys(mongoErr.keyPattern) : ['field'];
    const message =
      fields.length === 1 && fields[0] === 'email'
        ? 'An account with that email already exists.'
        : `A record with that ${fields.join(', ')} already exists.`;
    res.status(409).json({
      error: message,
    });
    return;
  }

  // Mongoose validation error
  if (err instanceof mongoose.Error.ValidationError) {
    const details: Record<string, string> = {};
    for (const [key, validationErr] of Object.entries(err.errors)) {
      details[key] = validationErr.message;
    }
    res.status(400).json({
      error: 'Validation failed.',
      details,
    });
    return;
  }

  // Mongoose invalid ObjectId cast error
  if (err instanceof mongoose.Error.CastError) {
    res.status(400).json({ error: `Invalid value for ${err.path}.` });
    return;
  }

  // Unexpected internal error
  console.error('Unhandled server error:', err);
  res.status(500).json({ error: 'Internal server error.' });
}
