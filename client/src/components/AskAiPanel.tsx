import { useState, type FormEvent } from 'react';
import { LoadingSpinner } from './LoadingSpinner';
import { StatusBanner } from './StatusBanner';
import { ApiError, aiApi } from '../services/api';
import type { AskMatchResponse } from '../types/match';

interface AskAiPanelProps {
  matchId: string;
}

const SUGGESTIONS = [
  'What is the current score and run rate?',
  'How many boundaries have been hit?',
  'How many extras and wides?',
  'Who is bowling right now?',
];

const MAX_QUESTION_LENGTH = 500;

export function AskAiPanel({ matchId }: AskAiPanelProps) {
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AskMatchResponse | null>(null);

  async function submitQuestion(text: string) {
    setError(null);
    const trimmed = text.trim();

    if (!trimmed) {
      setError('Please enter a question about the match.');
      return;
    }
    if (trimmed.length < 2) {
      setError('Question must be at least 2 characters long.');
      return;
    }
    if (trimmed.length > MAX_QUESTION_LENGTH) {
      setError(`Question must be at most ${MAX_QUESTION_LENGTH} characters long.`);
      return;
    }

    setIsAsking(true);
    try {
      const response = await aiApi.askMatch(matchId, trimmed);
      setResult(response);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to answer your question right now.'
      );
    } finally {
      setIsAsking(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuestion(question);
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
            Ask AI Match Assistant
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Grounded strictly in persisted MongoDB match &amp; ball records — unavailable stats are flagged honestly.
          </p>
        </div>
        <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800 ring-1 ring-indigo-200">
          DB-grounded Q&amp;A
        </span>
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((item) => (
          <button
            key={item}
            type="button"
            disabled={isAsking}
            onClick={() => {
              setQuestion(item);
              void submitQuestion(item);
            }}
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:border-pitch-700 hover:bg-pitch-50 hover:text-pitch-900 disabled:opacity-50"
          >
            {item}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-3 space-y-2.5">
        {error && <StatusBanner variant="error" message={error} />}

        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor="ask-ai-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-ai-input"
            type="text"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g. What is the run rate so far?"
            maxLength={MAX_QUESTION_LENGTH + 20}
            disabled={isAsking}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-pitch-700 focus:ring-2 focus:ring-pitch-700/20 disabled:bg-slate-100"
          />
          <button
            type="submit"
            disabled={isAsking}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-pitch-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-pitch-800 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isAsking && <LoadingSpinner className="h-3.5 w-3.5" />}
            <span>{isAsking ? 'Checking...' : 'Ask AI'}</span>
          </button>
        </div>
      </form>

      {result && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold tracking-wide text-pitch-800 uppercase">
              Answer
            </span>
            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 ring-1 ring-slate-200">
              {result.source === 'llm' ? 'LLM' : 'Deterministic DB'} &middot; {result.stats.score} ({result.stats.overs} ov)
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-slate-900">{result.answer}</p>
        </div>
      )}
    </section>
  );
}
