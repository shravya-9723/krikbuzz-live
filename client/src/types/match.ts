export type MatchStatus = 'upcoming' | 'live' | 'completed';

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

export interface TeamInfo {
  id: string;
  name: string;
}

export interface BatterStats {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isStriker: boolean;
}

export interface BowlerStats {
  id: string;
  name: string;
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface ActivePlayers {
  isFictionalDemo: true;
  striker: BatterStats;
  nonStriker: BatterStats;
  batters: [BatterStats, BatterStats];
  bowler: BowlerStats;
}

export interface Scoreboard {
  innings: number;
  runs: number;
  runsOffBat: number;
  extras: number;
  wickets: number;
  legalBalls: number;
  totalDeliveries: number;
  overs: string;
  runRate: number;
  lastSequence: number;
  players?: ActivePlayers;
}

export interface Match {
  matchId: string;
  teamA: TeamInfo;
  teamB: TeamInfo;
  status: MatchStatus;
  currentInnings: number;
  scoreboard: Scoreboard;
  createdAt: string;
  updatedAt: string;
}

export type CommentarySource = 'llm' | 'fallback';

export interface Ball {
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
  timestamp: string;
}

export interface MatchesResponse {
  matches: Match[];
}

export interface MatchBallsResponse {
  matchId: string;
  since: number;
  count: number;
  lastSequence: number;
  balls: Ball[];
  scoreboard: Scoreboard;
}

export interface BallStreamMessage {
  type: 'ball';
  seq: number;
  matchId: string;
  ball: Ball;
  scoreboard: Scoreboard;
}

export type ConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export type PredictionBucket = '0-5' | '6-10' | '11+';

export interface Prediction {
  id: string;
  userId: string;
  matchId: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  createdAt: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  correctPredictions: number;
  scoredPredictions: number;
  pendingPredictions: number;
  totalPredictions: number;
  accuracy: number;
}

export interface LeaderboardResponse {
  matchId: string;
  scoringRule: string;
  leaderboard: LeaderboardEntry[];
}

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  senderName: string;
  text: string;
  createdAt: string;
}

export interface ChatMessagesResponse {
  matchId: string;
  count: number;
  messages: ChatMessage[];
}

export interface ChatStreamMessage {
  type: 'chat';
  matchId: string;
  message: ChatMessage;
}

export interface AskMatchResponse {
  matchId: string;
  answer: string;
  source: CommentarySource;
  stats: {
    score: string;
    overs: string;
    runRate: number;
    status: string;
  };
}

export type SimulateAction = 'start' | 'tick' | 'stop' | 'status';

export interface SimulatorStatus {
  running: boolean;
  matchId: string;
  intervalMs: number;
  lastSequence: number;
  emittedCount: number;
}

export interface SimulateResponse {
  action: SimulateAction;
  message?: string;
  started?: boolean;
  alreadyRunning?: boolean;
  ball?: Ball;
  scoreboard?: Scoreboard;
  status: SimulatorStatus;
}
