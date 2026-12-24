import { AppError } from '../utils/AppError';

const MATCH_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const NON_NEGATIVE_INT_REGEX = /^\d+$/;

export function parseMatchIdParam(rawId: unknown): string {
  if (typeof rawId !== 'string') {
    throw new AppError('Match id must be a string.', 400);
  }

  const trimmed = rawId.trim();
  if (!trimmed || !MATCH_ID_REGEX.test(trimmed)) {
    throw new AppError(
      'Invalid match id. Use 1-64 characters containing only letters, numbers, hyphens, or underscores.',
      400
    );
  }

  return trimmed;
}

export function parseSinceQuery(rawSince: unknown): number {
  if (rawSince === undefined || rawSince === '') {
    return 0;
  }

  if (typeof rawSince !== 'string') {
    throw new AppError('Query parameter "since" must be a non-negative integer.', 400);
  }

  const trimmed = rawSince.trim();
  if (!NON_NEGATIVE_INT_REGEX.test(trimmed)) {
    throw new AppError('Query parameter "since" must be a non-negative integer.', 400);
  }

  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new AppError('Query parameter "since" must be a valid non-negative integer.', 400);
  }

  return parsed;
}
