import { Sparkles } from 'lucide-react';

function getOutcomeBadge(ball) {
  if (ball.isWicket) return { label: 'W', cls: 'bg-rose-600 text-white' };
  if (ball.extraType === 'WD') return { label: `${ball.totalRuns}WD`, cls: 'bg-sky-500/20 text-sky-300 border border-sky-500/40' };
  if (ball.extraType === 'NB') return { label: `${ball.totalRuns}NB`, cls: 'bg-sky-500/20 text-sky-300 border border-sky-500/40' };
  if (ball.runsOffBat === 6) return { label: '6', cls: 'bg-amber-500 text-slate-950 font-bold' };
  if (ball.runsOffBat === 4) return { label: '4', cls: 'bg-emerald-500 text-slate-950 font-bold' };
  if (ball.totalRuns === 0) return { label: '0', cls: 'bg-slate-800 text-slate-400' };
  return { label: String(ball.totalRuns), cls: 'bg-slate-800 text-slate-100' };
}

export function BallFeed({ balls, loading }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-lg">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-white">Live Ball-by-Ball Commentary</h2>
        <span className="tabular-nums text-xs text-slate-400">{balls.length} deliveries</span>
      </div>

      {loading ? (
        <div className="space-y-3" aria-busy="true">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-xl bg-slate-800/70" />
          ))}
        </div>
      ) : ordered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-800 py-10 text-center text-sm text-slate-400">
          No deliveries yet for this innings. Live balls will appear here automatically.
        </div>
      ) : (
        <div className="max-h-[460px] space-y-2.5 overflow-y-auto pr-1" aria-live="polite">
          {ordered.map((ball) => {
            const badge = getOutcomeBadge(ball);
            const overLabel = `${ball.over - 1}.${ball.ballInOver}`;

            return (
              <article
                key={ball.id || ball.seq}
                className="flex items-start gap-3 rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 transition hover:border-slate-700"
              >
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  <span
                    className={`inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 tabular-nums text-xs ${badge.cls}`}
                  >
                    {badge.label}
                  </span>
                  <span className="tabular-nums text-[11px] font-medium text-slate-500">
                    {overLabel}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-slate-200">
                      {ball.bowler} to {ball.striker}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                      {ball.commentarySource === 'gemini' && (
                        <Sparkles className="h-3 w-3 text-emerald-400" />
                      )}
                      Seq #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-slate-300">
                    {ball.commentary ||
                      `${overLabel}: ${ball.bowler} to ${ball.striker}, ${ball.totalRuns} run${
                        ball.totalRuns === 1 ? '' : 's'
                      }${ball.isWicket ? ` — WICKET (${ball.wicketType || 'out'})` : ''}.`}
                  </p>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
