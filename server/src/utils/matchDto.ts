import type { IBall, ExtraType, DismissalType } from '../models/Ball';
import type { IMatch, ITeamInfo, MatchStatus } from '../models/Match';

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
    timestamp: ball.timestamp,
  };
}
