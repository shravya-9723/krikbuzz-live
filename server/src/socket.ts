import type { Server as HttpServer } from 'http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { getClientUrl } from './config/env';
import { Ball, ILLEGAL_EXTRA_TYPES } from './models/Ball';
import { Match } from './models/Match';
import { User } from './models/User';
import { DEMO_MATCH_ID, calculateActivePlayers, formatOvers } from './services/match.service';
import type { ChatMessageDTO } from './services/chat.service';
import { verifyAuthToken } from './utils/jwt';
import {
  toBallDTO,
  type BallDTO,
  type BallRecord,
  type ScoreboardDTO,
} from './utils/matchDto';
import { toPublicUser } from './utils/userDto';
import { parseMatchIdParam, parseSinceQuery } from './validators/match.validator';

export const SOCKET_PATH = '/ws';

export interface BallStreamMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  ball: BallDTO;
  scoreboard: ScoreboardDTO;
}

export interface ChatStreamMessage {
  type: 'chat';
  matchId: string;
  message: ChatMessageDTO;
}

// Active Socket.IO instance reference used for scoped match-room broadcasts.
let ioInstance: SocketIOServer | null = null;

interface SocketStreamState {
  socket: Socket;
  matchId: string;
  since: number;
  replaying: boolean;
  disconnected: boolean;
  lastSentSeq: number;
  buffer: BallStreamMessage[];
}

interface AuthenticatedSocketData {
  userId: string;
  email: string;
  role: 'fan' | 'admin';
  matchId: string;
  since: number;
}

// Active per-match socket streams used for race-free replay + live delivery.
const activeStreamsByMatch = new Map<string, Set<SocketStreamState>>();

function registerStream(state: SocketStreamState): void {
  let set = activeStreamsByMatch.get(state.matchId);
  if (!set) {
    set = new Set();
    activeStreamsByMatch.set(state.matchId, set);
  }
  set.add(state);
}

function unregisterStream(state: SocketStreamState): void {
  state.disconnected = true;
  state.buffer = [];
  const set = activeStreamsByMatch.get(state.matchId);
  if (!set) return;
  set.delete(state);
  if (set.size === 0) {
    activeStreamsByMatch.delete(state.matchId);
  }
}

/**
 * Extracts a JWT from Socket.IO handshake auth payload or Authorization header.
 * Query-string tokens are intentionally not accepted to prevent token leakage in logs.
 */
function extractSocketToken(socket: Socket): string | null {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.trim().replace(/^Bearer\s+/i, '');
  }

  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    return token || null;
  }

  return null;
}

/**
 * Broadcasts a newly persisted ball to all authenticated clients subscribed to the match.
 * Sockets still running replay buffer the message until replay finishes synchronously.
 */
export function broadcastBall(message: BallStreamMessage): void {
  const streams = activeStreamsByMatch.get(message.matchId);
  if (!streams || streams.size === 0) {
    return;
  }

  for (const state of streams) {
    if (state.disconnected) {
      continue;
    }

    if (state.replaying) {
      state.buffer.push(message);
      continue;
    }

    if (message.seq > state.lastSentSeq) {
      state.lastSentSeq = message.seq;
      state.socket.emit('ball', message);
    }
  }
}

/**
 * Broadcasts a persisted fan chat message strictly to clients in that match room.
 */
export function broadcastChatMessage(message: ChatMessageDTO): void {
  if (!ioInstance) {
    return;
  }

  const payload: ChatStreamMessage = {
    type: 'chat',
    matchId: message.matchId,
    message,
  };

  ioInstance.to(`match:${message.matchId}`).emit('chat', payload);
}

function buildScoreboardSnapshot(
  innings: number,
  runs: number,
  runsOffBat: number,
  extras: number,
  wickets: number,
  legalBalls: number,
  totalDeliveries: number,
  lastSequence: number
): ScoreboardDTO {
  const runRate = legalBalls === 0 ? 0 : Number((runs / (legalBalls / 6)).toFixed(2));
  return {
    innings,
    runs,
    runsOffBat,
    extras,
    wickets,
    legalBalls,
    totalDeliveries,
    overs: formatOvers(legalBalls),
    runRate,
    lastSequence,
  };
}

