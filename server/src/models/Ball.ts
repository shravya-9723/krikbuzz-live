import { Schema, model, type Document, type Model } from 'mongoose';

export type ExtraType = 'none' | 'wide' | 'no-ball' | 'bye' | 'leg-bye' | 'penalty';

export type DismissalType =
  | 'none'
  | 'bowled'
  | 'caught'
  | 'lbw'
  | 'run-out'
  | 'stumped'
  | 'hit-wicket'
  | 'retired-out'
  | 'obstructing-field'
  | 'timed-out';

export const EXTRA_TYPES: readonly ExtraType[] = [
  'none',
  'wide',
  'no-ball',
  'bye',
  'leg-bye',
  'penalty',
] as const;

export const ILLEGAL_EXTRA_TYPES: ReadonlySet<ExtraType> = new Set(['wide', 'no-ball']);

export const DISMISSAL_TYPES: readonly DismissalType[] = [
  'none',
  'bowled',
  'caught',
  'lbw',
  'run-out',
  'stumped',
  'hit-wicket',
  'retired-out',
  'obstructing-field',
  'timed-out',
] as const;

export type CommentarySource = 'llm' | 'fallback';

export interface IBall extends Document {
  matchId: string;
  sequence: number;
  innings: number;
  over: number;
  ball: number;
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  dismissalType: DismissalType;
  isLegalDelivery: boolean;
  strikerId?: string;
  nonStrikerId?: string;
  bowlerId?: string;
  commentary?: string;
  commentarySource?: CommentarySource;
  timestamp: Date;
}

const ballSchema = new Schema<IBall>(
  {
    matchId: {
      type: String,
      required: [true, 'Match id is required.'],
      trim: true,
      match: [
        /^[a-zA-Z0-9_-]+$/,
        'Match id must contain only letters, numbers, hyphens, or underscores.',
      ],
    },
    sequence: {
      type: Number,
      required: [true, 'Sequence number is required.'],
      min: [1, 'Sequence number must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'Sequence number must be an integer.',
      },
    },
    innings: {
      type: Number,
      required: [true, 'Innings number is required.'],
      min: [1, 'Innings number must be at least 1.'],
      max: [4, 'Innings number cannot exceed 4.'],
      validate: {
        validator: Number.isInteger,
        message: 'Innings number must be an integer.',
      },
    },
    over: {
      type: Number,
      required: [true, 'Over number is required.'],
      min: [0, 'Over number cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Over number must be an integer.',
      },
    },
    ball: {
      type: Number,
      required: [true, 'Ball number is required.'],
      min: [1, 'Ball number must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'Ball number must be an integer.',
      },
    },
    runsOffBat: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Runs off the bat cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Runs off the bat must be an integer.',
      },
    },
    extras: {
      type: Number,
      required: true,
      default: 0,
      min: [0, 'Extras cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Extras must be an integer.',
      },
    },
    extraType: {
      type: String,
      enum: EXTRA_TYPES,
      required: true,
      default: 'none',
    },
    totalRuns: {
      type: Number,
      required: [true, 'Total runs for the delivery is required.'],
      min: [0, 'Total runs cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Total runs must be an integer.',
      },
    },
    isWicket: {
      type: Boolean,
      required: true,
      default: false,
    },
    dismissalType: {
      type: String,
      enum: DISMISSAL_TYPES,
      required: true,
      default: 'none',
    },
    isLegalDelivery: {
      type: Boolean,
      required: true,
      default: true,
    },
    strikerId: {
      type: String,
      trim: true,
      default: undefined,
    },
    nonStrikerId: {
      type: String,
      trim: true,
      default: undefined,
    },
    bowlerId: {
      type: String,
      trim: true,
      default: undefined,
    },
    commentary: {
      type: String,
      trim: true,
      maxlength: [400, 'Commentary must be at most 400 characters long.'],
      default: undefined,
    },
    commentarySource: {
      type: String,
      enum: ['llm', 'fallback'],
      default: undefined,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    versionKey: false,
  }
);

// Enforce unique, increasing sequence numbers per match and speed up `since` queries.
ballSchema.index({ matchId: 1, sequence: 1 }, { unique: true });

// Keep cricket domain invariants consistent before validation completes.
ballSchema.pre('validate', function () {
  if (ILLEGAL_EXTRA_TYPES.has(this.extraType) && this.isLegalDelivery) {
    this.invalidate(
      'isLegalDelivery',
      `A ${this.extraType} delivery cannot count as a legal delivery.`
    );
  }

  if (this.extraType === 'none' && this.extras !== 0) {
    this.invalidate('extras', 'Extras must be 0 when extraType is "none".');
  }

  if (this.extraType !== 'none' && this.extras <= 0) {
    this.invalidate('extras', `Extras must be greater than 0 when extraType is "${this.extraType}".`);
  }

  const expectedTotal = this.runsOffBat + this.extras;
  if (this.totalRuns !== expectedTotal) {
    this.invalidate(
      'totalRuns',
      `totalRuns (${this.totalRuns}) must equal runsOffBat + extras (${expectedTotal}).`
    );
  }

  if (!this.isWicket && this.dismissalType !== 'none') {
    this.invalidate(
      'dismissalType',
      'dismissalType must be "none" when isWicket is false.'
    );
  }

  if (this.isWicket && this.dismissalType === 'none') {
    this.invalidate(
      'dismissalType',
      'A dismissalType is required when isWicket is true.'
    );
  }
});

export const Ball: Model<IBall> = model<IBall>('Ball', ballSchema);
