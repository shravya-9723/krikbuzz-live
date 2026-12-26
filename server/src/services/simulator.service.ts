import { Ball, type DismissalType, type ExtraType } from '../models/Ball';
import { Match } from '../models/Match';
import {
  DEMO_MATCH_ID,
  calculateActivePlayers,
  calculateScoreboard,
  formatOvers,
  seedDemoMatch,
} from './match.service';
import { generateBallCommentary } from './ai.service';
import { toBallDTO, type BallDTO, type BallRecord, type ScoreboardDTO } from '../utils/matchDto';
import type { BallStreamMessage } from '../socket';

export const DEFAULT_INTERVAL_MS = 3000;

const WICKET_DISMISSALS: readonly DismissalType[] = [
  'bowled',
  'caught',
  'lbw',
  'run-out',
  'stumped',
] as const;

interface DeliveryOutcome {
  runsOffBat: number;
  extras: number;
  extraType: ExtraType;
  totalRuns: number;
  isWicket: boolean;
  dismissalType: DismissalType;
  isLegalDelivery: boolean;
}

export type BallBroadcaster = (message: BallStreamMessage) => void;

export interface SimulatorOptions {
  matchId?: string;
  intervalMs?: number;
}

export interface SimulatorStatus {
  running: boolean;
  matchId: string;
  intervalMs: number;
  lastSequence: number;
  emittedCount: number;
}

interface SimulatorState {
  running: boolean;
  starting: boolean;
  matchId: string;
  matchName: string;
  intervalMs: number;
  timer: NodeJS.Timeout | null;
  inFlightTick: Promise<void> | null;
  broadcaster: BallBroadcaster | null;
  currentInnings: number;
  nextSequence: number;
  runsInInnings: number;
  legalBallsInInnings: number;
  wicketsInInnings: number;
  emittedCount: number;
}

const state: SimulatorState = {
  running: false,
  starting: false,
  matchId: DEMO_MATCH_ID,
  matchName: 'India vs Australia',
  intervalMs: DEFAULT_INTERVAL_MS,
  timer: null,
  inFlightTick: null,
  broadcaster: null,
  currentInnings: 1,
  nextSequence: 1,
  runsInInnings: 0,
  legalBallsInInnings: 0,
  wicketsInInnings: 0,
  emittedCount: 0,
};

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * Generates realistic cricket delivery outcomes including dot balls, 1, 2, 3, 4, 6,
 * wides, no-balls, and occasional wickets.
 */