async function replayMissedBalls(state: SocketStreamState): Promise<void> {
  const { socket, matchId, since } = state;

  try {
    const match = await Match.findOne({ matchId }).lean();
    if (!match) {
      socket.emit('stream_error', { error: `Match not found: ${matchId}` });
      socket.disconnect(true);
      return;
    }

    const allBalls = await Ball.find({ matchId })
      .sort({ sequence: 1 })
      .lean<BallRecord[]>();

    if (state.disconnected || !socket.connected) {
      return;
    }

    // Step 1: Compute running scoreboard as we replay deliveries with sequence > since.
    let runs = 0;
    let runsOffBat = 0;
    let extras = 0;
    let wickets = 0;
    let legalBalls = 0;
    let totalDeliveries = 0;
    let lastSequence = 0;

    const seenForReplay: BallRecord[] = [];
    for (const ball of allBalls) {
      seenForReplay.push(ball);
      if (ball.sequence > lastSequence) {
        lastSequence = ball.sequence;
      }

      if (ball.innings === match.currentInnings) {
        totalDeliveries += 1;
        runsOffBat += ball.runsOffBat;
        extras += ball.extras;
        runs += ball.totalRuns;

        if (ball.isWicket) {
          wickets += 1;
        }

        if (!ILLEGAL_EXTRA_TYPES.has(ball.extraType) && ball.isLegalDelivery) {
          legalBalls += 1;
        }
      }

      if (ball.sequence > since && ball.sequence > state.lastSentSeq) {
        const snapshot: ScoreboardDTO = {
          ...buildScoreboardSnapshot(
            match.currentInnings,
            runs,
            runsOffBat,
            extras,
            Math.min(10, wickets),
            legalBalls,
            totalDeliveries,
            lastSequence
          ),
          players: calculateActivePlayers(seenForReplay, match.currentInnings),
        };

        state.lastSentSeq = ball.sequence;
        const message: BallStreamMessage = {
          type: 'ball',
          seq: ball.sequence,
          matchId,
          ball: toBallDTO(ball),
          scoreboard: snapshot,
        };
        socket.emit('ball', message);
      }
    }

    // Step 2: Synchronously drain any live deliveries that arrived during replay.
    // Because there is no `await` between replay emission and this drain, live updates
    // cannot interleave, duplicate, or jump ahead of replayed deliveries.
    if (state.buffer.length > 0) {
      state.buffer.sort((a, b) => a.seq - b.seq);
      for (const buffered of state.buffer) {
        if (buffered.seq > state.lastSentSeq) {
          state.lastSentSeq = buffered.seq;
          socket.emit('ball', buffered);
        }
      }
      state.buffer = [];
    }

    state.replaying = false;
    socket.emit('sync_complete', {
      matchId,
      lastSequence: state.lastSentSeq,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Socket replay failed for ${socket.id} (${matchId}): ${message}`);
    unregisterStream(state);
    if (socket.connected) {
      socket.emit('stream_error', { error: 'Failed to replay match deliveries.' });
      socket.disconnect(true);
    }
  }
}

export function createSocketServer(httpServer: HttpServer): SocketIOServer {
  activeStreamsByMatch.clear();

  const io = new SocketIOServer(httpServer, {
    path: SOCKET_PATH,
    cors: {
      origin: getClientUrl(),
      methods: ['GET', 'POST'],
      credentials: true,
    },
  });
  ioInstance = io;

  // Authenticate JWT and validate subscription params before accepting connection.
  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        next(new Error('Authentication required. Provide a valid JWT in auth.token or Authorization header.'));
        return;
      }

      let payload;
      try {
        payload = verifyAuthToken(token);
      } catch {
        next(new Error('Invalid or expired authentication token.'));
        return;
      }

      const user = await User.findById(payload.sub);
      if (!user) {
        next(new Error('User associated with this token no longer exists.'));
        return;
      }

      const rawMatchId = socket.handshake.query.matchId ?? DEMO_MATCH_ID;
      const matchId = parseMatchIdParam(rawMatchId);
      const since = parseSinceQuery(socket.handshake.query.since);

      const matchExists = await Match.exists({ matchId });
      if (!matchExists) {
        next(new Error(`Match not found: ${matchId}`));
        return;
      }

      const publicUser = toPublicUser(user);
      const socketData: AuthenticatedSocketData = {
        userId: publicUser.id,
        email: publicUser.email,
        role: publicUser.role,
        matchId,
        since,
      };
      socket.data = socketData;

      next();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Socket authentication failed.';
      next(new Error(message));
    }
  });

  io.on('connection', (socket: Socket) => {
    const data = socket.data as AuthenticatedSocketData;
    const state: SocketStreamState = {
      socket,
      matchId: data.matchId,
      since: data.since,
      replaying: true,
      disconnected: false,
      lastSentSeq: data.since,
      buffer: [],
    };

    // Register BEFORE any async replay query so concurrent live balls are buffered safely.
    registerStream(state);
    void socket.join(`match:${data.matchId}`);

    console.log(
      `Socket connected: ${socket.id} (user=${data.email}, matchId=${data.matchId}, since=${data.since})`
    );

    socket.on('disconnect', (reason: string) => {
      unregisterStream(state);
      console.log(`Socket disconnected: ${socket.id} (${reason})`);
    });

    void replayMissedBalls(state);
  });

  return io;
}
