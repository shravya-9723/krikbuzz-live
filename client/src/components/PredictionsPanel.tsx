import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LoadingSpinner } from './LoadingSpinner';
import { StatusBanner } from './StatusBanner';
import { ApiError, predictionApi } from '../services/api';
import type { LeaderboardEntry, PredictionBucket } from '../types/match';

interface PredictionsPanelProps {
  matchId: string;
  currentInnings: number;
  currentLegalBalls: number;
}

const BUCKETS: readonly { value: PredictionBucket; label: string; hint: string }[] = [
  { value: '0-5', label: '0-5', hint: 'Quiet over' },
  { value: '6-10', label: '6-10', hint: 'Steady over' },
  { value: '11+', label: '11+', hint: 'Big over' },
];

export function PredictionsPanel({
  matchId,
  currentInnings,
  currentLegalBalls,
}: PredictionsPanelProps) {
  const completedOvers = Math.floor(currentLegalBalls / 6);

  const [innings, setInnings] = useState<string>(String(currentInnings));
  const [over, setOver] = useState<string>(String(completedOvers));
  const [bucket, setBucket] = useState<PredictionBucket | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [scoringRule, setScoringRule] = useState<string>('');
  const [isLoadingBoard, setIsLoadingBoard] = useState(true);
  const [boardError, setBoardError] = useState<string | null>(null);

  const fetchLeaderboard = useCallback(async () => {
    setIsLoadingBoard(true);
    setBoardError(null);
    try {
      const response = await predictionApi.getLeaderboard(matchId);
      setLeaderboard(response.leaderboard);
      setScoringRule(response.scoringRule);
    } catch (err) {
      setBoardError(
        err instanceof ApiError ? err.message : 'Unable to load leaderboard right now.'
      );
    } finally {
      setIsLoadingBoard(false);
    }
  }, [matchId]);

  // Initial load and refresh whenever an over completes (every 6 legal balls)
  useEffect(() => {
    void fetchLeaderboard();
  }, [fetchLeaderboard, completedOvers]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    const parsedInnings = Number(innings);
    const parsedOver = Number(over);

    if (!Number.isInteger(parsedInnings) || parsedInnings < 1 || parsedInnings > 4) {
      setFormError('Innings must be an integer between 1 and 4.');
      return;
    }

    if (
      over.trim() === '' ||
      !Number.isInteger(parsedOver) ||
      parsedOver < 0 ||
      parsedOver > 99
    ) {
      setFormError('Over must be an integer between 0 and 99.');
      return;
    }

    if (!bucket) {
      setFormError('Please select a run bucket: 0-5, 6-10, or 11+.');
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await predictionApi.submitPrediction(matchId, {
        innings: parsedInnings,
        over: parsedOver,
        bucket,
      });
      setFormSuccess(
        `Prediction saved: Innings ${created.innings}, Over ${created.over} (${created.over}.1–${created.over}.6) → ${created.bucket} runs.`
      );
      await fetchLeaderboard();
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.details) {
          const detailMessage = Object.values(err.details).join(' ');
          setFormError(detailMessage || err.message);
        } else {
          setFormError(err.message);
        }
      } else {
        setFormError('Failed to submit prediction. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  const parsedOverPreview =
    over.trim() !== '' && Number.isInteger(Number(over)) && Number(over) >= 0
      ? Number(over)
      : null;

  return (
    <section className="flex flex-col gap-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
      <div>
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
            Over Predictions
          </h2>
          <span className="rounded-full bg-pitch-50 px-2.5 py-0.5 text-[11px] font-semibold text-pitch-800 ring-1 ring-pitch-100">
            +10 pts exact
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Predict total runs in an over (including extras). One prediction per user per innings and over.
        </p>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {formError && <StatusBanner variant="error" message={formError} />}
        {formSuccess && <StatusBanner variant="success" message={formSuccess} />}

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <label htmlFor="pred-innings" className="block text-xs font-semibold text-slate-700">
              Innings
            </label>
            <select
              id="pred-innings"
              value={innings}
              onChange={(e) => setInnings(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-pitch-700 focus:ring-2 focus:ring-pitch-700/20"
            >
              <option value="1">Innings 1</option>
              <option value="2">Innings 2</option>
              <option value="3">Innings 3</option>
              <option value="4">Innings 4</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="pred-over" className="block text-xs font-semibold text-slate-700">
              Over number
            </label>
            <input
              id="pred-over"
              type="number"
              min={0}
              max={99}
              step={1}
              value={over}
              onChange={(e) => setOver(e.target.value)}
              disabled={isSubmitting}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 tabular-nums outline-none focus:border-pitch-700 focus:ring-2 focus:ring-pitch-700/20"
            />
            {parsedOverPreview !== null && (
              <p className="text-[11px] text-slate-500">
                Covers {parsedOverPreview}.1–{parsedOverPreview}.6
              </p>
            )}
          </div>
        </div>

        <fieldset className="space-y-1.5">
          <legend className="text-xs font-semibold text-slate-700">
            Runs bucket
          </legend>
          <div className="grid grid-cols-3 gap-2">
            {BUCKETS.map((option) => {
              const selected = bucket === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => {
                    setBucket(option.value);
                    setFormError(null);
                  }}
                  disabled={isSubmitting}
                  aria-pressed={selected}
                  className={`rounded-xl border px-2 py-2.5 text-center transition ${
                    selected
                      ? 'border-pitch-900 bg-pitch-900 text-white shadow-xs'
                      : 'border-slate-300 bg-slate-50 text-slate-800 hover:border-pitch-700 hover:bg-pitch-50'
                  }`}
                >
                  <span className="block font-display text-sm font-bold">{option.label}</span>
                  <span
                    className={`block text-[10px] ${
                      selected ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    {option.hint}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={isSubmitting}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-pitch-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-pitch-800 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {isSubmitting && <LoadingSpinner />}
          <span>{isSubmitting ? 'Submitting...' : 'Submit Prediction'}</span>
        </button>
      </form>

      {/* Real Leaderboard */}
      <div className="border-t border-slate-100 pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-bold text-slate-900 sm:text-base">
            Leaderboard
          </h3>
          <button
            type="button"
            onClick={() => void fetchLeaderboard()}
            disabled={isLoadingBoard}
            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
          >
            Refresh
          </button>
        </div>

        {boardError && (
          <div className="mt-3">
            <StatusBanner variant="error" message={boardError} />
          </div>
        )}

        {isLoadingBoard && leaderboard.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-slate-500">
            <LoadingSpinner className="h-4 w-4 text-pitch-800" />
            Loading leaderboard...
          </div>
        ) : leaderboard.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center text-xs text-slate-600">
            No predictions yet for this match. Submit the first prediction above!
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[280px] text-left text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
                  <th className="py-2 pr-2">#</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 pr-2 text-right">Pts</th>
                  <th className="py-2 pr-2 text-right">Hit</th>
                  <th className="py-2 text-right">Pend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {leaderboard.map((entry) => (
                  <tr key={entry.userId}>
                    <td className="py-2 pr-2 font-mono text-xs font-semibold text-slate-500">
                      {entry.rank}
                    </td>
                    <td className="max-w-[140px] truncate py-2 pr-2 font-medium text-slate-900">
                      {entry.name}
                    </td>
                    <td className="py-2 pr-2 text-right font-display font-bold text-pitch-900 tabular-nums">
                      {entry.points}
                    </td>
                    <td className="py-2 pr-2 text-right text-slate-700 tabular-nums">
                      {entry.correctPredictions}/{entry.scoredPredictions}
                    </td>
                    <td className="py-2 text-right text-slate-500 tabular-nums">
                      {entry.pendingPredictions}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {scoringRule && (
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            <span className="font-semibold text-slate-600">Scoring:</span> {scoringRule}
          </p>
        )}
      </div>
    </section>
  );
}
