import { PREDICTION_BUCKETS, type PredictionBucket } from '../models/Prediction';
import { AppError } from '../utils/AppError';

export interface CreatePredictionInput {
  innings: number;
  over: number;
  bucket: PredictionBucket;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validatePredictionInput(body: unknown): CreatePredictionInput {
  if (!isPlainObject(body)) {
    throw new AppError('Request body must be a JSON object.', 400);
  }

  const errors: Record<string, string> = {};

  const innings = body.innings;
  if (typeof innings !== 'number' || !Number.isInteger(innings) || innings < 1 || innings > 4) {
    errors.innings = 'Innings must be an integer between 1 and 4.';
  }

  const over = body.over;
  if (typeof over !== 'number' || !Number.isInteger(over) || over < 0 || over > 99) {
    errors.over = 'Over must be an integer between 0 and 99.';
  }

  const bucket = body.bucket;
  if (
    typeof bucket !== 'string' ||
    !PREDICTION_BUCKETS.includes(bucket as PredictionBucket)
  ) {
    errors.bucket = 'Bucket must be one of: 0-5, 6-10, 11+.';
  }

  if (Object.keys(errors).length > 0) {
    throw new AppError('Validation failed.', 400, errors);
  }

  return {
    innings: innings as number,
    over: over as number,
    bucket: bucket as PredictionBucket,
  };
}
