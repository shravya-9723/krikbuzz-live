import { ChatMessage } from '../models/ChatMessage';
import { Match } from '../models/Match';
import { User } from '../models/User';
import { AppError } from '../utils/AppError';

export interface ChatMessageDTO {
  id: string;
  matchId: string;
  userId: string;
  senderName: string;
  text: string;
  createdAt: Date;
}

export async function createChatMessage(
  userId: string,
  matchId: string,
  text: string
): Promise<ChatMessageDTO> {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  const user = await User.findById(userId).select('name').lean();
  if (!user) {
    throw new AppError('User associated with this token no longer exists.', 401);
  }

  const created = await ChatMessage.create({
    userId,
    matchId,
    text,
  });

  return {
    id: String(created._id),
    matchId: created.matchId,
    userId: String(created.userId),
    senderName: user.name,
    text: created.text,
    createdAt: created.createdAt,
  };
}

export async function getMatchChatMessages(
  matchId: string,
  limit = 50
): Promise<ChatMessageDTO[]> {
  const matchExists = await Match.exists({ matchId });
  if (!matchExists) {
    throw new AppError(`Match not found: ${matchId}`, 404);
  }

  // Fetch the most recent `limit` messages, then reverse into chronological ascending order.
  const messages = await ChatMessage.find({ matchId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean();

  if (messages.length === 0) {
    return [];
  }

  messages.reverse();

  const userIds = Array.from(new Set(messages.map((m) => String(m.userId))));
  const users = await User.find({ _id: { $in: userIds } })
    .select('name')
    .lean();
  const namesById = new Map(users.map((u) => [String(u._id), u.name]));

  return messages.map((msg) => ({
    id: String(msg._id),
    matchId: msg.matchId,
    userId: String(msg.userId),
    senderName: namesById.get(String(msg.userId)) ?? 'Unknown Fan',
    text: msg.text,
    createdAt: msg.createdAt,
  }));
}
