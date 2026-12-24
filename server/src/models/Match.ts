import { Schema, model, type Document, type Model } from 'mongoose';

export type MatchStatus = 'upcoming' | 'live' | 'completed';

export const MATCH_STATUSES: readonly MatchStatus[] = ['upcoming', 'live', 'completed'] as const;

export interface ITeamInfo {
  id: string;
  name: string;
}

export interface IMatch extends Document {
  matchId: string;
  teamA: ITeamInfo;
  teamB: ITeamInfo;
  status: MatchStatus;
  currentInnings: number;
  createdAt: Date;
  updatedAt: Date;
}

const teamInfoSchema = new Schema<ITeamInfo>(
  {
    id: {
      type: String,
      required: [true, 'Team id is required.'],
      trim: true,
      minlength: [1, 'Team id cannot be empty.'],
      maxlength: [32, 'Team id must be at most 32 characters long.'],
      match: [/^[a-zA-Z0-9_-]+$/, 'Team id must contain only letters, numbers, hyphens, or underscores.'],
    },
    name: {
      type: String,
      required: [true, 'Team name is required.'],
      trim: true,
      minlength: [2, 'Team name must be at least 2 characters long.'],
      maxlength: [80, 'Team name must be at most 80 characters long.'],
    },
  },
  { _id: false }
);

const matchSchema = new Schema<IMatch>(
  {
    matchId: {
      type: String,
      required: [true, 'Match id is required.'],
      unique: true,
      trim: true,
      minlength: [1, 'Match id cannot be empty.'],
      maxlength: [64, 'Match id must be at most 64 characters long.'],
      match: [
        /^[a-zA-Z0-9_-]+$/,
        'Match id must contain only letters, numbers, hyphens, or underscores.',
      ],
    },
    teamA: {
      type: teamInfoSchema,
      required: [true, 'Team A is required.'],
    },
    teamB: {
      type: teamInfoSchema,
      required: [true, 'Team B is required.'],
    },
    status: {
      type: String,
      enum: MATCH_STATUSES,
      default: 'upcoming',
      required: true,
    },
    currentInnings: {
      type: Number,
      required: true,
      default: 1,
      min: [1, 'Current innings must be at least 1.'],
      max: [4, 'Current innings cannot exceed 4.'],
      validate: {
        validator: Number.isInteger,
        message: 'Current innings must be an integer.',
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export const Match: Model<IMatch> = model<IMatch>('Match', matchSchema);
