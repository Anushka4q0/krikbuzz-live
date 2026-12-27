import { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

export function FanChat({ matchId, messages, user, token, onRequireAuth, onNewMessage }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError('');
    try {
      const data = await apiFetch(`/api/matches/${matchId}/chat`, {
        method: 'POST',
        token,
        body: { text: trimmed }
      });
      setText('');
      if (data.message) {
        onNewMessage?.(data.message);
      }
    } catch (err) {
      setError(err.message || 'Unable to send message');
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live Fan Chat"
      className="flex h-[520px] flex-col rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <MessageSquare className="h-4 w-4 text-emerald-400" />
          Live Fan Chat
        </h2>
        <span className="text-[11px] text-slate-400">AI Moderated • 5 msgs/10s</span>
      </div>

      <div className="mt-3 flex-1 space-y-2.5 overflow-y-auto pr-1" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500">
            No fan messages yet. Start the match conversation!
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-emerald-300">
                  {m.user?.name || 'Fan'}
                  {m.user?.role === 'admin' && (
                    <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                      Admin
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </span>
              </div>
              <p className="mt-1 break-words text-sm text-slate-200">{m.text}</p>
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      {error && (
        <div
          role="alert"
          className="mt-2 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-3 flex gap-2 border-t border-slate-800 pt-3">
        <label htmlFor="fan-chat-input" className="sr-only">
          Send a fan chat message
        </label>
        <input
          id="fan-chat-input"
          type="text"
          maxLength={300}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer for your team...' : 'Sign in to join fan chat...'}
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
        <button
          type="submit"
          disabled={sending}
          aria-label="Send message"
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
        >
          <Send className="h-4 w-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </section>
  );
}
