import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminControlsPanel } from '../components/AdminControlsPanel';
import { AskAiPanel } from '../components/AskAiPanel';
import { CricketLogo } from '../components/AuthLayout';
import { FanChatPanel } from '../components/FanChatPanel';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { PredictionsPanel } from '../components/PredictionsPanel';
import { StatusBanner } from '../components/StatusBanner';
import { useAuth } from '../context/AuthContext';
import { DEMO_MATCH_ID, useLiveMatch } from '../hooks/useLiveMatch';
import type { ChatMessage, ConnectionStatus, MatchStatus } from '../types/match';
import {
  formatBallTime,
  formatDeliveryBadge,
  formatDeliverySummary,
  formatInningsLabel,
  formatOverBall,
  getBallBadgeTone,
} from '../utils/ballFormat';

interface LiveMatchPageProps {
  onNavigate: (path: string) => void;
}

const CONNECTION_META: Record<
  ConnectionStatus,
  { label: string; dotClass: string; pillClass: string }
> = {
  connected: {
    label: 'Live stream connected',
    dotClass: 'bg-emerald-500 animate-pulse',
    pillClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  },
  connecting: {
    label: 'Connecting...',
    dotClass: 'bg-amber-500 animate-pulse',
    pillClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  reconnecting: {
    label: 'Reconnecting...',
    dotClass: 'bg-amber-500 animate-pulse',
    pillClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  disconnected: {
    label: 'Disconnected',
    dotClass: 'bg-slate-400',
    pillClass: 'border-slate-300 bg-slate-100 text-slate-700',
  },
  error: {
    label: 'Connection issue',
    dotClass: 'bg-seam-600',
    pillClass: 'border-red-200 bg-red-50 text-red-800',
  },
};

function getMatchStatusBadge(status: MatchStatus) {
  if (status === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-seam-600 px-2.5 py-0.5 text-[11px] font-bold tracking-wider text-white uppercase shadow-xs">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
        Live
      </span>
    );
  }
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-emerald-100 uppercase">
        Completed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-semibold tracking-wider text-amber-200 uppercase ring-1 ring-amber-300/30">
      Upcoming
    </span>
  );
}

