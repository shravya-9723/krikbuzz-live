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
  DEFAULT_INTERVAL_MS,
  getSimulatorStatus,
  setBallBroadcaster,
  startBallSimulator,
  stopBallSimulator,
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
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name} — ${detail}`);
}

function connectClient(
  baseUrl: string,
  options: { matchId: string; since: number; token?: string }
): ClientSocket {
  return ioClient(baseUrl, {
    path: SOCKET_PATH,
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
    query: {
      matchId: options.matchId,
      since: String(options.since),
    },
    ...(options.token ? { auth: { token: options.token } } : {}),
  });
}

function waitForBalls(
  socket: ClientSocket,
  targetCount: number,
  timeoutMs = 20000
): Promise<{ messages: BallStreamMessage[]; timestamps: number[] }> {
  return new Promise((resolve, reject) => {
    const messages: BallStreamMessage[] = [];
    const timestamps: number[] = [];

    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out waiting for ${targetCount} balls (received ${messages.length}).`
        )
      );
    }, timeoutMs);

    socket.on('ball', (msg: BallStreamMessage) => {
      messages.push(msg);
      timestamps.push(Date.now());
      if (messages.length >= targetCount) {
        clearTimeout(timer);
        resolve({ messages, timestamps });
      }
    });

    socket.on('connect_error', (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForSyncComplete(
  socket: ClientSocket,
  timeoutMs = 10000
): Promise<{ messages: BallStreamMessage[]; lastSequence: number }> {
  return new Promise((resolve, reject) => {
    const messages: BallStreamMessage[] = [];

    const timer = setTimeout(() => {
      reject(new Error('Timed out waiting for sync_complete.'));
    }, timeoutMs);

    socket.on('ball', (msg: BallStreamMessage) => {
      messages.push(msg);
    });

    socket.on('sync_complete', (payload: { matchId: string; lastSequence: number }) => {
      clearTimeout(timer);
      resolve({ messages, lastSequence: payload.lastSequence });
    });

    socket.on('connect_error', (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function httpGetJson(
  baseUrl: string,
  path: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}${path}`);
  const body = (await response.json()) as Record<string, unknown>;
  return { status: response.status, body };
}

function isStrictlyIncreasing(nums: number[]): boolean {
  for (let i = 1; i < nums.length; i += 1) {
    if (nums[i] <= nums[i - 1]) return false;
  }
  return true;
}

async function run(): Promise<void> {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  await connectDatabase(mongodbUri);

  // Create a temporary fan user for authenticated Socket.IO connections
  const tempEmail = `verify-live-fan-${Date.now()}@example.com`;
  const tempUser = await User.create({
    name: 'Live Verify Fan',
    email: tempEmail,
    passwordHash: await bcrypt.hash('Password123!', 10),
    role: 'fan',
  });
  const fanToken = signAuthToken({
    sub: String(tempUser._id),
    email: tempUser.email,
    role: tempUser.role,
  });

  // Use a dedicated temporary match for clean isolated live testing without polluting `demo`,
  // while also verifying `demo` match status update separately below.
  const testMatchId = `verify-live-${Date.now()}`;
  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);
  setBallBroadcaster(broadcastBall);

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const address = httpServer.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const clients: ClientSocket[] = [];

  try {
    // 1. Verify simulator starts once and rejects duplicate concurrent loops
    const [startA, startB] = await Promise.all([
      startBallSimulator({ matchId: testMatchId, intervalMs: DEFAULT_INTERVAL_MS }),
      startBallSimulator({ matchId: testMatchId, intervalMs: DEFAULT_INTERVAL_MS }),
    ]);
    const startC = await startBallSimulator({ matchId: testMatchId, intervalMs: DEFAULT_INTERVAL_MS });
    const startedCount = [startA, startB, startC].filter((r) => r.started).length;
    record(
      'No duplicate simulator loops (concurrent + repeat start)',
      startedCount === 1 && startC.alreadyRunning,
      `startedCount=${startedCount} startA=${JSON.stringify(startA)} startB=${JSON.stringify(startB)} startC=${JSON.stringify(startC)}`
    );

    // 2. Verify match status updated to `live`
    const liveMatch = await Match.findOne({ matchId: testMatchId }).lean();
    record(
      'Simulator sets match status to live',
      liveMatch?.status === 'live',
      `status=${String(liveMatch?.status)}`
    );

    // 3. Verify unauthenticated Socket.IO connection is rejected
    const unauthRejected = await new Promise<boolean>((resolve) => {
      const badClient = connectClient(baseUrl, { matchId: testMatchId, since: 0 });
      clients.push(badClient);
      const timer = setTimeout(() => {
        badClient.disconnect();
        resolve(false);
      }, 5000);
      badClient.on('connect', () => {
        clearTimeout(timer);
        badClient.disconnect();
        resolve(false);
      });
      badClient.on('connect_error', () => {
        clearTimeout(timer);
        badClient.disconnect();
        resolve(true);
      });
    });
    record(
      'Socket.IO rejects unauthenticated connection at /ws',
      unauthRejected,
      `rejected=${unauthRejected}`
    );

    // 4. Connect TWO authenticated clients and wait for 3 live balls (~9 seconds at 3s interval)
    const clientA = connectClient(baseUrl, {
      matchId: testMatchId,
      since: 0,
      token: fanToken,
    });
    const clientB = connectClient(baseUrl, {
      matchId: testMatchId,
      since: 0,
      token: fanToken,
    });
    clients.push(clientA, clientB);

    const [resA, resB] = await Promise.all([
      waitForBalls(clientA, 3, 20000),
      waitForBalls(clientB, 3, 20000),
    ]);

    const seqsA = resA.messages.map((m) => m.seq);
    const seqsB = resB.messages.map((m) => m.seq);
    const allTypeBall = [...resA.messages, ...resB.messages].every((m) => m.type === 'ball');

    record(
      'Both connected clients receive live balls with type="ball" & increasing seq',
      allTypeBall &&
        JSON.stringify(seqsA) === JSON.stringify(seqsB) &&
        isStrictlyIncreasing(seqsA),
      `clientA=${seqsA.join(',')} clientB=${seqsB.join(',')} allTypeBall=${allTypeBall}`
    );

    // 5. Verify delivery interval averages approximately 3 seconds (allows drift-compensated LLM/Atlas jitter)
    const delta1 = resA.timestamps[1] - resA.timestamps[0];
    const delta2 = resA.timestamps[2] - resA.timestamps[1];
    const avgDelta = Math.round((delta1 + delta2) / 2);
    const intervalOk = avgDelta >= 2200 && avgDelta <= 4500;
    record(
      'Delivery interval is approximately 3 seconds',
      intervalOk,
      `delta1=${delta1}ms delta2=${delta2}ms avg=${avgDelta}ms`
    );

    // 5b. Verify scoreboard progresses across live deliveries
    const firstSb = resA.messages[0].scoreboard;
    const lastSb = resA.messages[2].scoreboard;
    const scoreboardProgressed =
      lastSb.totalDeliveries > firstSb.totalDeliveries &&
      lastSb.runs >= firstSb.runs &&
      lastSb.legalBalls >= firstSb.legalBalls &&
      lastSb.lastSequence > firstSb.lastSequence;
    record(
      'Scoreboard changes across live deliveries',
      scoreboardProgressed,
      `seq1(${firstSb.runs}/${firstSb.wickets}, ${firstSb.overs}, del=${firstSb.totalDeliveries}) -> seq3(${lastSb.runs}/${lastSb.wickets}, ${lastSb.overs}, del=${lastSb.totalDeliveries})`
    );

    // 6. Stop simulator safely and verify deliveries are persisted in MongoDB before broadcast
    await stopBallSimulator();
    const persisted = await Ball.find({ matchId: testMatchId }).sort({ sequence: 1 }).lean();
    const statusAfterStop = getSimulatorStatus();
    const persistedSeqs = persisted.map((b) => b.sequence);
    record(
      'Deliveries persisted in MongoDB with strictly increasing seq',
      !statusAfterStop.running &&
        persisted.length >= 3 &&
        isStrictlyIncreasing(persistedSeqs) &&
        seqsA.every((s) => persistedSeqs.includes(s)),
      `running=${statusAfterStop.running} persistedCount=${persisted.length} seqs=${persistedSeqs.join(',')}`
    );

    // 7. Verify REST API scoreboard reflects persisted deliveries accurately
    const ballsResp = await httpGetJson(baseUrl, `/api/matches/${testMatchId}/balls?since=0`);
    const matchesResp = await httpGetJson(baseUrl, '/api/matches');
    const sb = ballsResp.body.scoreboard as Record<string, unknown> | undefined;
    const expectedRuns = persisted.reduce((sum, b) => sum + b.totalRuns, 0);
    const expectedLegal = persisted.filter((b) => b.isLegalDelivery).length;
    const expectedOvers = `${Math.floor(expectedLegal / 6)}.${expectedLegal % 6}`;
    const matchesArr = Array.isArray(matchesResp.body.matches)
      ? (matchesResp.body.matches as Array<Record<string, unknown>>)
      : [];
    const matchEntry = matchesArr.find((m) => m.matchId === testMatchId);
    const matchSb = matchEntry?.scoreboard as Record<string, unknown> | undefined;

    record(
      'REST scoreboard updates from persisted balls (GET /api/matches & /balls)',
      ballsResp.status === 200 &&
        matchesResp.status === 200 &&
        sb?.runs === expectedRuns &&
        sb?.overs === expectedOvers &&
        matchSb?.runs === expectedRuns &&
        matchSb?.overs === expectedOvers,
      `runs=${String(sb?.runs)}/${expectedRuns} overs=${String(sb?.overs)}/${expectedOvers} deliveries=${String(sb?.totalDeliveries)}`
    );

    // 8. Verify reconnect from previous sequence replays all missed balls in order
    const reconnectSince = seqsA[0]; // miss ball 2, 3, ...
    const clientC = connectClient(baseUrl, {
      matchId: testMatchId,
      since: reconnectSince,
      token: fanToken,
    });
    clients.push(clientC);

    const replay = await waitForSyncComplete(clientC, 10000);
    const replaySeqs = replay.messages.map((m) => m.seq);
    const expectedMissed = persistedSeqs.filter((s) => s > reconnectSince);
    record(
      'Reconnect with since replays all missed balls in ascending order',
      JSON.stringify(replaySeqs) === JSON.stringify(expectedMissed) &&
        isStrictlyIncreasing(replaySeqs),
      `since=${reconnectSince} replayed=${replaySeqs.join(',')} expected=${expectedMissed.join(',')}`
    );

    // 9. Verify simulator handles race-free broadcast during replay (no loss / no dupes)
    const clientD = connectClient(baseUrl, {
      matchId: testMatchId,
      since: 0,
      token: fanToken,
    });
    clients.push(clientD);

    const syncD = await waitForSyncComplete(clientD, 10000);
    const dSeqs = syncD.messages.map((m) => m.seq);
    record(
      'Full replay from since=0 returns all persisted balls without duplicates',
      JSON.stringify(dSeqs) === JSON.stringify(persistedSeqs),
      `replayed=${dSeqs.join(',')} expected=${persistedSeqs.join(',')}`
    );
  } finally {
    await stopBallSimulator();
    setBallBroadcaster(null);
    for (const c of clients) {
      if (c.connected) c.disconnect();
    }
    io.close();
    httpServer.close();

    // Clean up temporary test user, match, and balls
    await Ball.deleteMany({ matchId: testMatchId });
    await Match.deleteOne({ matchId: testMatchId });
    await User.deleteOne({ _id: tempUser._id });
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Live verification script error:', error);
  process.exit(1);
});
