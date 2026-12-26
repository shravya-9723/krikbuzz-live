import http from 'http';
import dotenv from 'dotenv';
import bcrypt from 'bcryptjs';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import { createApp } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { Ball } from '../models/Ball';
import { ChatMessage } from '../models/ChatMessage';
import { Match } from '../models/Match';
import { User } from '../models/User';
import {
  setBallBroadcaster,
  stopBallSimulator,
} from '../services/simulator.service';
import {
  SOCKET_PATH,
  broadcastBall,
  createSocketServer,
  type BallStreamMessage,
  type ChatStreamMessage,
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

  // Ensure deterministic fallback is tested with no key initially, then with an invalid key.
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalLlmKey = process.env.LLM_API_KEY;
  const originalTimeout = process.env.AI_TIMEOUT_MS;
  delete process.env.GEMINI_API_KEY;
  delete process.env.LLM_API_KEY;

  await connectDatabase(mongodbUri);

  const stamp = Date.now();
  const matchId = `verify-d4-${stamp}`;
  const passwordHash = await bcrypt.hash('Password123!', 10);

  const fanUser = await User.create({
    name: 'Day4 Test Fan',
    email: `verify-d4-fan-${stamp}@example.com`,
    passwordHash,
    role: 'fan',
  });
  const adminUser = await User.create({
    name: 'Day4 Test Admin',
    email: `verify-d4-admin-${stamp}@example.com`,
    passwordHash,
    role: 'admin',
  });

  const fanToken = signAuthToken({
    sub: String(fanUser._id),
    email: fanUser.email,
    role: fanUser.role,
  });
  const adminToken = signAuthToken({
    sub: String(adminUser._id),
    email: adminUser.email,
    role: adminUser.role,
  });

  const fanAuth = { Authorization: `Bearer ${fanToken}` };
  const adminAuth = { Authorization: `Bearer ${adminToken}` };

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

    // Seed exact deterministic balls for grounded Q&A verification:
    // 6 legal balls + 1 wide = 1.0 over, runs = 4+1+6+0+1+1+1 = 14, fours=1, sixes=1, dots=1, wides=1, wickets=1
    await Ball.insertMany([
      { matchId, sequence: 1, innings: 1, over: 0, ball: 1, runsOffBat: 4, extras: 0, extraType: 'none', totalRuns: 4, isWicket: false, dismissalType: 'none', isLegalDelivery: true, commentary: '0.1 — FOUR!', commentarySource: 'fallback' },
      { matchId, sequence: 2, innings: 1, over: 0, ball: 2, runsOffBat: 0, extras: 1, extraType: 'wide', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: false },
      { matchId, sequence: 3, innings: 1, over: 0, ball: 2, runsOffBat: 6, extras: 0, extraType: 'none', totalRuns: 6, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId, sequence: 4, innings: 1, over: 0, ball: 3, runsOffBat: 0, extras: 0, extraType: 'none', totalRuns: 0, isWicket: true, dismissalType: 'bowled', isLegalDelivery: true },
      { matchId, sequence: 5, innings: 1, over: 0, ball: 4, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId, sequence: 6, innings: 1, over: 0, ball: 5, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
      { matchId, sequence: 7, innings: 1, over: 0, ball: 6, runsOffBat: 1, extras: 0, extraType: 'none', totalRuns: 1, isWicket: false, dismissalType: 'none', isLegalDelivery: true },
    ]);

    // 1. Auth enforcement on new endpoints
    const noAuthAsk = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question: 'What is the score?' }),
    });
    const noAuthSim = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      body: JSON.stringify({ action: 'start' }),
    });
    record(
      'Unauthenticated access rejected (401) on /ask and /simulate',
      noAuthAsk.status === 401 && noAuthSim.status === 401,
      `ask=${noAuthAsk.status} simulate=${noAuthSim.status}`
    );

    // 2. Fan blocked from admin simulator endpoint (403)
    const fanSimStart = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ action: 'start' }),
    });
    const fanSimTick = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ action: 'tick' }),
    });
    record(
      'Fan account forbidden (403) on admin /simulate endpoint',
      fanSimStart.status === 403 && fanSimTick.status === 403,
      `start=${fanSimStart.status} tick=${fanSimTick.status}`
    );

    // 3. Ask AI validation (empty, whitespace, too short, oversized, missing match)
    const qEmpty = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: '' }),
    });
    const qSpace = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: '   ' }),
    });
    const qBig = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'q'.repeat(501) }),
    });
    const qMissing = await apiRequest(baseUrl, `/api/matches/missing-d4-match/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'What is the score?' }),
    });
    record(
      'Ask AI rejects empty/whitespace/oversized (400) & missing match (404)',
      qEmpty.status === 400 && qSpace.status === 400 && qBig.status === 400 && qMissing.status === 404,
      `empty=${qEmpty.status} space=${qSpace.status} big=${qBig.status} missing=${qMissing.status}`
    );

    // 4. Ask AI returns grounded database statistics
    const qScore = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'What is the current score and run rate?' }),
    });
    const scoreAnswer = String(qScore.body.answer || '');
    const qBounds = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'How many boundaries (fours and sixes) were hit?' }),
    });
    const boundsAnswer = String(qBounds.body.answer || '');
    record(
      'Ask AI uses real MongoDB statistics (score, overs, RR, boundaries)',
      qScore.status === 200 &&
        scoreAnswer.includes('14/1') &&
        scoreAnswer.includes('1.0') &&
        scoreAnswer.includes('14.00') &&
        qBounds.status === 200 &&
        boundsAnswer.includes('1 four') &&
        boundsAnswer.includes('1 six'),
      `score="${scoreAnswer}" | bounds="${boundsAnswer}"`
    );

    // 5. Ask AI refuses to invent missing stats (player names, toss, weather)
    const qBowler = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'Who is bowling right now?' }),
    });
    const qToss = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'Who won the toss?' }),
    });
    const bowlerAnswer = String(qBowler.body.answer || '').toLowerCase();
    const tossAnswer = String(qToss.body.answer || '').toLowerCase();
    record(
      'Ask AI flags unavailable stats without hallucinating',
      qBowler.status === 200 &&
        bowlerAnswer.includes('unavailable') &&
        qToss.status === 200 &&
        tossAnswer.includes('unavailable'),
      `bowler="${String(qBowler.body.answer)}"`
    );

    // 6. Connect Socket.IO client to test moderation broadcast blocking + live ball commentary
    socket = await connectSocket(baseUrl, matchId, fanToken, 7);
    const chatEvents: ChatStreamMessage[] = [];
    const ballEvents: BallStreamMessage[] = [];
    socket.on('chat', (m: ChatStreamMessage) => chatEvents.push(m));
    socket.on('ball', (m: BallStreamMessage) => ballEvents.push(m));

    // 7. Chat moderation rejects abusive/hateful/threatening messages without saving or broadcasting
    const badMsgs = [
      'I will kill you after the match',
      'You fucking idiot stop posting',
      'I hate all indians in this chat',
    ];
    const modStatuses: number[] = [];
    for (const bad of badMsgs) {
      const r = await apiRequest(baseUrl, `/api/matches/${matchId}/chat`, {
        method: 'POST',
        headers: fanAuth,
        body: JSON.stringify({ text: bad }),
      });
      modStatuses.push(r.status);
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
    const savedAfterBlocked = await ChatMessage.countDocuments({ matchId });
    record(
      'Moderated messages rejected (400), NOT persisted & NOT broadcast',
      modStatuses.every((s) => s === 400) &&
        savedAfterBlocked === 0 &&
        chatEvents.length === 0,
      `statuses=${modStatuses.join(',')} dbCount=${savedAfterBlocked} wsCount=${chatEvents.length}`
    );

    // 8. Normal cricket criticism is allowed, persisted, and broadcast
    const goodCriticism = 'Poor bowling today and terrible shot selection, we need a comeback!';
    const goodChat = await apiRequest(baseUrl, `/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ text: goodCriticism }),
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    const savedAfterGood = await ChatMessage.countDocuments({ matchId });
    record(
      'Normal cricket criticism allowed, persisted & broadcast',
      goodChat.status === 201 &&
        savedAfterGood === 1 &&
        chatEvents.length === 1 &&
        chatEvents[0].message.text === goodCriticism,
      `status=${goodChat.status} dbCount=${savedAfterGood} wsCount=${chatEvents.length}`
    );

    // 9. Admin can start simulator idempotently, trigger single delivery with commentary, and stop
    const adminStart1 = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'start' }),
    });
    const adminStart2 = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'start' }),
    });
    const adminTick = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'tick' }),
    });
    const adminStop = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'stop' }),
    });

    await new Promise((resolve) => setTimeout(resolve, 350));
    const tickedBall = adminTick.body.ball as Record<string, unknown> | undefined;
    const seqs = ballEvents.map((b) => b.seq);
    const monotonic = seqs.every((s, i) => i === 0 || s > seqs[i - 1]);
    const hasCommentary =
      typeof tickedBall?.commentary === 'string' && tickedBall.commentary.length > 5;

    record(
      'Admin /simulate starts idempotently, persists commentary & streams monotonic seq',
      adminStart1.status === 200 &&
        adminStart1.body.started === true &&
        adminStart2.status === 200 &&
        adminStart2.body.alreadyRunning === true &&
        adminTick.status === 200 &&
        adminStop.status === 200 &&
        hasCommentary &&
        ballEvents.length >= 1 &&
        monotonic,
      `start1=${String(adminStart1.body.started)} start2Already=${String(adminStart2.body.alreadyRunning)} seqs=${seqs.join(',')} commentary="${String(tickedBall?.commentary)}"`
    );

    // 10. Simulated LLM provider failure does NOT crash server — graceful fallback works
    process.env.GEMINI_API_KEY = 'invalid-test-key-for-fallback-verification';
    process.env.AI_TIMEOUT_MS = '1200';
    const failAsk = await apiRequest(baseUrl, `/api/matches/${matchId}/ask`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ question: 'What is the run rate?' }),
    });
    const failTick = await apiRequest(baseUrl, `/api/matches/${matchId}/simulate`, {
      method: 'POST',
      headers: adminAuth,
      body: JSON.stringify({ action: 'tick' }),
    });
    const failChat = await apiRequest(baseUrl, `/api/matches/${matchId}/chat`, {
      method: 'POST',
      headers: fanAuth,
      body: JSON.stringify({ text: 'Well bowled that over!' }),
    });
    record(
      'Invalid LLM key / failure falls back safely without crashing',
      failAsk.status === 200 &&
        failAsk.body.source === 'fallback' &&
        failTick.status === 200 &&
        failChat.status === 201,
      `ask=${failAsk.status}(${String(failAsk.body.source)}) tick=${failTick.status} chat=${failChat.status}`
    );
  } finally {
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
    if (originalLlmKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = originalLlmKey;
    if (originalTimeout === undefined) delete process.env.AI_TIMEOUT_MS;
    else process.env.AI_TIMEOUT_MS = originalTimeout;

    await stopBallSimulator();
    setBallBroadcaster(null);
    if (socket?.connected) socket.disconnect();
    io.close();
    httpServer.close();

    await ChatMessage.deleteMany({ matchId });
    await Ball.deleteMany({ matchId });
    await Match.deleteOne({ matchId });
    await User.deleteMany({ _id: { $in: [fanUser._id, adminUser._id] } });
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Day 4 verification script error:', error);
  process.exit(1);
});
