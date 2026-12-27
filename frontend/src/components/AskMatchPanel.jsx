import { useCallback, useEffect, useState } from 'react';
import { Bot, RefreshCw, Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

const SUGGESTED_QUESTIONS = [
  'What is the current score?',
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'Who is the leading bowler?',
  'What is the weather forecast?'
];

export function AskMatchPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [qaHistory, setQaHistory] = useState([]);

  const [summary, setSummary] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  const loadSummary = useCallback(async () => {
    if (!matchId) return;
    setSummaryLoading(true);
    try {
      const data = await apiFetch(`/api/matches/${matchId}/summary`);
      setSummary(data.summary || null);
    } catch {
      // Keep UI resilient
    } finally {
      setSummaryLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    setQaHistory([]);
    loadSummary();
  }, [matchId, loadSummary]);

  const askQuestion = async (rawQuestion) => {
    const q = rawQuestion.trim();
    if (!q || loading) return;

    setLoading(true);
    setError('');
    try {
      const data = await apiFetch(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: { question: q }
      });
      setQaHistory((prev) => [{ id: Date.now(), question: q, answer: data.answer }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError(err.message || 'Failed to query match data');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Ask the Match AI Assistant"
      className="rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-lg"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-white">
            <Bot className="h-4 w-4 text-emerald-400" />
            Ask the Match (Data-Grounded AI)
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Answers strictly from stored match ball events — never invents stats.
          </p>
        </div>
        <Sparkles className="h-4 w-4 text-emerald-400" />
      </div>

      {/* Match Summary & 3 Key Highlights */}
      <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
            AI Match Summary &amp; Highlights
          </span>
          <button
            type="button"
            disabled={summaryLoading}
            onClick={loadSummary}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-emerald-500/60 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${summaryLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {summary ? (
          <div className="mt-2 space-y-1.5 text-xs">
            <p className="font-semibold text-white">{summary.headline}</p>
            <ul className="list-disc space-y-1 pl-4 text-slate-300">
              {summary.highlights?.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="mt-2 text-xs text-slate-500">Loading match highlights...</p>
        )}
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => askQuestion(q)}
            className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/60 hover:text-white disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          askQuestion(question);
        }}
        className="mt-3 flex gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about this match
        </label>
        <input
          id="ask-match-input"
          type="text"
          maxLength={300}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about score, batters, bowlers, wickets..."
          className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
        />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-400"
        >
          <Send className="h-4 w-4" />
          <span>{loading ? 'Thinking...' : 'Ask'}</span>
        </button>
      </form>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      <div className="mt-4 max-h-64 space-y-2.5 overflow-y-auto pr-1">
        {qaHistory.length === 0 ? (
          <p className="text-xs text-slate-500">
            Ask a question above or click a prompt chip to query live stored statistics.
          </p>
        ) : (
          qaHistory.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs"
            >
              <div className="font-semibold text-emerald-300">Q: {item.question}</div>
              <p className="mt-1 text-sm leading-relaxed text-slate-200">{item.answer}</p>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
