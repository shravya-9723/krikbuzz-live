import http from 'http';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { createApp } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { Ball } from '../models/Ball';
import { ChatMessage, MAX_CHAT_MESSAGE_LENGTH } from '../models/ChatMessage';
import { Match } from '../models/Match';
import { Prediction } from '../models/Prediction';
import { User } from '../models/User';
import {
  SOCKET_PATH,
  broadcastBall,
  createSocketServer,
  type BallStreamMessage,
  type ChatStreamMessage,
} from '../socket';
import { calculateScoreboard } from '../services/match.service';
import { signAuthToken } from '../utils/jwt';
import { toBallDTO } from '../utils/matchDto';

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

async function apiRequest(
  baseUrl: string,
  path: string,
  init: RequestInit = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

function connectSocket(
  baseUrl: string,
  matchId: string,
  token: string,
  since = 0
): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      path: SOCKET_PATH,
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      query: { matchId, since: String(since) },
      auth: { token },
    });
    const timer = setTimeout(() => {
      socket.disconnect();
      reject(new Error(`Socket connect timeout for ${matchId}`));
    }, 8000);
    socket.on('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.on('connect_error', (err: Error) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

async function run(): Promise<void> {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  await connectDatabase(mongodbUri);
  await Match.syncIndexes();
  await Ball.syncIndexes();
  await Prediction.syncIndexes();
  await ChatMessage.syncIndexes();

  const stamp = Date.now();
  const matchA = `verify-d3-a-${stamp}`;
  const matchB = `verify-d3-b-${stamp}`;

  const passwordHash = await bcrypt.hash('Password123!', 10);
  const fanA = await User.create({
    name: 'Alice Predictor',
    email: `verify-d3-alice-${stamp}@example.com`,
    passwordHash,
    role: 'fan',
  });
  const fanB = await User.create({
    name: 'Bob Predictor',
    email: `verify-d3-bob-${stamp}@example.com`,
    passwordHash,
    role: 'fan',
  });

  const tokenA = signAuthToken({
    sub: String(fanA._id),
    email: fanA.email,
    role: fanA.role,
  });
  const tokenB = signAuthToken({
    sub: String(fanB._id),
    email: fanB.email,
    role: fanB.role,
  });

  const authA = { Authorization: `Bearer ${tokenA}` };
  const authB = { Authorization: `Bearer ${tokenB}` };

  const app = createApp();
  const httpServer = http.createServer(app);
  const io = createSocketServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const addr = httpServer.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  const sockets: ClientSocket[] = [];

  try {
    await Match.create([
      {
        matchId: matchA,
        teamA: { id: 'ind', name: 'India' },
        teamB: { id: 'aus', name: 'Australia' },
        status: 'live',
        currentInnings: 1,
      },
      {
        matchId: matchB,
        teamA: { id: 'eng', name: 'England' },
        teamB: { id: 'sa', name: 'South Africa' },
        status: 'live',
        currentInnings: 1,
      },
    ]);

    // 1. Unauthenticated access rejected with 401 across all Day 3 endpoints
    const u1 = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      body: JSON.stringify({ innings: 1, over: 0, bucket: '6-10' }),
    });
    const u2 = await apiRequest(baseUrl, `/api/matches/${matchA}/leaderboard`);
    const u3 = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      method: 'POST',
      body: JSON.stringify({ text: 'Hello' }),
    });
    const u4 = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`);
    record(
      'Authenticated access enforced (401 without JWT)',
      u1.status === 401 && u2.status === 401 && u3.status === 401 && u4.status === 401,
      `predPost=${u1.status} lb=${u2.status} chatPost=${u3.status} chatGet=${u4.status}`
    );

    // 2. Prediction validation rejections
    const badBucket = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: 0, bucket: '1-4' }),
    });
    const badInnings = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 5, over: 0, bucket: '0-5' }),
    });
    const badOver = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: -1, bucket: '0-5' }),
    });
    const missingMatch = await apiRequest(baseUrl, `/api/matches/missing-match-xyz/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: 0, bucket: '0-5' }),
    });
    record(
      'Invalid bucket/innings/over (400) & missing match (404)',
      badBucket.status === 400 &&
        badInnings.status === 400 &&
        badOver.status === 400 &&
        missingMatch.status === 404,
      `bucket=${badBucket.status} innings=${badInnings.status} over=${badOver.status} missing=${missingMatch.status}`
    );

    // 3. Prediction creation & persistence
    const pA0 = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: 0, bucket: '6-10' }),
    });
    const persistedPA0 = await Prediction.findOne({
      userId: fanA._id,
      matchId: matchA,
      innings: 1,
      over: 0,
    }).lean();
    record(
      'Prediction creation & persistence in MongoDB',
      pA0.status === 201 && persistedPA0?.bucket === '6-10',
      `HTTP ${pA0.status} bucket=${String(persistedPA0?.bucket)}`
    );

    // 4. Duplicate prediction prevention (API 409 + DB unique compound index 11000)
    const dupApi = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: 0, bucket: '11+' }),
    });
    let dupDbCode: number | undefined;
    try {
      await Prediction.create({
        userId: fanA._id,
        matchId: matchA,
        innings: 1,
        over: 0,
        bucket: '0-5',
      });
    } catch (error) {
      dupDbCode = (error as { code?: number }).code;
    }
    record(
      'Duplicate prediction blocked (API 409 & DB index 11000)',
      dupApi.status === 409 && dupDbCode === 11000,
      `apiStatus=${dupApi.status} dbCode=${String(dupDbCode)}`
    );

    // Additional predictions: Alice over 1 (pending), Bob over 0 (wrong -> 0 pts)
    const pA1 = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ innings: 1, over: 1, bucket: '11+' }),
    });
    const pB0 = await apiRequest(baseUrl, `/api/matches/${matchA}/predictions`, {
      method: 'POST',
      headers: authB,
      body: JSON.stringify({ innings: 1, over: 0, bucket: '0-5' }),
    });
    record(
      'Multiple overs & different users accepted',
      pA1.status === 201 && pB0.status === 201,
      `aliceOver1=${pA1.status} bobOver0=${pB0.status}`
    );

    // 5. Persist over 0 (6 legal balls = 8 runs => bucket '6-10') + over 1 (2 legal balls => pending)
    await Ball.insertMany([
      { matchId: matchA, sequence: 1, innings: 1, over: 0, ball: 1, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 2, innings: 1, over: 0, ball: 2, runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: false },
      { matchId: matchA, sequence: 3, innings: 1, over: 0, ball: 2, runsOffBat: 4, extras: 0, extraType: 'none', totalRuns: 4, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 4, innings: 1, over: 0, ball: 3, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 5, innings: 1, over: 0, ball: 4, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 6, innings: 1, over: 0, ball: 5, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 7, innings: 1, over: 0, ball: 6, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      // Over 1 incomplete (2 legal balls)
      { matchId: matchA, sequence: 8, innings: 1, over: 1, ball: 1, runsOffBat: 6, extras: 0, extraType: 'none', totalRuns: 6, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId: matchA, sequence: 9, innings: 1, over: 1, ball: 2, runsOffBat: 6, extras: 0, extraType: 'none', totalRuns: 6, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    ]);

    const lbResp = await apiRequest(baseUrl, `/api/matches/${matchA}/leaderboard`, {
      headers: authA,
    });
    const lb = Array.isArray(lbResp.body.leaderboard)
      ? (lbResp.body.leaderboard as Array<Record<string, unknown>>)
      : [];
    const first = lb[0];
    const second = lb[1];
    const noSensitive = lb.every(
      (row) => !('email' in row) && !('passwordHash' in row) && !('password' in row)
    );
    const lbOk =
      lbResp.status === 200 &&
      lb.length === 2 &&
      first?.rank === 1 &&
      first?.name === 'Alice Predictor' &&
      first?.points === 10 &&
      first?.correctPredictions === 1 &&
      first?.scoredPredictions === 1 &&
      first?.pendingPredictions === 1 &&
      first?.accuracy === 100 &&
      second?.rank === 2 &&
      second?.name === 'Bob Predictor' &&
      second?.points === 0 &&
      second?.scoredPredictions === 1 &&
      second?.accuracy === 0 &&
      noSensitive;
    record(
      'Leaderboard deterministic scoring, pending handling, ordering & privacy',
      lbOk,
      `HTTP ${lbResp.status} rows=${JSON.stringify(lb)}`
    );

    // 6. Chat validation (empty, whitespace-only, oversized)
    const emptyChat = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ text: '' }),
    });
    const spaceChat = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ text: '    ' }),
    });
    const bigChat = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ text: 'x'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1) }),
    });
    const badLimit = await apiRequest(baseUrl, `/api/matches/${matchA}/chat?limit=0`, {
      headers: authA,
    });
    record(
      'Chat rejects empty, whitespace, oversized & invalid limit (400)',
      emptyChat.status === 400 &&
        spaceChat.status === 400 &&
        bigChat.status === 400 &&
        badLimit.status === 400,
      `empty=${emptyChat.status} space=${spaceChat.status} big=${bigChat.status} badLimit=${badLimit.status}`
    );

    // 7. Connect Socket.IO clients to matchA and matchB to verify room isolation + ball streaming
    const sockA = await connectSocket(baseUrl, matchA, tokenA, 9);
    const sockB = await connectSocket(baseUrl, matchB, tokenB, 0);
    sockets.push(sockA, sockB);

    const chatReceivedA: ChatStreamMessage[] = [];
    const chatReceivedB: ChatStreamMessage[] = [];
    const ballReceivedA: BallStreamMessage[] = [];

    sockA.on('chat', (msg: ChatStreamMessage) => chatReceivedA.push(msg));
    sockB.on('chat', (msg: ChatStreamMessage) => chatReceivedB.push(msg));
    sockA.on('ball', (msg: BallStreamMessage) => ballReceivedA.push(msg));

    // 8. Send chat message to matchA (with surrounding whitespace to verify trim)
    const chatPost = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      method: 'POST',
      headers: authA,
      body: JSON.stringify({ text: '   What a cover drive!   ' }),
    });
    const postedMsg = chatPost.body.message as Record<string, unknown> | undefined;
    const chatGet = await apiRequest(baseUrl, `/api/matches/${matchA}/chat`, {
      headers: authB,
    });
    const history = Array.isArray(chatGet.body.messages)
      ? (chatGet.body.messages as Array<Record<string, unknown>>)
      : [];
    const chatPersistedOk =
      chatPost.status === 201 &&
      postedMsg?.text === 'What a cover drive!' &&
      postedMsg?.senderName === 'Alice Predictor' &&
      !('email' in (postedMsg || {})) &&
      !('passwordHash' in (postedMsg || {})) &&
      chatGet.status === 200 &&
      history.length === 1 &&
      history[0]?.text === 'What a cover drive!';
    record(
      'Chat creation, trimming, persistence & safe response fields',
      chatPersistedOk,
      `post=${chatPost.status} get=${chatGet.status} count=${history.length} sender=${String(postedMsg?.senderName)}`
    );

    // Wait briefly for Socket.IO delivery & verify zero cross-match leakage
    await new Promise((resolve) => setTimeout(resolve, 600));
    record(
      'Live chat broadcast reaches subscribed match room only (no leakage)',
      chatReceivedA.length === 1 &&
        chatReceivedA[0].matchId === matchA &&
        chatReceivedA[0].message.text === 'What a cover drive!' &&
        chatReceivedB.length === 0,
      `matchAReceived=${chatReceivedA.length} matchBReceived=${chatReceivedB.length}`
    );

    // 9. Verify existing ball streaming still works on matchA
    const ball10 = await Ball.create({
      matchId: matchA,
      sequence: 10,
      innings: 1,
      over: 1,
      ball: 3,
      runsOffBat: 4,
      extras: 0,
      extraType: 'none',
      totalRuns: 4,
      isWicket: false,
      dismissalType: 'none',
      isLegalDelivery: true,
    });
    const allBalls = await Ball.find({ matchId: matchA }).sort({ sequence: 1 }).lean();
    const sb = calculateScoreboard(allBalls, 1);
    broadcastBall({
      type: 'ball',
      seq: ball10.sequence,
      matchId: matchA,
      ball: toBallDTO(ball10),
      scoreboard: sb,
    });

    await new Promise((resolve) => setTimeout(resolve, 300));
    record(
      'Existing ball streaming still works alongside chat',
      ballReceivedA.length === 1 &&
        ballReceivedA[0].type === 'ball' &&
        ballReceivedA[0].seq === 10 &&
        ballReceivedA[0].scoreboard.runs === 24,
      `received=${ballReceivedA.length} seq=${String(ballReceivedA[0]?.seq)} runs=${String(ballReceivedA[0]?.scoreboard?.runs)}`
    );
  } finally {
    for (const s of sockets) {
      if (s.connected) s.disconnect();
    }
    io.close();
    httpServer.close();

    // Clean up all temporary test data
    await Prediction.deleteMany({ matchId: { $in: [matchA, matchB] } });
    await ChatMessage.deleteMany({ matchId: { $in: [matchA, matchB] } });
    await Ball.deleteMany({ matchId: { $in: [matchA, matchB] } });
    await Match.deleteMany({ matchId: { $in: [matchA, matchB] } });
    await User.deleteMany({ _id: { $in: [fanA._id, fanB._id] } });
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Day 3 verification script error:', error);
  process.exit(1);
});
