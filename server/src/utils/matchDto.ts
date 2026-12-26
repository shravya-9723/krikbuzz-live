import type { IBall, ExtraType, DismissalType, CommentarySource } from '../models/Ball';
import type { IMatch, ITeamInfo, MatchStatus } from '../models/Match';

export interface PlayerIdentityDTO {
  id: string;
  name: string;
}

export interface BatterStatsDTO {
  id: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isStriker: boolean;
}

export interface BowlerStatsDTO {
  id: string;
  name: string;
  overs: string;
  legalBalls: number;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface ActivePlayersDTO {
  isFictionalDemo: true;
  striker: BatterStatsDTO;
  nonStriker: BatterStatsDTO;
  batters: [BatterStatsDTO, BatterStatsDTO];
  bowler: BowlerStatsDTO;
}

export interface ScoreboardDTO {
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
  players?: ActivePlayersDTO;
}

export interface MatchDTO {
  matchId: string;
  teamA: ITeamInfo;
  teamB: ITeamInfo;
  status: MatchStatus;
  currentInnings: number;
  scoreboard: ScoreboardDTO;
  createdAt: Date;
  updatedAt: Date;
}

export interface BallDTO {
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

export type MatchRecord = Pick<
  IMatch,
  'matchId' | 'teamA' | 'teamB' | 'status' | 'currentInnings' | 'createdAt' | 'updatedAt'
>;

export type BallRecord = Pick<
  IBall,
  | 'matchId'
  | 'sequence'
  | 'innings'
  | 'over'
  | 'ball'
  | 'runsOffBat'
  | 'extras'
  | 'extraType'
  | 'totalRuns'
  | 'isWicket'
  | 'dismissalType'
  | 'isLegalDelivery'
  | 'strikerId'
  | 'nonStrikerId'
  | 'bowlerId'
  | 'commentary'
  | 'commentarySource'
  | 'timestamp'
>;

export function toMatchDTO(match: MatchRecord, scoreboard: ScoreboardDTO): MatchDTO {
  return {
    matchId: match.matchId,
    teamA: {
      id: match.teamA.id,
      name: match.teamA.name,
    },
    teamB: {
      id: match.teamB.id,
      name: match.teamB.name,
    },
    status: match.status,
    currentInnings: match.currentInnings,
    scoreboard,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
  };
}

export function toBallDTO(ball: BallRecord): BallDTO {
  return {
    matchId: ball.matchId,
    sequence: ball.sequence,
    innings: ball.innings,
    over: ball.over,
    ball: ball.ball,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    dismissalType: ball.dismissalType,
    isLegalDelivery: ball.isLegalDelivery,
    ...(ball.strikerId ? { strikerId: ball.strikerId } : {}),
    ...(ball.nonStrikerId ? { nonStrikerId: ball.nonStrikerId } : {}),
    ...(ball.bowlerId ? { bowlerId: ball.bowlerId } : {}),
    ...(ball.commentary ? { commentary: ball.commentary } : {}),
    ...(ball.commentarySource ? { commentarySource: ball.commentarySource } : {}),
    timestamp: ball.timestamp,
  };
}