function generateDeliveryOutcome(currentWickets: number): DeliveryOutcome {
  const roll = Math.random();

  // Dot ball (~28%)
  if (roll < 0.28) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      totalRuns: 0,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Single (~28%)
  if (roll < 0.56) {
    return {
      runsOffBat: 1,
      extras: 0,
      extraType: 'none',
      totalRuns: 1,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Double (~11%)
  if (roll < 0.67) {
    return {
      runsOffBat: 2,
      extras: 0,
      extraType: 'none',
      totalRuns: 2,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Triple (~2%)
  if (roll < 0.69) {
    return {
      runsOffBat: 3,
      extras: 0,
      extraType: 'none',
      totalRuns: 3,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Four (~12%)
  if (roll < 0.81) {
    return {
      runsOffBat: 4,
      extras: 0,
      extraType: 'none',
      totalRuns: 4,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Six (~5%)
  if (roll < 0.86) {
    return {
      runsOffBat: 6,
      extras: 0,
      extraType: 'none',
      totalRuns: 6,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    };
  }

  // Wide (~5%) — does not count as a legal delivery
  if (roll < 0.91) {
    return {
      runsOffBat: 0,
      extras: 1,
      extraType: 'wide',
      totalRuns: 1,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: false,
    };
  }

  // No-ball (~4%) — does not count as a legal delivery; may include bat runs
  if (roll < 0.95) {
    const batRoll = Math.random();
    const runsOffBat = batRoll < 0.5 ? 0 : batRoll < 0.8 ? 1 : 4;
    return {
      runsOffBat,
      extras: 1,
      extraType: 'no-ball',
      totalRuns: runsOffBat + 1,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: false,
    };
  }

  // Wicket (~5%) — capped at 10 wickets per innings for realism
  if (currentWickets < 10) {
    return {
      runsOffBat: 0,
      extras: 0,
      extraType: 'none',
      totalRuns: 0,
      isWicket: true,
      dismissalType: randomItem(WICKET_DISMISSALS),
      isLegalDelivery: true,
    };
  }

  // If already 10 down in continuous demo mode, fall back to a dot ball.
  return {
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    isWicket: false,
    dismissalType: 'none',
    isLegalDelivery: true,
  };
}

async function syncStateFromDatabase(): Promise<void> {
  const match = await seedDemoMatch({ matchId: state.matchId, status: 'live' });

  if (match.status !== 'live') {
    await Match.updateOne({ matchId: state.matchId }, { $set: { status: 'live' } });
  }

  const allBalls = await Ball.find({ matchId: state.matchId })
    .sort({ sequence: 1 })
    .lean<BallRecord[]>();

  const scoreboard = calculateScoreboard(allBalls, match.currentInnings);

  state.matchName = `${match.teamA.name} vs ${match.teamB.name}`;
  state.currentInnings = match.currentInnings;
  state.nextSequence = scoreboard.lastSequence + 1;
  state.runsInInnings = scoreboard.runs;
  state.legalBallsInInnings = scoreboard.legalBalls;
  state.wicketsInInnings = scoreboard.wickets;
}

async function persistAndBroadcastNextBall(): Promise<{
  ball: BallDTO;
  scoreboard: ScoreboardDTO;
}> {
  const over = Math.floor(state.legalBallsInInnings / 6);
  const ballInOver = (state.legalBallsInInnings % 6) + 1;
  const sequence = state.nextSequence;
  const outcome = generateDeliveryOutcome(state.wicketsInInnings);

  const projectedRuns = state.runsInInnings + outcome.totalRuns;
  const projectedWickets = state.wicketsInInnings + (outcome.isWicket ? 1 : 0);
  const projectedLegalBalls = state.legalBallsInInnings + (outcome.isLegalDelivery ? 1 : 0);
  const projectedRunRate =
    projectedLegalBalls === 0
      ? 0
      : Number((projectedRuns / (projectedLegalBalls / 6)).toFixed(2));

  // Generate grounded commentary (LLM with rate-limit guard & deterministic fallback).
  const commentary = await generateBallCommentary({
    matchName: state.matchName,
    innings: state.currentInnings,
    over,
    ball: ballInOver,
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns: outcome.totalRuns,
    isWicket: outcome.isWicket,
    dismissalType: outcome.dismissalType,
    isLegalDelivery: outcome.isLegalDelivery,
    score: `${projectedRuns}/${projectedWickets}`,
    overs: formatOvers(projectedLegalBalls),
    runRate: projectedRunRate,
  });

  // Determine current striker, non-striker, and bowler from persisted deliveries.
  const preBalls = await Ball.find({ matchId: state.matchId })
    .sort({ sequence: 1 })
    .lean<BallRecord[]>();
  const currentPlayers = calculateActivePlayers(preBalls, state.currentInnings);

  // 1. Persist ball + player IDs + commentary to MongoDB BEFORE broadcasting to any connected client.
  const created = await Ball.create({
    matchId: state.matchId,
    sequence,
    innings: state.currentInnings,
    over,
    ball: ballInOver,
    runsOffBat: outcome.runsOffBat,
    extras: outcome.extras,
    extraType: outcome.extraType,
    totalRuns: outcome.totalRuns,
    isWicket: outcome.isWicket,
    dismissalType: outcome.dismissalType,
    isLegalDelivery: outcome.isLegalDelivery,
    strikerId: currentPlayers.striker.id,
    nonStrikerId: currentPlayers.nonStriker.id,
    bowlerId: currentPlayers.bowler.id,
    commentary: commentary.text,
    commentarySource: commentary.source,
    timestamp: new Date(),
  });

  // Update in-memory counters only after successful persistence.
  state.nextSequence = sequence + 1;
  state.runsInInnings = projectedRuns;
  if (outcome.isLegalDelivery) {
    state.legalBallsInInnings += 1;
  }
  if (outcome.isWicket) {
    state.wicketsInInnings += 1;
  }
  state.emittedCount += 1;

  // 2. Compute authoritative scoreboard from persisted deliveries.
  const allBalls = await Ball.find({ matchId: state.matchId })
    .sort({ sequence: 1 })
    .lean<BallRecord[]>();
  const scoreboard: ScoreboardDTO = calculateScoreboard(allBalls, state.currentInnings);
  const ballDto = toBallDTO(created);

  // 3. Broadcast persisted ball event (includes persisted commentary).
  if (state.broadcaster) {
    state.broadcaster({
      type: 'ball',
      seq: created.sequence,
      matchId: state.matchId,
      ball: ballDto,
      scoreboard,
    });
  }

  return { ball: ballDto, scoreboard };
}

function scheduleNextTick(delayMs: number): void {
  if (!state.running) {
    return;
  }

  state.timer = setTimeout(() => {
    state.timer = null;
    if (!state.running) {
      return;
    }

    const tickStart = Date.now();
    const tickPromise = (async () => {
      try {
        await persistAndBroadcastNextBall();
      } catch (error) {
        const mongoErr = error as { code?: number };
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Ball simulator tick failed for "${state.matchId}": ${message}`);

        // Self-heal sequence if another writer inserted a ball concurrently.
        if (mongoErr && mongoErr.code === 11000) {
          try {
            await syncStateFromDatabase();
          } catch (syncError) {
            const syncMsg = syncError instanceof Error ? syncError.message : String(syncError);
            console.error(`Ball simulator resync failed: ${syncMsg}`);
          }
        }
      } finally {
        state.inFlightTick = null;
        if (state.running) {
          const elapsed = Date.now() - tickStart;
          // Enforce a sensible minimum gap so slow DB/LLM ticks never burst back-to-back balls.
          const minGapMs = Math.min(state.intervalMs, 2200);
          scheduleNextTick(Math.max(minGapMs, state.intervalMs - elapsed));
        }
      }
    })();

    state.inFlightTick = tickPromise;
  }, delayMs);

  // Avoid keeping the event loop alive solely on behalf of a stopped/orphaned timer.
  state.timer.unref?.();
}

export function setBallBroadcaster(broadcaster: BallBroadcaster | null): void {
  state.broadcaster = broadcaster;
}

/**
 * Starts the ball simulator loop idempotently.
 * Calling this multiple times while running is a safe no-op (prevents duplicate loops).
 */
export async function startBallSimulator(
  options: SimulatorOptions = {}
): Promise<{ started: boolean; alreadyRunning: boolean }> {
  if (state.running || state.starting) {
    return { started: false, alreadyRunning: true };
  }

  state.starting = true;
  state.matchId = options.matchId ?? DEMO_MATCH_ID;
  state.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  state.emittedCount = 0;

  try {
    try {
      await syncStateFromDatabase();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Ball simulator initial sync failed: ${message}`);
      // Do not crash the server on transient startup DB errors; retry on next tick.
    }

    // Respect stopBallSimulator() if called while initial sync was in flight.
    if (!state.starting) {
      return { started: false, alreadyRunning: false };
    }

    state.running = true;
    scheduleNextTick(state.intervalMs);

    console.log(
      `Ball simulator started for match "${state.matchId}" (interval=${state.intervalMs}ms, nextSeq=${state.nextSequence})`
    );

    return { started: true, alreadyRunning: false };
  } finally {
    state.starting = false;
  }
}

/**
 * Safely stops the simulator timer and waits for any in-flight database write to finish.
 */
export async function stopBallSimulator(): Promise<void> {
  state.starting = false;
  state.running = false;

  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }

  if (state.inFlightTick) {
    await state.inFlightTick;
  }

  console.log('Ball simulator stopped.');
}

/**
 * Safely triggers exactly one simulated delivery for a match (admin control).
 * Waits for any in-flight tick so sequence numbers remain strictly monotonic.
 */
export async function triggerSingleDelivery(matchId: string): Promise<{
  ball: BallDTO;
  scoreboard: ScoreboardDTO;
  status: SimulatorStatus;
}> {
  if (state.inFlightTick) {
    await state.inFlightTick;
  }

  const prevMatchId = state.matchId;
  const needResync = prevMatchId !== matchId || state.nextSequence === 1;
  if (prevMatchId !== matchId) {
    state.matchId = matchId;
  }

  let result: { ball: BallDTO; scoreboard: ScoreboardDTO } | undefined;
  const work = (async () => {
    if (needResync || !state.running) {
      await syncStateFromDatabase();
    }
    result = await persistAndBroadcastNextBall();
  })();

  state.inFlightTick = work;
  try {
    await work;
  } finally {
    state.inFlightTick = null;
    if (state.running && prevMatchId !== matchId) {
      state.matchId = prevMatchId;
      await syncStateFromDatabase();
    }
  }

  return {
    ball: result!.ball,
    scoreboard: result!.scoreboard,
    status: getSimulatorStatus(),
  };
}

export function getSimulatorStatus(): SimulatorStatus {
  return {
    running: state.running,
    matchId: state.matchId,
    intervalMs: state.intervalMs,
    lastSequence: Math.max(0, state.nextSequence - 1),
    emittedCount: state.emittedCount,
  };
}
