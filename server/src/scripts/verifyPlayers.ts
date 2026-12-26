import http from 'http';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { createApp } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { Ball } from '../models/Ball';
import { Match } from '../models/Match';
import { User } from '../models/User';
import {
  calculateActivePlayers,
  calculateScoreboard,
  shouldRotateStrikeForRuns,
  type ScoreboardBallInput,
} from '../services/match.service';
import {
  setBallBroadcaster,
  stopBallSimulator,
  triggerSingleDelivery,
} from '../services/simulator.service';
import {
  SOCKET_PATH,
  broadcastBall,
  createSocketServer,
  type BallStreamMessage,
} from '../socket';
import { signAuthToken } from '../utils/jwt';

dotenv.config();

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(name: string, passed: boolean, detail: string) {
  results.push({ name, passed, detail });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name} — ${detail}`);
}

async function run(): Promise<void> {
  // 1. Unit check: odd-run strike rotation helper
  const rotOk =
    shouldRotateStrikeForRuns({ extraType: 'none', runsOffBat: 0, extras: 0 }) === false &&
    shouldRotateStrikeForRuns({ extraType: 'none', runsOffBat: 1, extras: 0 }) === true &&
    shouldRotateStrikeForRuns({ extraType: 'none', runsOffBat: 2, extras: 0 }) === false &&
    shouldRotateStrikeForRuns({ extraType: 'none', runsOffBat: 3, extras: 0 }) === true &&
    shouldRotateStrikeForRuns({ extraType: 'wide', runsOffBat: 0, extras: 1 }) === false &&
    shouldRotateStrikeForRuns({ extraType: 'wide', runsOffBat: 0, extras: 2 }) === true &&
    shouldRotateStrikeForRuns({ extraType: 'no-ball', runsOffBat: 1, extras: 1 }) === true &&
    shouldRotateStrikeForRuns({ extraType: 'no-ball', runsOffBat: 4, extras: 1 }) === false &&
    shouldRotateStrikeForRuns({ extraType: 'leg-bye', runsOffBat: 0, extras: 1 }) === true;
  record(
    'Odd-run strike rotation rules (dots, 1, 2, 3, wide, no-ball, leg-bye)',
    rotOk,
    `rotOk=${rotOk}`
  );

  // 2. Complete over simulation verifying batters, bowler, extras, wickets, run-out, and over-end rotation
  // Sequence:
  // seq 1 (0.1): Dot -> bat-1 (0, 1b), strike stays bat-1, bowl (0.1, 0r, 0w)
  // seq 2 (0.2): Single -> bat-1 (1, 2b), rotates to bat-2, bowl (0.2, 1r, 0w)
  // seq 3 (0.3): Wide (+1) -> bat-2 balls UNCHANGED (0), rotates stays bat-2, bowl (0.2, 2r, 0w)
  // seq 4 (0.3): No-ball (+1) + 1 bat run -> bat-2 (1, 1b), rotates to bat-1, bowl (0.2, 4r, 0w)
  // seq 5 (0.3): Four -> bat-1 (5, 3b, 1x4), stays bat-1, bowl (0.3, 8r, 0w)
  // seq 6 (0.4): Leg-bye (+1) -> bat-1 (5, 4b), bowl runs UNCHANGED (8r), rotates to bat-2, bowl (0.4, 8r, 0w)
  // seq 7 (0.5): Bowled wicket -> bat-2 (1, 2b), bowl (0.5, 8r, 1w), stays bat-2
  // seq 8 (0.6): Six -> bat-2 (7, 3b, 1x6), end-of-over rotates to bat-1, bowl (1.0, 14r, 1w)
  const over1: ScoreboardBallInput[] = [
    { sequence: 1, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 2, innings: 1, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 3, innings: 1, runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: false },
    { sequence: 4, innings: 1, runsOffBat: 1, extras: 1, extraType: 'no-ball', totalRuns: 2, isWicket: false, dismissalType: 'none', isLegalDelivery: false },
    { sequence: 5, innings: 1, runsOffBat: 4, extras: 0, extraType: 'none', totalRuns: 4, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 6, innings: 1, runsOffBat: 0, extras: 1, extraType: 'leg-bye', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 7, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: true, dismissalType: 'bowled', isLegalDelivery: true },
    { sequence: 8, innings: 1, runsOffBat: 6, extras: 0, extraType: 'none', totalRuns: 6, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
  ];

  const p1 = calculateActivePlayers(over1, 1);
  const bat1 = p1.batters[0];
  const bat2 = p1.batters[1];
  const bowl = p1.bowler;
  const over1Ok =
    p1.isFictionalDemo === true &&
    p1.striker.id === 'bat-1' &&
    p1.nonStriker.id === 'bat-2' &&
    bat1.runs === 5 &&
    bat1.balls === 4 &&
    bat1.fours === 1 &&
    bat2.runs === 7 &&
    bat2.balls === 3 &&
    bat2.sixes === 1 &&
    bowl.legalBalls === 6 &&
    bowl.overs === '1.0' &&
    bowl.runsConceded === 14 &&
    bowl.wickets === 1 &&
    bowl.economy === 14;
  record(
    'Over 1 player stats (dots, 1, wide, no-ball+1, 4, leg-bye, bowled, 6 & over-end rotation)',
    over1Ok,
    JSON.stringify({ striker: p1.striker.id, bat1: `${bat1.runs}(${bat1.balls})`, bat2: `${bat2.runs}(${bat2.balls})`, bowl: `${bowl.overs}-${bowl.runsConceded}-${bowl.wickets}` })
  );

  // 3. Odd run on ball x.6 keeps SAME striker (double swap: odd run + end of over)
  // Plus run-out does NOT credit bowler with a wicket.
  const over2: ScoreboardBallInput[] = [
    ...over1,
    { sequence: 9, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: true, dismissalType: 'run-out', isLegalDelivery: true },
    { sequence: 10, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 11, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 12, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    { sequence: 13, innings: 1, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    // Ball 1.6: single -> double swap keeps bat-1 on strike!
    { sequence: 14, innings: 1, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
  ];
  const p2 = calculateActivePlayers(over2, 1);
  record(
    'Odd run on ball 6 retains strike & run-out does not credit bowler wicket',
    p2.striker.id === 'bat-1' && p2.bowler.wickets === 1 && p2.bowler.overs === '2.0',
    `striker=${p2.striker.id} bowlerWickets=${p2.bowler.wickets} overs=${p2.bowler.overs}`
  );

  // 4. Wickets never exceed 10
  const twelveWickets: ScoreboardBallInput[] = Array.from({ length: 12 }, (_, idx) => ({
    sequence: idx + 1,
    innings: 1,
    runsOffBat: 0,
    extras: 0,
    extraType: 'none',
    totalRuns: 0,
    isWicket: true,
    dismissalType: 'bowled',
    isLegalDelivery: true,
  }));
  const capBoard = calculateScoreboard(twelveWickets, 1);
  record(
    'Team and bowler wickets capped at 10',
    capBoard.wickets === 10 && capBoard.players?.bowler.wickets === 10,
    `teamWickets=${capBoard.wickets} bowlerWickets=${String(capBoard.players?.bowler.wickets)}`
  );

  // 5. Integration check with MongoDB Atlas, REST endpoints & Socket.IO `/ws`
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  await connectDatabase(mongodbUri);

  const stamp = Date.now();
  const matchId = `verify-players-${stamp}`;
  const fan = await User.create({
    name: 'Players Test Fan',
    email: `verify-players-fan-${stamp}@example.com`,
    passwordHash: await bcrypt.hash('Password123!', 10),
    role: 'fan',
  });
  const token = signAuthToken({ sub: String(fan._id), email: fan.email, role: fan.role });

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);
  setBallBroadcaster(broadcastBall);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  let socket: ClientSocket | null = null;

  try {
    await Match.create({
      matchId,
      teamA: { id: 'ind', name: 'India' },
      teamB: { id: 'aus', name: 'Australia' },
      status: 'live',
      currentInnings: 1,
    });

    socket = await new Promise<ClientSocket>((resolve, reject) => {
      const s = ioClient(baseUrl, {
        path: SOCKET_PATH,
        transports: ['websocket'],
        reconnection: false,
        forceNew: true,
        query: { matchId, since: '0' },
        auth: { token },
      });
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });

    const received: BallStreamMessage[] = [];
    socket.on('ball', (msg: BallStreamMessage) => received.push(msg));

    const tickResult = await triggerSingleDelivery(matchId);
    await new Promise((resolve) => setTimeout(resolve, 300));

    const ballsResp = await fetch(`${baseUrl}/api/matches/${matchId}/balls?since=0`);
    const ballsJson = (await ballsResp.json()) as {
      balls: Array<{ strikerId?: string; nonStrikerId?: string; bowlerId?: string }>;
      scoreboard: { players?: { isFictionalDemo?: boolean; bowler?: { name?: string } } };
    };
    const matchesResp = await fetch(`${baseUrl}/api/matches`);
    const matchesJson = (await matchesResp.json()) as {
      matches: Array<{ matchId: string; scoreboard: { players?: { isFictionalDemo?: boolean } } }>;
    };
    const matchEntry = matchesJson.matches.find((m) => m.matchId === matchId);

    const restHasPlayers =
      ballsResp.status === 200 &&
      ballsJson.scoreboard.players?.isFictionalDemo === true &&
      ballsJson.scoreboard.players?.bowler?.name === 'Rohan Iyer' &&
      ballsJson.balls[0]?.strikerId === 'bat-1' &&
      ballsJson.balls[0]?.nonStrikerId === 'bat-2' &&
      ballsJson.balls[0]?.bowlerId === 'bowl-1' &&
      matchEntry?.scoreboard.players?.isFictionalDemo === true;

    const wsHasPlayers =
      received.length === 1 &&
      received[0].scoreboard.players?.isFictionalDemo === true &&
      received[0].ball.strikerId === 'bat-1' &&
      received[0].ball.bowlerId === 'bowl-1';

    record(
      'REST & Socket.IO include fictional player stats & persisted player IDs',
      restHasPlayers && wsHasPlayers && tickResult.scoreboard.players?.isFictionalDemo === true,
      `restHasPlayers=${restHasPlayers} wsHasPlayers=${wsHasPlayers} striker=${String(ballsJson.balls[0]?.strikerId)}`
    );
  } finally {
    await stopBallSimulator();
    setBallBroadcaster(null);
    if (socket?.connected) socket.disconnect();
    io.close();
    httpServer.close();
    await Ball.deleteMany({ matchId });
    await Match.deleteOne({ matchId });
    await User.deleteOne({ _id: fan._id });
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Player verification script error:', error);
  process.exit(1);
});
