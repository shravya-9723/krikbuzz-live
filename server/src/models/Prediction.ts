import { Schema, model, type Document, type Model, type Types } from 'mongoose';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export const PREDICTION_BUCKETS: readonly PredictionBucket[] = [
  '0-5',
  '6-10',
  '11+',
] as const;

export interface IPrediction extends Document {
  userId: Types.ObjectId;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  createdAt: Date;
}

const predictionSchema = new Schema<IPrediction>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User id is required.'],
      index: true,
    },
    matchId: {
      type: String,
      required: [true, 'Match id is required.'],
      trim: true,
      match: [
        /^[a-zA-Z0-9_-]{1,64}$/,
        'Match id must contain only letters, numbers, hyphens, or underscores.',
      ],
    },
    innings: {
      type: Number,
      required: [true, 'Innings number is required.'],
      min: [1, 'Innings must be at least 1.'],
      max: [4, 'Innings cannot exceed 4.'],
      validate: {
        validator: Number.isInteger,
        message: 'Innings must be an integer.',
      },
    },
    over: {
      type: Number,
      required: [true, 'Over number is required.'],
      min: [0, 'Over number cannot be negative.'],
      max: [99, 'Over number cannot exceed 99.'],
      validate: {
        validator: Number.isInteger,
        message: 'Over number must be an integer.',
      },
    },
    bucket: {
      type: String,
      enum: PREDICTION_BUCKETS,
      required: [true, 'Prediction bucket is required.'],
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

// Enforce one prediction per user per match/innings/over at database level.
predictionSchema.index(
  { userId: 1, matchId: 1, innings: 1, over: 1 },
  { unique: true }
);

// Support deterministic leaderboard queries by match.
predictionSchema.index({ matchId: 1, createdAt: 1 });

export const Prediction: Model<IPrediction> = model<IPrediction>(
  'Prediction',
  predictionSchema
);
