import { useEffect, useState } from 'react';
import { Calendar, Globe, MapPin, PlusCircle, Radio, X } from 'lucide-react';
import { apiFetch } from '../lib/api.js';

export function ScheduleModal({
  isOpen,
  matches,
  selectedMatchId,
  user,
  token,
  onClose,
  onSelectMatch,
  onMatchCreated
}) {
  const [externalFeed, setExternalFeed] = useState(null);
  const [loadingExternal, setLoadingExternal] = useState(false);

  const [title, setTitle] = useState('');
  const [teamA, setTeamA] = useState('');
  const [teamAShort, setTeamAShort] = useState('');
  const [teamB, setTeamB] = useState('');
  const [teamBShort, setTeamBShort] = useState('');
  const [venue, setVenue] = useState('');
  const [oversLimit, setOversLimit] = useState(20);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    setLoadingExternal(true);
    apiFetch('/api/matches/external/live')
      .then((res) => setExternalFeed(res))
      .catch(() => setExternalFeed(null))
      .finally(() => setLoadingExternal(false));

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      const data = await apiFetch('/api/matches', {
        method: 'POST',
        token,
        body: {
          title,
          teamA,
          teamAShort,
          teamB,
          teamBShort,
          venue,
          format: oversLimit === 50 ? 'ODI' : oversLimit === 10 ? 'T10' : 'T20',
          oversLimit: Number(oversLimit)
        }
      });
      setTitle('');
      setTeamA('');
      setTeamAShort('');
      setTeamB('');
      setTeamBShort('');
      setVenue('');
      onMatchCreated?.(data.match.id);
      onClose();
    } catch (err) {
      setCreateError(err.message || 'Failed to create match');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="schedule-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <h2 id="schedule-modal-title" className="flex items-center gap-2 text-lg font-semibold text-white">
            <Calendar className="h-5 w-5 text-emerald-400" />
            Match Schedule &amp; Live Feeds
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close schedule modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Simulated / Centre Fixtures */}
        <div className="mt-4">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Match Centre Fixtures (Interactive &amp; Simulated)
          </h3>
          <div className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
            {matches.map((m) => {
              const sb = m.scoreboard;
              const selected = m.id === selectedMatchId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectMatch(m.id);
                    onClose();
                  }}
                  className={`flex flex-col rounded-xl border p-3.5 text-left transition ${
                    selected
                      ? 'border-emerald-500 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-950/70 hover:border-slate-700'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        m.status === 'LIVE'
                          ? 'bg-rose-500/20 text-rose-300'
                          : m.status === 'UPCOMING'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      <Radio className="h-2.5 w-2.5" />
                      {m.status} • {m.format}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {m.isDemo ? 'Auto-Demo' : 'Admin Sim'}
                    </span>
                  </div>
                  <div className="mt-2 text-sm font-semibold text-white">{m.title}</div>
                  <div className="mt-1 flex items-center gap-1 text-xs text-slate-400">
                    <MapPin className="h-3 w-3" />
                    {m.venue}
                  </div>
                  {sb && (
                    <div className="mt-2 tabular-nums text-xs font-medium text-emerald-300">
                      {sb.battingTeam}: {sb.runs}/{sb.wickets} ({sb.overs} ov)
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Real-World Cricket Feed Status (CricketData.org) */}
        <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Globe className="h-3.5 w-3.5 text-sky-400" />
            Real-World Live Cricket Feed (CricketData API)
          </h3>
          {loadingExternal ? (
            <p className="mt-2 text-xs text-slate-400">Checking live cricket feed...</p>
          ) : !externalFeed ? (
            <p className="mt-2 text-xs text-slate-400">Could not check external feed status.</p>
          ) : !externalFeed.configured ? (
            <p className="mt-2 text-xs text-slate-400">{externalFeed.message}</p>
          ) : externalFeed.error ? (
            <p className="mt-2 text-xs text-amber-300">External feed notice: {externalFeed.error}</p>
          ) : externalFeed.matches?.length === 0 ? (
            <p className="mt-2 text-xs text-slate-400">{externalFeed.message}</p>
          ) : (
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {externalFeed.matches.map((ext) => (
                <div key={ext.id} className="rounded-lg border border-slate-800 bg-slate-900 p-2.5 text-xs">
                  <div className="font-semibold text-white">{ext.name}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{ext.status}</div>
                  {ext.score?.length > 0 && (
                    <div className="mt-1 space-y-0.5 tabular-nums text-emerald-300">
                      {ext.score.map((s, idx) => (
                        <div key={idx}>
                          {s.inning}: {s.r}/{s.w} ({s.o} ov)
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Admin: Create New Fixture */}
        {user?.role === 'admin' && (
          <form onSubmit={handleCreate} className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-200">
              <PlusCircle className="h-4 w-4" />
              Admin: Schedule New Match
            </h3>

            {createError && (
              <p role="alert" className="mt-2 text-xs text-rose-300">
                {createError}
              </p>
            )}

            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              <input
                type="text"
                required
                placeholder="Match Title (e.g. India vs England)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white sm:col-span-2"
              />
              <input
                type="text"
                required
                placeholder="Team A (e.g. India)"
                value={teamA}
                onChange={(e) => setTeamA(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                maxLength={6}
                placeholder="Team A Code (e.g. IND)"
                value={teamAShort}
                onChange={(e) => setTeamAShort(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Team B (e.g. England)"
                value={teamB}
                onChange={(e) => setTeamB(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                maxLength={6}
                placeholder="Team B Code (e.g. ENG)"
                value={teamBShort}
                onChange={(e) => setTeamBShort(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                required
                placeholder="Venue (e.g. Wankhede Stadium)"
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <select
                value={oversLimit}
                onChange={(e) => setOversLimit(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              >
                <option value={20}>T20 (20 Overs)</option>
                <option value={10}>T10 (10 Overs)</option>
                <option value={50}>ODI (50 Overs)</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="mt-3 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Match'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
