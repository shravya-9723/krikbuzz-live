import { Schema, model, type Document, type Model, type Types } from 'mongoose';

export const MAX_CHAT_MESSAGE_LENGTH = 500;

export interface IChatMessage extends Document {
  userId: Types.ObjectId;
  matchId: string;
  text: string;
  createdAt: Date;
}

const chatMessageSchema = new Schema<IChatMessage>(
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
    text: {
      type: String,
      required: [true, 'Message text is required.'],
      trim: true,
      minlength: [1, 'Message cannot be empty.'],
      maxlength: [
        MAX_CHAT_MESSAGE_LENGTH,
        `Message must be at most ${MAX_CHAT_MESSAGE_LENGTH} characters long.`,
      ],
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  }
);

chatMessageSchema.index({ matchId: 1, createdAt: 1 });

export const ChatMessage: Model<IChatMessage> = model<IChatMessage>(
  'ChatMessage',
  chatMessageSchema
);
