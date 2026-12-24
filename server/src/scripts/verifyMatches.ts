import http from 'http';
import dotenv from 'dotenv';
import { createApp } from '../app';
import { connectDatabase, disconnectDatabase } from '../config/db';
import { Ball } from '../models/Ball';
import { Match } from '../models/Match';
import {
  DEMO_MATCH_ID,
  calculateScoreboard,
  formatOvers,
  getMatchBalls,
  seedDemoMatch,
} from '../services/match.service';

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

async function httpGetJson(
  baseUrl: string,
  path: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  const response = await fetch(`${baseUrl}${path}`);
  const text = await response.text();
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

async function run(): Promise<void> {
  const mongodbUri = process.env.MONGODB_URI?.trim();
  if (!mongodbUri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }

  // Ensure unit checks for cricket overs notation (including 5.2) run first
  const oversOk =
    formatOvers(0) === '0.0' &&
    formatOvers(5) === '0.5' &&
    formatOvers(6) === '1.0' &&
    formatOvers(32) === '5.2';
  record(
    'Overs cricket notation formatting',
    oversOk,
    `0->${formatOvers(0)}, 5->${formatOvers(5)}, 6->${formatOvers(6)}, 32->${formatOvers(32)}`
  );

  // Unit check: 32 legal balls + 2 illegal balls -> 5.2 overs, not 5.4
  const illegalMixSample = [
    ...Array.from({ length: 32 }, (_, idx) => ({
      sequence: idx + 1,
      innings: 1,
      runsOffBat: 1,
      extras: 0,
      extraType: 'none' as const,
      totalRuns: 1,
      isWicket: idx === 10,
      isLegalDelivery: true,
    })),
    {
      sequence: 33,
      innings: 1,
      runsOffBat: 0,
      extras: 1,
      extraType: 'wide' as const,
      totalRuns: 1,
      isWicket: false,
      isLegalDelivery: false,
    },
    {
      sequence: 34,
      innings: 1,
      runsOffBat: 4,
      extras: 1,
      extraType: 'no-ball' as const,
      totalRuns: 5,
      isWicket: false,
      isLegalDelivery: false,
    },
  ];
  const sampleBoard = calculateScoreboard(illegalMixSample, 1);
  // 32 + 1 (wide) + 5 (no-ball + 4) = 38 runs in 5.2 overs (32 legal balls = 5.3333 overs => 7.13 RR)
  const sampleBoardOk =
    sampleBoard.runs === 38 &&
    sampleBoard.runsOffBat === 36 &&
    sampleBoard.extras === 2 &&
    sampleBoard.wickets === 1 &&
    sampleBoard.legalBalls === 32 &&
    sampleBoard.totalDeliveries === 34 &&
    sampleBoard.overs === '5.2' &&
    sampleBoard.runRate === 7.13;
  record(
    'Scoreboard calculation (5.2 overs with wide & no-ball)',
    sampleBoardOk,
    JSON.stringify(sampleBoard)
  );

  await connectDatabase(mongodbUri);
  await Match.syncIndexes();
  await Ball.syncIndexes();

  const tempMatchId = `verify-match-${Date.now()}`;
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Demo match idempotent creation
    const demo1 = await seedDemoMatch();
    const demo2 = await seedDemoMatch();
    const demoCount = await Match.countDocuments({ matchId: DEMO_MATCH_ID });
    record(
      'Demo match idempotent seeding',
      demo1.matchId === DEMO_MATCH_ID &&
        String(demo1._id) === String(demo2._id) &&
        demoCount === 1,
      `matchId=${demo2.matchId} count=${demoCount}`
    );

    // 2. Create temporary match for isolated ball persistence checks
    await Match.create({
      matchId: tempMatchId,
      teamA: { id: 'ind', name: 'India' },
      teamB: { id: 'eng', name: 'England' },
      status: 'live',
      currentInnings: 1,
    });

    // 3. Schema rejects wide or no-ball marked as legal delivery
    let wideRejected = false;
    try {
      await Ball.create({
        matchId: tempMatchId,
        sequence: 99,
        innings: 1,
        over: 0,
        ball: 1,
        runsOffBat: 0,
        extras: 1,
        extraType: 'wide',
        totalRuns: 1,
        isWicket: false,
        dismissalType: 'none',
        isLegalDelivery: true,
      });
    } catch {
      wideRejected = true;
    }

    let noBallRejected = false;
    try {
      await Ball.create({
        matchId: tempMatchId,
        sequence: 100,
        innings: 1,
        over: 0,
        ball: 1,
        runsOffBat: 0,
        extras: 1,
        extraType: 'no-ball',
        totalRuns: 1,
        isWicket: false,
        dismissalType: 'none',
        isLegalDelivery: true,
      });
    } catch {
      noBallRejected = true;
    }

    record(
      'Wide & no-ball rejected when marked legal',
      wideRejected && noBallRejected,
      `wideRejected=${wideRejected} noBallRejected=${noBallRejected}`
    );

    // 4. Persist deliveries intentionally out of order to verify sorting
    const deliveries = [
      {
        matchId: tempMatchId,
        sequence: 4,
        innings: 1,
        over: 0,
        ball: 3,
        runsOffBat: 0,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 0,
        isWicket: true,
        dismissalType: 'bowled' as const,
        isLegalDelivery: true,
      },
      {
        matchId: tempMatchId,
        sequence: 1,
        innings: 1,
        over: 0,
        ball: 1,
        runsOffBat: 4,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 4,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
      {
        matchId: tempMatchId,
        sequence: 2,
        innings: 1,
        over: 0,
        ball: 2,
        runsOffBat: 0,
        extras: 1,
        extraType: 'wide' as const,
        totalRuns: 1,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: false,
      },
      {
        matchId: tempMatchId,
        sequence: 3,
        innings: 1,
        over: 0,
        ball: 2,
        runsOffBat: 1,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 1,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
      {
        matchId: tempMatchId,
        sequence: 5,
        innings: 1,
        over: 0,
        ball: 4,
        runsOffBat: 2,
        extras: 1,
        extraType: 'no-ball' as const,
        totalRuns: 3,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: false,
      },
      {
        matchId: tempMatchId,
        sequence: 6,
        innings: 1,
        over: 0,
        ball: 4,
        runsOffBat: 6,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 6,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
      {
        matchId: tempMatchId,
        sequence: 7,
        innings: 1,
        over: 0,
        ball: 5,
        runsOffBat: 0,
        extras: 1,
        extraType: 'leg-bye' as const,
        totalRuns: 1,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
      {
        matchId: tempMatchId,
        sequence: 8,
        innings: 1,
        over: 0,
        ball: 6,
        runsOffBat: 2,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 2,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
      // Innings 2 ball should not pollute innings 1 scoreboard
      {
        matchId: tempMatchId,
        sequence: 9,
        innings: 2,
        over: 0,
        ball: 1,
        runsOffBat: 6,
        extras: 0,
        extraType: 'none' as const,
        totalRuns: 6,
        isWicket: false,
        dismissalType: 'none' as const,
        isLegalDelivery: true,
      },
    ];

    await Ball.insertMany(deliveries);
    const persistedCount = await Ball.countDocuments({ matchId: tempMatchId });
    record('Ball persistence in MongoDB Atlas', persistedCount === 9, `count=${persistedCount}`);

    // 5. Unique sequence constraint per match
    let duplicateSeqRejected = false;
    try {
      await Ball.create({
        matchId: tempMatchId,
        sequence: 1,
        innings: 1,
        over: 0,
        ball: 1,
        runsOffBat: 0,
        extras: 0,
        extraType: 'none',
        totalRuns: 0,
        isWicket: false,
        dismissalType: 'none',
        isLegalDelivery: true,
      });
    } catch (error) {
      const mongoErr = error as { code?: number };
      duplicateSeqRejected = mongoErr.code === 11000;
    }
    record(
      'Unique sequence per match enforced (11000)',
      duplicateSeqRejected,
      `duplicateSeqRejected=${duplicateSeqRejected}`
    );

    // 6. Ascending sequence order & scoreboard calculation from persisted balls
    const fullResult = await getMatchBalls(tempMatchId, 0);
    const seqs = fullResult.balls.map((b) => b.sequence);
    const expectedSeqs = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const orderOk = JSON.stringify(seqs) === JSON.stringify(expectedSeqs);
    record('Deliveries returned in ascending sequence order', orderOk, `seqs=${seqs.join(',')}`);

    // Expected innings 1: runs = 4+1+1+0+3+6+1+2 = 18, runsOffBat = 4+1+2+6+2 = 15, extras = 3
    // wickets = 1, legalBalls = 6 (seq 1,3,4,6,7,8), totalDeliveries = 8, overs = "1.0", runRate = 18
    const sb = fullResult.scoreboard;
    const sbOk =
      sb.innings === 1 &&
      sb.runs === 18 &&
      sb.runsOffBat === 15 &&
      sb.extras === 3 &&
      sb.wickets === 1 &&
      sb.legalBalls === 6 &&
      sb.totalDeliveries === 8 &&
      sb.overs === '1.0' &&
      sb.runRate === 18 &&
      sb.lastSequence === 9;
    record(
      'Persisted scoreboard calculation (innings 1 isolated from innings 2)',
      sbOk,
      JSON.stringify(sb)
    );

    // 7. `since` filtering in service
    const sinceResult = await getMatchBalls(tempMatchId, 5);
    const sinceSeqs = sinceResult.balls.map((b) => b.sequence);
    record(
      'Service since=5 filtering',
      JSON.stringify(sinceSeqs) === JSON.stringify([6, 7, 8, 9]),
      `seqs=${sinceSeqs.join(',')}`
    );

    // 8. HTTP GET /api/matches
    const matchesResp = await httpGetJson(baseUrl, '/api/matches');
    const matchesList = Array.isArray(matchesResp.body.matches)
      ? (matchesResp.body.matches as Array<Record<string, unknown>>)
      : [];
    const hasDemo = matchesList.some((m) => m.matchId === DEMO_MATCH_ID);
    const tempMatchEntry = matchesList.find((m) => m.matchId === tempMatchId);
    const tempBoard = tempMatchEntry?.scoreboard as Record<string, unknown> | undefined;
    record(
      'GET /api/matches includes demo & computed scoreboard',
      matchesResp.status === 200 && hasDemo && tempBoard?.runs === 18 && tempBoard?.overs === '1.0',
      `HTTP ${matchesResp.status} hasDemo=${hasDemo} tempRuns=${String(tempBoard?.runs)} tempOvers=${String(tempBoard?.overs)}`
    );

    // 9. HTTP GET /api/matches/:id/balls?since=3
    const ballsResp = await httpGetJson(baseUrl, `/api/matches/${tempMatchId}/balls?since=3`);
    const respBalls = Array.isArray(ballsResp.body.balls)
      ? (ballsResp.body.balls as Array<{ sequence: number }>)
      : [];
    const respSeqs = respBalls.map((b) => b.sequence);
    record(
      'GET /api/matches/:id/balls?since=3',
      ballsResp.status === 200 &&
        ballsResp.body.since === 3 &&
        JSON.stringify(respSeqs) === JSON.stringify([4, 5, 6, 7, 8, 9]),
      `HTTP ${ballsResp.status} seqs=${respSeqs.join(',')}`
    );

    // 10. Invalid params & missing match error responses
    const badSinceNeg = await httpGetJson(baseUrl, `/api/matches/${tempMatchId}/balls?since=-1`);
    const badSinceStr = await httpGetJson(baseUrl, `/api/matches/${tempMatchId}/balls?since=abc`);
    const badSinceFloat = await httpGetJson(baseUrl, `/api/matches/${tempMatchId}/balls?since=1.5`);
    const badId = await httpGetJson(baseUrl, `/api/matches/bad!id/balls?since=0`);
    const missing = await httpGetJson(baseUrl, `/api/matches/nonexistent-match-xyz/balls?since=0`);
    record(
      'Invalid params (400) & missing match (404)',
      badSinceNeg.status === 400 &&
        badSinceStr.status === 400 &&
        badSinceFloat.status === 400 &&
        badId.status === 400 &&
        missing.status === 404,
      `neg=${badSinceNeg.status} str=${badSinceStr.status} float=${badSinceFloat.status} badId=${badId.status} missing=${missing.status}`
    );
  } finally {
    server.close();
    // Clean up temporary test match & balls while keeping the seeded `demo` match intact
    await Ball.deleteMany({ matchId: tempMatchId });
    await Match.deleteOne({ matchId: tempMatchId });
    await disconnectDatabase();
  }

  const passedCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passedCount}/${results.length} checks passed.`);
  if (passedCount !== results.length) {
    process.exit(1);
  }
}

run().catch((error: unknown) => {
  console.error('Match verification script error:', error);
  process.exit(1);
});
