import { useState } from 'react';
import { LoadingSpinner } from './LoadingSpinner';
import { StatusBanner } from './StatusBanner';
import { ApiError, adminApi } from '../services/api';
import type { SimulateAction, SimulatorStatus } from '../types/match';

interface AdminControlsPanelProps {
  matchId: string;
}

export function AdminControlsPanel({ matchId }: AdminControlsPanelProps) {
  const [busyAction, setBusyAction] = useState<SimulateAction | null>(null);
  const [status, setStatus] = useState<SimulatorStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runAction(action: SimulateAction) {
    setBusyAction(action);
    setError(null);
    setMessage(null);
    try {
      const response = await adminApi.simulateMatch(matchId, action);
      setStatus(response.status);
      setMessage(
        response.message ||
          `Simulator is ${response.status.running ? 'running' : 'stopped'} (last seq #${response.status.lastSequence}).`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Admin simulator action failed.'
      );
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <section className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 shadow-xs sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-bold text-amber-950 sm:text-base">
            Admin Simulator Controls
          </h2>
          <p className="text-xs text-amber-900/80">
            Visible only to administrators. Enforced server-side via JWT role authorization.
          </p>
        </div>
        {status && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase ${
              status.running
                ? 'bg-emerald-100 text-emerald-900 ring-1 ring-emerald-300'
                : 'bg-slate-200 text-slate-800'
            }`}
          >
            {status.running ? 'Running' : 'Stopped'} &middot; #{status.lastSequence}
          </span>
        )}
      </div>

      {error && (
        <div className="mt-3">
          <StatusBanner variant="error" message={error} />
        </div>
      )}
      {message && (
        <div className="mt-3">
          <StatusBanner variant="success" message={message} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction('start')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-pitch-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-pitch-800 disabled:opacity-60"
        >
          {busyAction === 'start' && <LoadingSpinner className="h-3.5 w-3.5" />}
          Start Simulator
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction('tick')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 disabled:opacity-60"
        >
          {busyAction === 'tick' && <LoadingSpinner className="h-3.5 w-3.5" />}
          Simulate Next Ball
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction('stop')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
        >
          {busyAction === 'stop' && <LoadingSpinner className="h-3.5 w-3.5" />}
          Stop Simulator
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void runAction('status')}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"
        >
          {busyAction === 'status' && <LoadingSpinner className="h-3.5 w-3.5" />}
          Check Status
        </button>
      </div>
    </section>
  );
}
