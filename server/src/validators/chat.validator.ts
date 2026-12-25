import { MAX_CHAT_MESSAGE_LENGTH } from '../models/ChatMessage';
import { AppError } from '../utils/AppError';

const DEFAULT_CHAT_LIMIT = 50;
const MAX_CHAT_LIMIT = 100;
const POSITIVE_INT_REGEX = /^\d+$/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateChatMessageInput(body: unknown): { text: string } {
  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  if (typeof body.text !== 'string') {
    throw new AppError('Validation failed.', 400, {
      text: 'Message text must be a string.',
    });
  }

  const trimmed = body.text.trim();
  if (trimmed.length === 0) {
    throw new AppError('Validation failed.', 400, {
      text: 'Message cannot be empty.',
    });
  }

  if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
    throw new AppError('Validation failed.', 400, {
      text: `Message must be at most ${MAX_CHAT_MESSAGE_LENGTH} characters long.`,
    });
  }

  return { text: trimmed };
}

export function parseChatLimitQuery(rawLimit: unknown): number {
  if (rawLimit === undefined || rawLimit === '') {
    return DEFAULT_CHAT_LIMIT;
  }

  if (typeof rawLimit !== 'string' || !POSITIVE_INT_REGEX.test(rawLimit.trim())) {
    throw new AppError(
      `Query parameter "limit" must be an integer between 1 and ${MAX_CHAT_LIMIT}.`,
      400
    );
  }

  const parsed = Number.parseInt(rawLimit.trim(), 10);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_CHAT_LIMIT) {
    throw new AppError(
      `Query parameter "limit" must be an integer between 1 and ${MAX_CHAT_LIMIT}.`,
      400
    );
  }

  return parsed;
}
