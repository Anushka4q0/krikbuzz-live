import { useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Radio, Trophy } from 'lucide-react';

function ballBadgeStyle(ball) {
  if (ball.isWicket) return 'bg-rose-600 text-white border-rose-400';
  if (ball.runsOffBat === 6) return 'bg-amber-500 text-slate-950 border-amber-300 font-bold';
  if (ball.runsOffBat === 4) return 'bg-emerald-500 text-slate-950 border-emerald-300 font-bold';
  if (ball.extraType === 'WD' || ball.extraType === 'NB') {
    return 'bg-sky-500/20 text-sky-300 border-sky-500/40';
  }
  if (ball.totalRuns === 0) return 'bg-slate-800 text-slate-400 border-slate-700';
  return 'bg-slate-800 text-slate-100 border-slate-600';
}

export function ScoreboardHero({ match, scoreboard }) {
  const [showFullScorecard, setShowFullScorecard] = useState(false);
  const [cardInnings, setCardInnings] = useState(scoreboard?.currentInnings || 1);

  if (!match || !scoreboard) return null;

  const activeInningsData =
    cardInnings === 2 ? scoreboard.innings2 : scoreboard.innings1;

  return (
    <section
      aria-label="Live Match Scoreboard"
      className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/30 p-5 shadow-xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${
                scoreboard.status === 'COMPLETED'
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : scoreboard.status === 'UPCOMING'
                    ? 'bg-sky-500/15 text-sky-300'
                    : 'bg-rose-500/15 text-rose-300'
              }`}
            >
              <Radio className={`h-3 w-3 ${scoreboard.status === 'LIVE' ? 'animate-pulse' : ''}`} />
              {scoreboard.status === 'COMPLETED'
                ? 'Completed'
                : scoreboard.status === 'UPCOMING'
                  ? 'Upcoming'
                  : 'Live'}{' '}
              • {match.format}
            </span>
            <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
              {match.isDemo ? 'Auto-Demo Simulation' : 'Simulated Match'}
            </span>
          </div>
          <h1 className="mt-1.5 text-lg font-bold tracking-tight text-white sm:text-xl">
            {match.title}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-slate-400">
          <MapPin className="h-3.5 w-3.5 text-slate-500" />
          <span>{match.venue}</span>
        </div>
      </div>

      {/* Main Score Row */}
      <div className="mt-4 grid gap-4 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-6" aria-live="polite">
          <div className="flex items-baseline gap-3">
            <span className="text-sm font-semibold uppercase tracking-wider text-emerald-400">
              {scoreboard.battingTeam}
            </span>
            <span className="text-xs text-slate-400">
              Innings {scoreboard.currentInnings} of 2
            </span>
          </div>

          <div className="mt-1 flex items-baseline gap-3">
            <span className="tabular-nums text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
              {scoreboard.runs}/{scoreboard.wickets}
            </span>
            <span className="tabular-nums text-lg font-semibold text-slate-300">
              ({scoreboard.overs} ov)
            </span>
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
            <span className="tabular-nums">
              CRR: <strong className="text-white">{scoreboard.runRate.toFixed(2)}</strong>
            </span>
            <span className="tabular-nums">
              Legal Balls: <strong className="text-white">{scoreboard.legalBalls}</strong>
            </span>
            <span className="tabular-nums">
              Extras: <strong className="text-white">{scoreboard.extras}</strong>
            </span>
            {scoreboard.innings2.legalBalls > 0 || scoreboard.currentInnings === 2 ? (
              <span className="tabular-nums text-amber-300">
                1st Inn ({match.teamAShort}): {scoreboard.innings1.runs}/{scoreboard.innings1.wickets} ({scoreboard.innings1.overs})
              </span>
            ) : null}
          </div>

          {scoreboard.targetRuns !== null && scoreboard.status !== 'COMPLETED' && (
            <div className="mt-2.5 inline-flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
              <span>
                Target <strong>{scoreboard.targetRuns}</strong>
              </span>
              <span>•</span>
              <span>
                Need <strong>{scoreboard.runsNeeded}</strong> runs from{' '}
                <strong>{scoreboard.ballsRemaining}</strong> balls (RRR{' '}
                <strong>{scoreboard.requiredRunRate.toFixed(2)}</strong>)
              </span>
            </div>
          )}

          {scoreboard.resultSummary && (
            <div className="mt-2.5 inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-200">
              <Trophy className="h-3.5 w-3.5" />
              {scoreboard.resultSummary}
            </div>
          )}
        </div>

        {/* Crease & Bowler Summary */}
        <div className="grid gap-3 sm:grid-cols-2 lg:col-span-6">
          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Batters at Crease
            </div>
            {scoreboard.currentBatters.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">Waiting for first delivery...</p>
            ) : (
              <div className="mt-2 space-y-1.5">
                {scoreboard.currentBatters.map((batter, idx) => (
                  <div key={batter.name} className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white">
                      {batter.name}
                      {idx === 0 ? <span className="ml-1 text-emerald-400">*</span> : ''}
                    </span>
                    <span className="tabular-nums text-slate-300">
                      <strong className="text-white">{batter.runs}</strong> ({batter.balls}) •{' '}
                      <span className="text-slate-400">
                        {batter.fours}x4 {batter.sixes}x6
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Current Bowler
            </div>
            {!scoreboard.currentBowler ? (
              <p className="mt-2 text-xs text-slate-500">Waiting for first delivery...</p>
            ) : (
              <div className="mt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-white">{scoreboard.currentBowler.name}</span>
                  <span className="tabular-nums text-emerald-300">
                    {scoreboard.currentBowler.wickets}-{scoreboard.currentBowler.runsConceded} (
                    {scoreboard.currentBowler.overs} ov)
                  </span>
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                  <span>Economy: {scoreboard.currentBowler.economy.toFixed(2)}</span>
                  <span>
                    WD: {scoreboard.currentBowler.wides} • NB: {scoreboard.currentBowler.noBalls}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* This Over Ball Strip */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-400">This Over:</span>
          {scoreboard.currentOverBalls.length === 0 ? (
            <span className="text-xs text-slate-500">No balls bowled yet</span>
          ) : (
            scoreboard.currentOverBalls.map((b) => (
              <span
                key={b.seq}
                title={`Seq #${b.seq}`}
                className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full border px-2 tabular-nums text-xs ${ballBadgeStyle(
                  b
                )}`}
              >
                {b.label}
              </span>
            ))
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowFullScorecard((prev) => !prev)}
          aria-expanded={showFullScorecard}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-emerald-500/60 hover:text-white"
        >
          {showFullScorecard ? 'Hide Scorecard' : 'Full Scorecard'}
          {showFullScorecard ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Full Batting & Bowling Scorecard */}
      {showFullScorecard && (
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCardInnings(1)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                cardInnings === 1
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              1st Innings ({match.teamAShort}: {scoreboard.innings1.runs}/{scoreboard.innings1.wickets})
            </button>
            <button
              type="button"
              onClick={() => setCardInnings(2)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                cardInnings === 2
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              2nd Innings ({match.teamBShort}: {scoreboard.innings2.runs}/{scoreboard.innings2.wickets})
            </button>
          </div>

          {activeInningsData.battingStats.length === 0 ? (
            <p className="text-xs text-slate-400">No deliveries recorded for this innings yet.</p>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1.5 pr-2 font-medium">Batter</th>
                      <th className="py-1.5 px-2 text-right font-medium">R</th>
                      <th className="py-1.5 px-2 text-right font-medium">B</th>
                      <th className="py-1.5 px-2 text-right font-medium">4s</th>
                      <th className="py-1.5 px-2 text-right font-medium">6s</th>
                      <th className="py-1.5 pl-2 text-right font-medium">SR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 tabular-nums">
                    {activeInningsData.battingStats.map((b) => (
                      <tr key={b.name}>
                        <td className="py-1.5 pr-2">
                          <div className="font-medium text-white">{b.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {b.out ? b.dismissal : 'not out'}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right font-semibold text-white">{b.runs}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{b.balls}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{b.fours}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{b.sixes}</td>
                        <td className="py-1.5 pl-2 text-right text-slate-300">{b.strikeRate}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th className="py-1.5 pr-2 font-medium">Bowler</th>
                      <th className="py-1.5 px-2 text-right font-medium">O</th>
                      <th className="py-1.5 px-2 text-right font-medium">R</th>
                      <th className="py-1.5 px-2 text-right font-medium">W</th>
                      <th className="py-1.5 pl-2 text-right font-medium">Econ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 tabular-nums">
                    {activeInningsData.bowlingStats.map((bw) => (
                      <tr key={bw.name}>
                        <td className="py-1.5 pr-2 font-medium text-white">{bw.name}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{bw.overs}</td>
                        <td className="py-1.5 px-2 text-right text-slate-300">{bw.runsConceded}</td>
                        <td className="py-1.5 px-2 text-right font-semibold text-emerald-300">{bw.wickets}</td>
                        <td className="py-1.5 pl-2 text-right text-slate-300">{bw.economy.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Fall of Wickets & Over-by-Over Runs */}
              {(activeInningsData.fallOfWickets?.length > 0 ||
                activeInningsData.overSummaries?.length > 0) && (
                <div className="mt-3 grid gap-3 border-t border-slate-800 pt-3 lg:col-span-2 lg:grid-cols-2">
                  <div>
                    <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Fall of Wickets
                    </h4>
                    {activeInningsData.fallOfWickets?.length ? (
                      <div className="flex flex-wrap gap-1.5 text-xs">
                        {activeInningsData.fallOfWickets.map((fow) => (
                          <span
                            key={`${fow.wicketNumber}-${fow.overs}`}
                            className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300 tabular-nums"
                          >
                            <strong className="text-rose-300">
                              {fow.wicketNumber}-{fow.scoreAtFall}
                            </strong>{' '}
                            ({fow.player}, {fow.overs} ov)
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No wickets fallen in this innings.</p>
                    )}
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Over-by-Over Progress
                    </h4>
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      {(activeInningsData.overSummaries || []).map((ov) => (
                        <span
                          key={ov.over}
                          title={`Bowler: ${ov.bowler} • Score: ${ov.cumulativeRuns}/${ov.cumulativeWickets}`}
                          className="rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300 tabular-nums"
                        >
                          Ov {ov.over}: <strong className="text-white">{ov.runs}r</strong>
                          {ov.wickets > 0 && (
                            <span className="ml-1 text-rose-300">{ov.wickets}W</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
