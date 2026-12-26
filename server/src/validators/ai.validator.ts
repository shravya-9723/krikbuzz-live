import { AppError } from '../utils/AppError';

export const MAX_QUESTION_LENGTH = 500;
export const MIN_QUESTION_LENGTH = 2;

export type SimulateAction = 'start' | 'tick' | 'stop' | 'status';

const VALID_SIMULATE_ACTIONS: readonly SimulateAction[] = [
  'start',
  'tick',
  'stop',
  'status',
] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateAskQuestionInput(body: unknown): { question: string } {
  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  if (typeof body.question !== 'string') {
    throw new AppError('Validation failed.', 400, {
      question: 'Question must be a string.',
    });
  }

  const trimmed = body.question.trim();
  if (trimmed.length === 0) {
    throw new AppError('Validation failed.', 400, {
      question: 'Question cannot be empty.',
    });
  }

  if (trimmed.length < MIN_QUESTION_LENGTH) {
    throw new AppError('Validation failed.', 400, {
      question: `Question must be at least ${MIN_QUESTION_LENGTH} characters long.`,
    });
  }

  if (trimmed.length > MAX_QUESTION_LENGTH) {
    throw new AppError('Validation failed.', 400, {
      question: `Question must be at most ${MAX_QUESTION_LENGTH} characters long.`,
    });
  }

  return { question: trimmed };
}

export function validateSimulateActionInput(body: unknown): { action: SimulateAction } {
  if (body === undefined || body === null) {
    return { action: 'start' };
  }

  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  if (body.action === undefined || body.action === '') {
    return { action: 'start' };
  }

  if (
    typeof body.action !== 'string' ||
    !VALID_SIMULATE_ACTIONS.includes(body.action as SimulateAction)
  ) {
    throw new AppError('Validation failed.', 400, {
      action: 'Action must be one of: start, tick, stop, status.',
    });
  }

  return { action: body.action as SimulateAction };
}
