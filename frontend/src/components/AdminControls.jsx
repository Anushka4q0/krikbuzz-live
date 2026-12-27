import { useState } from 'react';
import { Pause, Play, RotateCcw, Shield, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

export function AdminControls({ match, token, onUpdated }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!match) return null;

  const runAction = async (body) => {
    setBusy(true);
    setError('');
    try {
      const data = await apiFetch(`/api/matches/${match.id}/simulate`, {
        method: 'POST',
        token,
        body
      });
      onUpdated?.(data);
    } catch (err) {
      setError(err.message || 'Simulation command failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Admin Match Simulation Controls"
      className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 shadow-lg"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-amber-200">
            Admin Match Control ({match.id})
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => runAction({ action: 'next_ball' })}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
          >
            <Zap className="h-3.5 w-3.5" />
            Next Simulated Ball
          </button>

          {match.isDemo && (
            <button
              type="button"
              disabled={busy}
              onClick={() => runAction({ action: 'toggle_auto', autoPlay: !match.autoPlay })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-amber-400 disabled:opacity-50"
            >
              {match.autoPlay ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {match.autoPlay ? 'Pause Auto-Loop' : 'Resume Auto-Loop'}
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => runAction({ action: 'reset_demo' })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-400 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            New Cycle
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[11px] font-medium text-slate-400">Custom Delivery:</span>
        {[
          { label: 'Dot (0)', body: { action: 'custom_ball', runsOffBat: 0 } },
          { label: '1 Run', body: { action: 'custom_ball', runsOffBat: 1 } },
          { label: '2 Runs', body: { action: 'custom_ball', runsOffBat: 2 } },
          { label: 'FOUR (4)', body: { action: 'custom_ball', runsOffBat: 4 } },
          { label: 'SIX (6)', body: { action: 'custom_ball', runsOffBat: 6 } },
          { label: 'Wide', body: { action: 'custom_ball', runsOffBat: 0, extraType: 'WD', extras: 1, isLegal: false } },
          { label: 'No Ball', body: { action: 'custom_ball', runsOffBat: 1, extraType: 'NB', extras: 1, isLegal: false } },
          { label: 'WICKET', body: { action: 'custom_ball', runsOffBat: 0, isWicket: true, wicketType: 'caught' } }
        ].map((btn) => (
          <button
            key={btn.label}
            type="button"
            disabled={busy}
            onClick={() => runAction(btn.body)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-amber-400 hover:text-white disabled:opacity-50"
          >
            {btn.label}
          </button>
        ))}
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
