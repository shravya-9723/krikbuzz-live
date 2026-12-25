import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { LoadingSpinner } from './LoadingSpinner';
import { StatusBanner } from './StatusBanner';
import { ApiError, chatApi } from '../services/api';
import type { ChatMessage, ConnectionStatus } from '../types/match';
import { formatBallTime } from '../utils/ballFormat';

const MAX_CHAT_LENGTH = 500;

interface FanChatPanelProps {
  matchId: string;
  currentUserId: string;
  connectionStatus: ConnectionStatus;
  incomingMessages: ChatMessage[];
}

export function FanChatPanel({
  matchId,
  currentUserId,
  connectionStatus,
  incomingMessages,
}: FanChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const seenIdsRef = useRef<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement | null>(null);
  const prevConnRef = useRef<ConnectionStatus>(connectionStatus);

  const mergeMessages = useCallback((incoming: ChatMessage[]) => {
    const fresh: ChatMessage[] = [];
    for (const msg of incoming) {
      if (!seenIdsRef.current.has(msg.id)) {
        seenIdsRef.current.add(msg.id);
        fresh.push(msg);
      }
    }
    if (fresh.length === 0) return;

    setMessages((prev) => {
      const merged = [...prev, ...fresh];
      merged.sort((a, b) => {
        const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        if (diff !== 0) return diff;
        return a.id.localeCompare(b.id);
      });
      return merged;
    });
  }, []);

  const loadHistory = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const response = await chatApi.getMessages(matchId, 50);
      mergeMessages(response.messages);
    } catch (err) {
      setLoadError(
        err instanceof ApiError ? err.message : 'Unable to load chat history.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [matchId, mergeMessages]);

  // Initial load on match mount
  useEffect(() => {
    seenIdsRef.current = new Set();
    setMessages([]);
    void loadHistory();
  }, [loadHistory]);

  // Catch up missed messages after a reconnect
  useEffect(() => {
    const wasDisconnected =
      prevConnRef.current === 'disconnected' ||
      prevConnRef.current === 'reconnecting' ||
      prevConnRef.current === 'error';
    if (wasDisconnected && connectionStatus === 'connected') {
      void loadHistory();
    }
    prevConnRef.current = connectionStatus;
  }, [connectionStatus, loadHistory]);

  // Apply incoming Socket.IO chat messages (deduplicated by id)
  useEffect(() => {
    if (incomingMessages.length > 0) {
      mergeMessages(incomingMessages);
    }
  }, [incomingMessages, mergeMessages]);

  // Auto-scroll to latest message
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages.length]);

  async function handleSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSendError(null);

    const trimmed = draft.trim();
    if (!trimmed) {
      setSendError('Message cannot be empty.');
      return;
    }
    if (trimmed.length > MAX_CHAT_LENGTH) {
      setSendError(`Message must be at most ${MAX_CHAT_LENGTH} characters.`);
      return;
    }

    setIsSending(true);
    try {
      const sent = await chatApi.sendMessage(matchId, trimmed);
      mergeMessages([sent]);
      setDraft('');
    } catch (err) {
      setSendError(
        err instanceof ApiError
          ? err.message
          : 'Failed to send message. Please check your connection and try again.'
      );
    } finally {
      setIsSending(false);
    }
  }

  const isOffline = connectionStatus === 'disconnected' || connectionStatus === 'error';

  return (
    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900 sm:text-lg">
            Fan Chat
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Live room for match <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">{matchId}</code>
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadHistory()}
          disabled={isLoading}
          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          Reload
        </button>
      </div>

      {isOffline && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Live stream is currently disconnected. Incoming messages will sync when reconnected.
        </div>
      )}

      {loadError && (
        <div className="mt-3">
          <StatusBanner variant="error" message={loadError} />
        </div>
      )}

      {/* Scrollable Message History */}
      <div
        ref={listRef}
        className="mt-4 h-72 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-3 sm:h-80"
      >
        {isLoading && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-xs text-slate-500">
            <LoadingSpinner className="h-4 w-4 text-pitch-800" />
            Loading chat messages...
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-slate-500">
            <p className="font-medium text-slate-700">No messages yet</p>
            <p className="mt-1">Start the conversation with fellow cricket fans.</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.userId === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-xs ${
                    isOwn
                      ? 'bg-pitch-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-900'
                  }`}
                >
                  <div className="mb-0.5 flex items-baseline justify-between gap-3">
                    <span
                      className={`text-[11px] font-semibold ${
                        isOwn ? 'text-amber-300' : 'text-pitch-800'
                      }`}
                    >
                      {isOwn ? `${msg.senderName} (You)` : msg.senderName}
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        isOwn ? 'text-emerald-100/80' : 'text-slate-400'
                      }`}
                    >
                      {formatBallTime(msg.createdAt)}
                    </span>
                  </div>
                  <p className="break-words whitespace-pre-wrap leading-snug">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <form onSubmit={handleSend} noValidate className="mt-3 space-y-2">
        {sendError && <StatusBanner variant="error" message={sendError} />}

        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="chat-input"
              type="text"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (sendError) setSendError(null);
              }}
              placeholder="Share your thoughts on the match..."
              maxLength={MAX_CHAT_LENGTH + 20}
              disabled={isSending}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none focus:border-pitch-700 focus:ring-2 focus:ring-pitch-700/20 disabled:bg-slate-100"
            />
            <p className="mt-1 text-right text-[10px] text-slate-400 tabular-nums">
              {draft.trim().length}/{MAX_CHAT_LENGTH}
            </p>
          </div>

          <button
            type="submit"
            disabled={isSending}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-pitch-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-pitch-800 disabled:cursor-not-allowed disabled:opacity-70"
          >
            {isSending && <LoadingSpinner className="h-3.5 w-3.5" />}
            <span>{isSending ? 'Sending' : 'Send'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
