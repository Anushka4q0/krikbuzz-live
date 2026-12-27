import { useEffect, useMemo, useState } from 'react';
import { Award, Lock, Target } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

const BUCKETS = [
  { id: '0-5', label: '0–5 Runs', desc: 'Tight over' },
  { id: '6-10', label: '6–10 Runs', desc: 'Balanced over' },
  { id: '11+', label: '11+ Runs', desc: 'Big over' }
];

export function PredictionsPanel({
  match,
  scoreboard,
  user,
  token,
  leaderboard,
  onRequireAuth,
  onLeaderboardRefresh
}) {
  const [myPredictions, setMyPredictions] = useState([]);
  const [selectedOver, setSelectedOver] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const currentInnings = scoreboard?.currentInnings || 1;
  const activeInningsSummary =
    currentInnings === 2 ? scoreboard?.innings2 : scoreboard?.innings1;
  const startedOvers = useMemo(
    () => new Set(activeInningsSummary?.startedOvers || []),
    [activeInningsSummary]
  );

  const recommendedNextOver = useMemo(() => {
    const active = activeInningsSummary?.activeOver || 1;
    const candidate = startedOvers.has(active) ? active + 1 : active;
    return Math.min(match?.oversLimit || 20, candidate);
  }, [activeInningsSummary, startedOvers, match]);

  useEffect(() => {
    setSelectedOver(recommendedNextOver);
  }, [recommendedNextOver]);

  useEffect(() => {
    if (!match?.id || !token) {
      setMyPredictions([]);
      return;
    }
    apiFetch(`/api/matches/${match.id}/predictions/me`, { token })
      .then((data) => setMyPredictions(data.predictions || []))
      .catch(() => {});
  }, [match?.id, token, scoreboard?.lastSeq, leaderboard]);

  const existingForSelected = myPredictions.find(
    (p) => p.innings === currentInnings && p.over === selectedOver
  );
  const isSelectedLocked =
    scoreboard?.status === 'COMPLETED' || startedOvers.has(selectedOver);

  const submitPrediction = async (bucket) => {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const data = await apiFetch(`/api/matches/${match.id}/predictions`, {
        method: 'POST',
        token,
        body: {
          innings: currentInnings,
          over: selectedOver,
          bucket
        }
      });
      setMyPredictions((prev) => [...prev, data.prediction]);
      setFeedback({
        type: 'success',
        text: `Locked in ${bucket} runs for Innings ${currentInnings}, Over ${selectedOver}!`
      });
      onLeaderboardRefresh?.();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message || 'Could not submit prediction' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Predictor Card */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-semibold text-white">
              <Target className="h-4 w-4 text-emerald-400" />
              Over Run-Bucket Predictor
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              10 pts for exact bucket • 3 pts for adjacent bucket • Locks when over starts
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="predict-over-select" className="text-xs text-slate-400">
              Innings {currentInnings}, Over:
            </label>
            <select
              id="predict-over-select"
              value={selectedOver}
              onChange={(e) => {
                setSelectedOver(Number(e.target.value));
                setFeedback({ type: '', text: '' });
              }}
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-semibold text-white focus:border-emerald-500 focus:outline-none"
            >
              {Array.from({ length: match?.oversLimit || 20 }, (_, i) => i + 1).map((ov) => (
                <option key={ov} value={ov}>
                  Over {ov} {startedOvers.has(ov) ? '(Locked)' : '(Open)'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {feedback.text && (
          <div
            role="status"
            className={`mt-3 rounded-xl border px-3 py-2 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {isSelectedLocked ? (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-200">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Innings {currentInnings}, Over {selectedOver} is locked because it has already started.
              Select an upcoming open over above.
            </span>
          </div>
        ) : existingForSelected ? (
          <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-200">
            You predicted <strong>{existingForSelected.bucket}</strong> runs for Innings{' '}
            {currentInnings}, Over {selectedOver}. Waiting for over completion to score.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {BUCKETS.map((b) => (
              <button
                key={b.id}
                type="button"
                disabled={submitting}
                onClick={() => submitPrediction(b.id)}
                className="flex flex-col items-center rounded-xl border border-slate-700 bg-slate-950 p-3 text-center transition hover:border-emerald-500 hover:bg-emerald-500/10 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <span className="text-sm font-bold text-white">{b.label}</span>
                <span className="mt-0.5 text-[11px] text-slate-400">{b.desc}</span>
              </button>
            ))}
          </div>
        )}

        {myPredictions.length > 0 && (
          <div className="mt-4 border-t border-slate-800 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              My Predictions
            </h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {myPredictions.slice(-6).reverse().map((p) => (
                <span
                  key={p.id}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                    p.scoredAt
                      ? p.points === 10
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200'
                        : p.points === 3
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 bg-slate-950 text-slate-400'
                      : 'border-sky-500/30 bg-sky-500/10 text-sky-200'
                  }`}
                >
                  <span>
                    I{p.innings} Ov{p.over}: <strong>{p.bucket}</strong>
                  </span>
                  {p.scoredAt ? (
                    <span className="font-semibold">
                      ({p.actualRuns}r • +{p.points}pts)
                    </span>
                  ) : (
                    <span className="text-[11px] opacity-80">Pending</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Live Leaderboard */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-lg">
        <h2 className="flex items-center gap-2 text-base font-semibold text-white">
          <Award className="h-4 w-4 text-amber-400" />
          Live Fan Leaderboard
        </h2>

        {leaderboard.length === 0 ? (
          <p className="mt-3 text-xs text-slate-400">
            No scored predictions yet. Predict an upcoming over before it starts to get on the board!
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2 font-medium">#</th>
                  <th className="py-2 px-2 font-medium">Fan</th>
                  <th className="py-2 px-2 text-right font-medium">Exact</th>
                  <th className="py-2 px-2 text-right font-medium">Adj</th>
                  <th className="py-2 pl-2 text-right font-medium">Points</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 tabular-nums">
                {leaderboard.map((row, idx) => (
                  <tr key={row.userId} className={row.userId === user?.id ? 'bg-emerald-500/10' : ''}>
                    <td className="py-2 pr-2 font-semibold text-slate-400">{idx + 1}</td>
                    <td className="py-2 px-2 font-medium text-white">
                      {row.name}
                      {row.userId === user?.id && (
                        <span className="ml-1.5 text-[10px] text-emerald-400">(You)</span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-right text-emerald-300">{row.exactHits}</td>
                    <td className="py-2 px-2 text-right text-amber-300">{row.adjacentHits}</td>
                    <td className="py-2 pl-2 text-right font-bold text-white">{row.totalPoints}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
