import { useState } from 'react';
import { CricketLogo } from '../components/AuthLayout';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useAuth } from '../context/AuthContext';
import { ApiError, authApi } from '../services/api';

interface ProbeResult {
  endpoint: string;
  status: number;
  ok: boolean;
  payload: string;
}

export function DashboardPage({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { user, logout } = useAuth();
  const [activeProbe, setActiveProbe] = useState<string | null>(null);
  const [result, setResult] = useState<ProbeResult | null>(null);

  if (!user) return null;

  async function runProbe(label: string, endpoint: string, fn: () => Promise<{ status: number; data: unknown }>) {
    setActiveProbe(label);
    try {
      const response = await fn();
      setResult({
        endpoint,
        status: response.status,
        ok: true,
        payload: JSON.stringify(response.data, null, 2),
      });
    } catch (error) {
      if (error instanceof ApiError) {
        setResult({
          endpoint,
          status: error.status,
          ok: false,
          payload: JSON.stringify({ error: error.message }, null, 2),
        });
      } else {
        setResult({
          endpoint,
          status: 0,
          ok: false,
          payload: JSON.stringify({ error: 'Unexpected error occurred.' }, null, 2),
        });
      }
    } finally {
      setActiveProbe(null);
    }
  }

  function handleLogout() {
    logout();
    onNavigate('/login');
  }

  const isAdmin = user.role === 'admin';

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b border-pitch-950/10 bg-pitch-900 text-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <CricketLogo className="h-8 w-8 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight">
              Krikbuzz <span className="text-amber-300">Live</span>
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-lg border border-amber-300/40 bg-amber-400/20 px-3 py-1.5 text-xs font-semibold text-amber-100 transition hover:bg-amber-400/30"
            >
              Live Match
            </button>
            <span
              className={`hidden rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide sm:inline-flex ${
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
              className="rounded-lg border border-white/25 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-6 py-8">
        {/* User summary card */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold tracking-wider text-pitch-700 uppercase">
                Authenticated Session
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
                Welcome, {user.name}
              </h1>
              <p className="mt-1 text-sm text-slate-600">{user.email}</p>
            </div>

            <div className="rounded-xl bg-pitch-50 px-4 py-3 text-sm text-pitch-900 ring-1 ring-pitch-100">
              <p className="text-xs font-medium text-pitch-700">Assigned role</p>
              <p className="mt-0.5 font-semibold capitalize">{user.role}</p>
            </div>
          </div>
        </section>

        {/* Live API & RBAC test panel */}
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-lg font-bold text-slate-900">
            API &amp; Authorization Checks
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Send real requests to <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{authApi.baseUrl}</code>{' '}
            using your active JWT to verify server health and role middleware.
          </p>

          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={activeProbe !== null}
              onClick={() => runProbe('health', 'GET /api/health', authApi.checkHealth)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-60"
            >
              {activeProbe === 'health' && <LoadingSpinner className="h-3.5 w-3.5" />}
              Check Health
            </button>

            <button
              type="button"
              disabled={activeProbe !== null}
              onClick={() =>
                runProbe('protected', 'GET /api/test/protected', authApi.checkProtectedRoute)
              }
              className="inline-flex items-center gap-2 rounded-lg bg-pitch-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-pitch-800 disabled:opacity-60"
            >
              {activeProbe === 'protected' && <LoadingSpinner className="h-3.5 w-3.5" />}
              Test Fan Protected Route
            </button>

            <button
              type="button"
              disabled={activeProbe !== null}
              onClick={() => runProbe('admin', 'GET /api/test/admin', authApi.checkAdminRoute)}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
            >
              {activeProbe === 'admin' && <LoadingSpinner className="h-3.5 w-3.5" />}
              Test Admin-Only Route
            </button>
          </div>

          {result && (
            <div className="mt-5 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 text-xs">
                <span className="font-mono text-slate-300">{result.endpoint}</span>
                <span
                  className={`rounded-full px-2 py-0.5 font-semibold ${
                    result.ok
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-red-500/20 text-red-300'
                  }`}
                >
                  HTTP {result.status || 'ERR'}
                </span>
              </div>
              <pre className="overflow-x-auto p-4 text-xs leading-relaxed">
                <code>{result.payload}</code>
              </pre>
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-sm text-slate-600">
          <p className="font-semibold text-slate-800">Day 1 Milestone Complete</p>
          <p className="mt-1">
            Live match cards, ball-by-ball Socket.IO scoreboards, commentary feeds, and admin
            scoring controls will be added in subsequent phases.
          </p>
        </section>
      </main>
    </div>
  );
}
