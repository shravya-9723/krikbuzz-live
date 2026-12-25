import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { ApiError, matchApi } from '../services/api';
import type {
  Ball,
  BallStreamMessage,
  ChatMessage,
  ChatStreamMessage,
  ConnectionStatus,
  Match,
  Scoreboard,
} from '../types/match';
import { getStoredToken } from '../utils/storage';

export const DEMO_MATCH_ID = 'demo';
const SOCKET_PATH = '/ws';
const MAX_RECENT_BALLS = 24;
const INITIAL_RECONNECT_DELAY_MS = 1500;
const MAX_RECONNECT_DELAY_MS = 8000;

export interface LiveMatchState {
  match: Match | null;
  scoreboard: Scoreboard | null;
  latestBall: Ball | null;
  recentBalls: Ball[];
  lastSequence: number;
  connectionStatus: ConnectionStatus;
  connectionMessage: string | null;
  isLoading: boolean;
  error: string | null;
  notFound: boolean;
  reconnect: () => void;
  retryInitialLoad: () => void;
}

function isAuthErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('authentication required') ||
    lower.includes('invalid or expired') ||
    lower.includes('no longer exists')
  );
}

export interface UseLiveMatchOptions {
  onChatMessage?: (message: ChatMessage) => void;
}

export function useLiveMatch(
  matchId = DEMO_MATCH_ID,
  options: UseLiveMatchOptions = {}
): LiveMatchState {
  const [match, setMatch] = useState<Match | null>(null);
  const [scoreboard, setScoreboard] = useState<Scoreboard | null>(null);
  const [latestBall, setLatestBall] = useState<Ball | null>(null);
  const [recentBalls, setRecentBalls] = useState<Ball[]>([]);
  const [lastSequence, setLastSequence] = useState(0);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting');
  const [connectionMessage, setConnectionMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const mountedRef = useRef(true);
  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const isReconnectingRef = useRef(false);
  const onChatMessageRef = useRef<UseLiveMatchOptions['onChatMessage']>(options.onChatMessage);

  useEffect(() => {
    onChatMessageRef.current = options.onChatMessage;
  }, [options.onChatMessage]);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const teardownSocket = useCallback(() => {
    clearReconnectTimer();
    if (socketRef.current) {
      socketRef.current.removeAllListeners();
      socketRef.current.disconnect();
      socketRef.current = null;
    }
  }, [clearReconnectTimer]);

  /**
   * Applies incoming deliveries monotonically and skips duplicates by sequence number.
   */
  const applyBalls = useCallback((incomingBalls: Ball[], incomingScoreboard?: Scoreboard) => {
    if (!mountedRef.current) return;

    const freshBalls: Ball[] = [];
    for (const ball of incomingBalls) {
      if (ball.sequence > lastSeqRef.current) {
        lastSeqRef.current = ball.sequence;
      }
      if (!seenSeqsRef.current.has(ball.sequence)) {
        seenSeqsRef.current.add(ball.sequence);
        freshBalls.push(ball);
      }
    }

    if (freshBalls.length > 0) {
      freshBalls.sort((a, b) => a.sequence - b.sequence);
      const newest = freshBalls[freshBalls.length - 1];

      setLatestBall((prev) =>
        !prev || newest.sequence >= prev.sequence ? newest : prev
      );

      setRecentBalls((prev) => {
        const merged = [...prev, ...freshBalls];
        merged.sort((a, b) => b.sequence - a.sequence);
        return merged.slice(0, MAX_RECENT_BALLS);
      });
    }

    setLastSequence(lastSeqRef.current);

    if (incomingScoreboard) {
      setScoreboard((prev) =>
        !prev || incomingScoreboard.lastSequence >= prev.lastSequence
          ? incomingScoreboard
          : prev
      );
    }
  }, []);

  const scheduleReconnect = useCallback(
    (reconnectFn: () => void) => {
      clearReconnectTimer();
      const attempt = reconnectAttemptRef.current;
      const delay = Math.min(
        INITIAL_RECONNECT_DELAY_MS * Math.pow(1.5, attempt),
        MAX_RECONNECT_DELAY_MS
      );
      reconnectAttemptRef.current = attempt + 1;

      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        if (mountedRef.current) {
          reconnectFn();
        }
      }, delay);
    },
    [clearReconnectTimer]
  );

  const connectSocket = useCallback(
    (isReconnectFlow = false) => {
      const token = getStoredToken();
      if (!token) {
        setConnectionStatus('error');
        setConnectionMessage('Missing authentication token. Please sign in again.');
        return;
      }

      teardownSocket();
      setConnectionStatus(isReconnectFlow ? 'reconnecting' : 'connecting');

      const sinceSeq = lastSeqRef.current;
      const socket = io(matchApi.baseUrl, {
        path: SOCKET_PATH,
        transports: ['websocket', 'polling'],
        reconnection: false,
        forceNew: true,
        query: {
          matchId,
          since: String(sinceSeq),
        },
        auth: {
          token,
        },
      });

      socketRef.current = socket;

      const triggerRestCatchupAndReconnect = async () => {
        if (!mountedRef.current || isReconnectingRef.current) return;
        isReconnectingRef.current = true;
        setConnectionStatus('reconnecting');
        setConnectionMessage('Syncing missed deliveries...');

        try {
          // 1. Refresh match metadata (status, innings, current scoreboard)
          const matchesData = await matchApi.getMatches();
          const refreshedMatch = matchesData.matches.find((m) => m.matchId === matchId) ?? null;
          if (mountedRef.current && refreshedMatch) {
            setMatch(refreshedMatch);
          }

          // 2. Fetch all deliveries missed since our latest known sequence
          const missed = await matchApi.getMatchBalls(matchId, lastSeqRef.current);
          if (mountedRef.current) {
            applyBalls(missed.balls, missed.scoreboard);
            setConnectionMessage(null);
          }
        } catch (err) {
          if (mountedRef.current) {
            const msg =
              err instanceof ApiError
                ? err.message
                : 'Unable to sync missed deliveries. Retrying...';
            setConnectionMessage(msg);
          }
        } finally {
          isReconnectingRef.current = false;
          if (mountedRef.current) {
            // 3. Reconnect socket with the latest known sequence number
            connectSocket(true);
          }
        }
      };

      socket.on('connect', () => {
        if (!mountedRef.current) return;
        reconnectAttemptRef.current = 0;
        setConnectionStatus('connected');
        setConnectionMessage(null);
      });

      socket.on('ball', (message: BallStreamMessage) => {
        if (!mountedRef.current || message.type !== 'ball' || message.matchId !== matchId) {
          return;
        }
        applyBalls([message.ball], message.scoreboard);
        setMatch((prev) =>
          prev && prev.status !== 'live' ? { ...prev, status: 'live' } : prev
        );
      });

      socket.on('chat', (payload: ChatStreamMessage) => {
        if (
          !mountedRef.current ||
          payload.type !== 'chat' ||
          payload.matchId !== matchId ||
          !payload.message
        ) {
          return;
        }
        onChatMessageRef.current?.(payload.message);
      });

      socket.on('sync_complete', (payload: { matchId: string; lastSequence: number }) => {
        if (!mountedRef.current || payload.matchId !== matchId) return;
        if (payload.lastSequence > lastSeqRef.current) {
          lastSeqRef.current = payload.lastSequence;
          setLastSequence(payload.lastSequence);
        }
      });

      socket.on('stream_error', (payload: { error?: string }) => {
        if (!mountedRef.current) return;
        setConnectionStatus('error');
        setConnectionMessage(payload.error || 'Live stream encountered an error.');
      });

      socket.on('connect_error', (err: Error) => {
        if (!mountedRef.current) return;
        const message = err.message || 'Unable to connect to live match stream.';
        setConnectionStatus('error');
        setConnectionMessage(message);

        if (!isAuthErrorMessage(message)) {
          scheduleReconnect(() => {
            void triggerRestCatchupAndReconnect();
          });
        }
      });

      socket.on('disconnect', (reason: string) => {
        if (!mountedRef.current || reason === 'io client disconnect') {
          return;
        }
        setConnectionStatus('disconnected');
        setConnectionMessage('Live connection lost. Reconnecting...');
        scheduleReconnect(() => {
          void triggerRestCatchupAndReconnect();
        });
      });
    },
    [applyBalls, matchId, scheduleReconnect, teardownSocket]
  );

  const manualReconnect = useCallback(() => {
    clearReconnectTimer();
    reconnectAttemptRef.current = 0;

    void (async () => {
      if (isReconnectingRef.current) return;
      isReconnectingRef.current = true;
      setConnectionStatus('reconnecting');
      setConnectionMessage('Syncing missed deliveries...');

      try {
        const matchesData = await matchApi.getMatches();
        const refreshedMatch = matchesData.matches.find((m) => m.matchId === matchId) ?? null;
        if (mountedRef.current && refreshedMatch) {
          setMatch(refreshedMatch);
        }

        const missed = await matchApi.getMatchBalls(matchId, lastSeqRef.current);
        if (mountedRef.current) {
          applyBalls(missed.balls, missed.scoreboard);
          setConnectionMessage(null);
        }
      } catch (err) {
        if (mountedRef.current) {
          const msg =
            err instanceof ApiError
              ? err.message
              : 'Failed to refresh match data before reconnecting.';
          setConnectionMessage(msg);
        }
      } finally {
        isReconnectingRef.current = false;
        if (mountedRef.current) {
          connectSocket(true);
        }
      }
    })();
  }, [applyBalls, clearReconnectTimer, connectSocket, matchId]);

  const loadInitialMatch = useCallback(async () => {
    teardownSocket();
    seenSeqsRef.current = new Set();
    lastSeqRef.current = 0;
    reconnectAttemptRef.current = 0;

    setIsLoading(true);
    setError(null);
    setNotFound(false);
    setMatch(null);
    setScoreboard(null);
    setLatestBall(null);
    setRecentBalls([]);
    setLastSequence(0);
    setConnectionStatus('connecting');
    setConnectionMessage(null);

    try {
      // 1. Fetch demo match from GET /api/matches
      const matchesResponse = await matchApi.getMatches();
      if (!mountedRef.current) return;

      const foundMatch = matchesResponse.matches.find((m) => m.matchId === matchId) ?? null;
      if (!foundMatch) {
        setNotFound(true);
        setConnectionStatus('disconnected');
        setIsLoading(false);
        return;
      }

      setMatch(foundMatch);
      setScoreboard(foundMatch.scoreboard);

      // 2. Fetch existing persisted deliveries from GET /api/matches/:id/balls?since=0
      const ballsResponse = await matchApi.getMatchBalls(matchId, 0);
      if (!mountedRef.current) return;

      applyBalls(ballsResponse.balls, ballsResponse.scoreboard);
      setIsLoading(false);

      // 3. Connect Socket.IO /ws starting from latest known sequence
      connectSocket(false);
    } catch (err) {
      if (!mountedRef.current) return;
      const message =
        err instanceof ApiError
          ? err.message
          : 'Failed to load match data. Please verify the backend is running.';
      setError(message);
      setConnectionStatus('error');
      setIsLoading(false);
    }
  }, [applyBalls, connectSocket, matchId, teardownSocket]);

  useEffect(() => {
    mountedRef.current = true;
    void loadInitialMatch();

    return () => {
      mountedRef.current = false;
      teardownSocket();
    };
  }, [loadInitialMatch, teardownSocket]);

  return {
    match,
    scoreboard,
    latestBall,
    recentBalls,
    lastSequence,
    connectionStatus,
    connectionMessage,
    isLoading,
    error,
    notFound,
    reconnect: manualReconnect,
    retryInitialLoad: () => void loadInitialMatch(),
  };
}