export function LiveMatchPage({ onNavigate }: LiveMatchPageProps) {
  const { user, logout } = useAuth();
  const [incomingChat, setIncomingChat] = useState<ChatMessage[]>([]);

  const handleChatMessage = useCallback((message: ChatMessage) => {
    setIncomingChat((prev) => [...prev.slice(-49), message]);
  }, []);

  const {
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
    reconnect,
    retryInitialLoad,
  } = useLiveMatch(DEMO_MATCH_ID, { onChatMessage: handleChatMessage });

  const timelineRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (timelineRef.current) {
      timelineRef.current.scrollLeft = timelineRef.current.scrollWidth;
    }
  }, [lastSequence]);

  if (!user) return null;

  const isAdmin = user.role === 'admin';
  const conn = CONNECTION_META[connectionStatus];
  const timelineBalls = [...recentBalls].slice(0, 12).reverse();

  function handleLogout() {
    logout();
    onNavigate('/login');
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Mobile-first compact sticky header */}
      <header className="sticky top-0 z-20 border-b border-pitch-950/15 bg-pitch-900 text-white shadow-xs">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <CricketLogo className="h-8 w-8 shrink-0" />
            <span className="truncate font-display text-base font-bold tracking-tight sm:text-lg">
              Krikbuzz <span className="text-amber-300">Live</span>
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/dashboard')}
              className="rounded-lg border border-white/20 bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/20 sm:px-3"
            >
              Account
            </button>
            <span
              className={`hidden rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase sm:inline-flex ${
                isAdmin
                  ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-300/40'
                  : 'bg-emerald-400/20 text-emerald-100 ring-1 ring-emerald-300/30'
              }`}
            >
              {user.role}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20 sm:px-3"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-4 px-4 py-4 sm:space-y-6 sm:px-6 sm:py-6">
        {/* Live connection status strip */}
        <section
          aria-live="polite"
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium sm:text-sm ${conn.pillClass}`}
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${conn.dotClass}`} />
            <span className="truncate font-semibold">{conn.label}</span>
            {lastSequence > 0 && (
              <span className="hidden rounded-md bg-black/5 px-1.5 py-0.5 font-mono text-[11px] sm:inline">
                seq #{lastSequence}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {lastSequence > 0 && (
              <span className="rounded-md bg-black/5 px-1.5 py-0.5 font-mono text-[11px] sm:hidden">
                #{lastSequence}
              </span>
            )}
            {(connectionStatus === 'disconnected' || connectionStatus === 'error') && (
              <button
                type="button"
                onClick={reconnect}
                className="rounded-md bg-pitch-900 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-pitch-800"
              >
                Reconnect
              </button>
            )}
          </div>

          {connectionMessage && (
            <p className="w-full text-xs opacity-90">{connectionMessage}</p>
          )}
        </section>

        {/* Loading State */}
        {isLoading && (
          <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-slate-200 bg-white px-6 py-16 text-center shadow-xs">
            <LoadingSpinner className="h-8 w-8 text-pitch-800" />
            <div>
              <p className="font-display text-base font-bold text-slate-900">
                Loading live match centre...
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Fetching persisted match state and deliveries from server.
              </p>
            </div>
          </section>
        )}

        {/* Error State */}
        {!isLoading && error && (
          <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <StatusBanner variant="error" message={error} />
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={retryInitialLoad}
                className="rounded-lg bg-pitch-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-pitch-800"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/dashboard')}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              >
                Open Account &amp; Checks
              </button>
            </div>
          </section>
        )}

        {/* Empty / Missing Demo Match State */}
        {!isLoading && !error && notFound && (
          <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center shadow-xs">
            <p className="font-display text-lg font-bold text-slate-900">
              No live match available
            </p>
            <p className="mt-2 text-sm text-slate-600">
              Match <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">demo</code> was
              not returned by <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GET /api/matches</code>.
              Ensure the backend simulator or seed script has run.
            </p>
            <button
              type="button"
              onClick={retryInitialLoad}
              className="mt-5 rounded-lg bg-pitch-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-pitch-800"
            >
              Refresh matches
            </button>
          </section>
        )}

        {/* Active Match Content */}
        {!isLoading && !error && match && scoreboard && (
          <>
            {/* Hero Scoreboard Card */}
            <section className="pitch-grid-bg overflow-hidden rounded-2xl text-white shadow-sm">
              <div className="p-5 sm:p-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {getMatchStatusBadge(match.status)}
                    <span className="text-xs font-medium text-emerald-100/90">
                      {formatInningsLabel(scoreboard.innings)}
                    </span>
                  </div>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] text-emerald-100">
                    ID: {match.matchId}
                  </span>
                </div>

                <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-amber-400/15 px-2 py-0.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-300/25">
                  Fictional Demo Simulation &middot; Synthetic Players &amp; Scores
                </p>

                {/* Teams Title */}
                <h1 className="mt-4 font-display text-2xl font-bold tracking-tight sm:text-3xl">
                  {match.teamA.name}{' '}
                  <span className="text-base font-medium text-emerald-200/80 sm:text-xl">vs</span>{' '}
                  {match.teamB.name}
                </h1>

                {/* Primary Score Display */}
                <div className="mt-5 flex flex-wrap items-baseline gap-x-4 gap-y-1">
                  <p className="font-display text-5xl font-bold tracking-tight tabular-nums sm:text-6xl">
                    {scoreboard.runs}
                    <span className="text-amber-300">/{scoreboard.wickets}</span>
                  </p>
                  <p className="text-lg font-semibold text-emerald-100 tabular-nums sm:text-xl">
                    ({scoreboard.overs} ov)
                  </p>
                </div>

                {/* Compact Mobile-First Stat Grid */}
                <dl className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                  <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                    <dt className="text-[11px] font-medium tracking-wide text-emerald-100/80 uppercase">
                      Overs
                    </dt>
                    <dd className="mt-0.5 font-display text-lg font-bold tabular-nums sm:text-xl">
                      {scoreboard.overs}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                    <dt className="text-[11px] font-medium tracking-wide text-emerald-100/80 uppercase">
                      Run Rate
                    </dt>
                    <dd className="mt-0.5 font-display text-lg font-bold tabular-nums sm:text-xl">
                      {scoreboard.runRate.toFixed(2)}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                    <dt className="text-[11px] font-medium tracking-wide text-emerald-100/80 uppercase">
                      Extras
                    </dt>
                    <dd className="mt-0.5 font-display text-lg font-bold tabular-nums sm:text-xl">
                      {scoreboard.extras}
                    </dd>
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 backdrop-blur-xs">
                    <dt className="text-[11px] font-medium tracking-wide text-emerald-100/80 uppercase">
                      Balls Bowled
                    </dt>
                    <dd className="mt-0.5 font-display text-lg font-bold tabular-nums sm:text-xl">
                      {scoreboard.legalBalls}
                    </dd>
                  </div>
                </dl>

                {/* Fictional Demo Batters & Bowler */}
                {scoreboard.players && (
                  <div className="mt-4 grid grid-cols-1 gap-2.5 border-t border-white/15 pt-4 sm:grid-cols-2">
                    <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 text-xs">
                      <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-emerald-100/75 uppercase">
                        Batters (Fictional)
                      </p>
                      <div className="space-y-1.5">
                        {scoreboard.players.batters.map((batter) => (
                          <div
                            key={batter.id}
                            className="flex items-center justify-between gap-2"
                          >
                            <span className="flex min-w-0 items-center gap-1.5 font-medium text-white">
                              <span className="truncate">{batter.name}</span>
                              {batter.isStriker && (
                                <span className="shrink-0 rounded bg-amber-400 px-1 py-0.2 text-[9px] font-bold text-slate-950 uppercase">
                                  * Strike
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 font-mono text-xs tabular-nums text-emerald-50">
                              <strong className="font-bold text-white">{batter.runs}</strong> ({batter.balls})
                              <span className="ml-1.5 text-[10px] text-emerald-100/75">
                                SR {batter.strikeRate.toFixed(1)}
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-white/10 bg-white/10 px-3.5 py-2.5 text-xs">
                      <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-emerald-100/75 uppercase">
                        Current Bowler (Fictional)
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-white">
                          {scoreboard.players.bowler.name}
                        </span>
                        <span className="shrink-0 font-mono text-xs tabular-nums text-emerald-50">
                          {scoreboard.players.bowler.overs}-{scoreboard.players.bowler.runsConceded}-
                          <strong className="font-bold text-amber-300">
                            {scoreboard.players.bowler.wickets}
                          </strong>
                          <span className="ml-1.5 text-[10px] text-emerald-100/75">
                            Econ {scoreboard.players.bowler.economy.toFixed(2)}
                          </span>
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] text-emerald-100/70">
                        Overs-Runs-Wickets &middot; Excludes byes &amp; leg-byes from runs conceded
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* Latest Delivery Spotlight or Empty Deliveries State */}
            {!latestBall ? (
              <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-5 py-10 text-center shadow-xs">
                <p className="font-display text-base font-bold text-slate-900">
                  Waiting for the first delivery
                </p>
                <p className="mt-1.5 text-sm text-slate-600">
                  No deliveries have been persisted for this match yet. The scoreboard will update
                  automatically as soon as the next ball is bowled.
                </p>
              </section>
            ) : (
              <>
                <section
                  key={latestBall.sequence}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition sm:p-6"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold tracking-wider text-pitch-700 uppercase">
                      Latest Delivery
                    </p>
                    <span className="font-mono text-xs text-slate-500">
                      Ov {formatOverBall(latestBall)} &middot; Seq #{latestBall.sequence}
                    </span>
                  </div>

                  <div className="mt-3.5 flex items-center gap-4">
                    <div
                      className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full font-display text-lg font-bold ring-2 sm:h-16 sm:w-16 sm:text-xl ${getBallBadgeTone(
                        latestBall
                      )}`}
                    >
                      {formatDeliveryBadge(latestBall)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="font-display text-lg font-bold text-slate-900 sm:text-xl">
                        {formatDeliverySummary(latestBall)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-600 sm:text-sm">
                        Total: <span className="font-semibold text-slate-900">{latestBall.totalRuns}</span>{' '}
                        &middot; Bat: {latestBall.runsOffBat} &middot; Extras: {latestBall.extras}
                        {!latestBall.isLegalDelivery && (
                          <span className="ml-2 inline-flex rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-sky-900 uppercase">
                            Extra Ball
                          </span>
                        )}
                      </p>
                    </div>

                    <span className="hidden shrink-0 font-mono text-xs text-slate-400 sm:inline">
                      {formatBallTime(latestBall.timestamp)}
                    </span>
                  </div>

                  {latestBall.commentary && (
                    <div className="mt-3.5 flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700 sm:text-sm">
                      <p>{latestBall.commentary}</p>
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-pitch-800 ring-1 ring-slate-200 uppercase">
                        {latestBall.commentarySource === 'llm' ? 'AI' : 'Auto'}
                      </span>
                    </div>
                  )}
                </section>

                {/* Horizontal Ball-by-Ball Chips (Mobile-Friendly) */}
                <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
                      Recent Deliveries
                    </h2>
                    <span className="text-xs text-slate-500">
                      Last {recentBalls.length} persisted
                    </span>
                  </div>

                  <div
                    ref={timelineRef}
                    className="mt-3 flex gap-2 overflow-x-auto pb-2"
                  >
                    {timelineBalls.map((ball) => (
                      <div
                        key={ball.sequence}
                        className="flex shrink-0 flex-col items-center gap-1"
                        title={`Ov ${formatOverBall(ball)} — ${formatDeliverySummary(ball)}`}
                      >
                        <span
                          className={`flex h-10 w-10 items-center justify-center rounded-full text-xs font-bold ring-1 ${getBallBadgeTone(
                            ball
                          )}`}
                        >
                          {formatDeliveryBadge(ball)}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          {formatOverBall(ball)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Compact Latest-First Feed */}
                  <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100">
                    {recentBalls.slice(0, 8).map((ball) => (
                      <li
                        key={ball.sequence}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="w-9 shrink-0 font-mono text-xs font-semibold text-slate-500 tabular-nums">
                            {formatOverBall(ball)}
                          </span>
                          <span
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ring-1 ${getBallBadgeTone(
                              ball
                            )}`}
                          >
                            {formatDeliveryBadge(ball)}
                          </span>
                          <span className="truncate text-slate-800">
                            {formatDeliverySummary(ball)}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400">
                          #{ball.sequence}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}

            {/* Day 4: Admin Simulator Controls (admin role only) */}
            {isAdmin && <AdminControlsPanel matchId={match.matchId} />}

            {/* Day 4: DB-Grounded Ask AI Match Assistant */}
            <AskAiPanel matchId={match.matchId} />

            {/* Day 3: Predictions + Leaderboard & Live Fan Chat */}
            <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
              <PredictionsPanel
                matchId={match.matchId}
                currentInnings={scoreboard.innings}
                currentLegalBalls={scoreboard.legalBalls}
              />
              <FanChatPanel
                matchId={match.matchId}
                currentUserId={user.id}
                connectionStatus={connectionStatus}
                incomingMessages={incomingChat}
              />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
