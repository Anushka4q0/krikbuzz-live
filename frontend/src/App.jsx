import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Calendar,
  LogOut,
  MessageSquare,
  Radio,
  ShieldCheck,
  Target,
  User as UserIcon,
  Wifi,
  WifiOff
} from 'lucide-react';
import { apiFetch } from './lib/api.js';
import { useMatchSocket } from './hooks/useMatchSocket.js';
import { AuthModal } from './components/AuthModal.jsx';
import { ScoreboardHero } from './components/ScoreboardHero.jsx';
import { BallFeed } from './components/BallFeed.jsx';
import { PredictionsPanel } from './components/PredictionsPanel.jsx';
import { FanChat } from './components/FanChat.jsx';
import { AskMatchPanel } from './components/AskMatchPanel.jsx';
import { AdminControls } from './components/AdminControls.jsx';
import { ScheduleModal } from './components/ScheduleModal.jsx';

const TOKEN_STORAGE_KEY = 'krikbuzz_token';
const USER_STORAGE_KEY = 'krikbuzz_user';

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_STORAGE_KEY) || '');
  const [user, setUser] = useState(() => {
    try {
      const raw = localStorage.getItem(USER_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [authModal, setAuthModal] = useState({ open: false, mode: 'login' });

  const [matches, setMatches] = useState([]);
  const [selectedMatchId, setSelectedMatchId] = useState('demo');
  const [activeMatch, setActiveMatch] = useState(null);
  const [scoreboard, setScoreboard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [loadingMatch, setLoadingMatch] = useState(true);
  const [pageError, setPageError] = useState('');
  const [mobileTab, setMobileTab] = useState('feed');
  const [scheduleOpen, setScheduleOpen] = useState(false);

  // Verify stored token on mount
  useEffect(() => {
    if (!token) return;
    apiFetch('/api/auth/me', { token })
      .then((data) => {
        setUser(data.user);
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(data.user));
      })
      .catch(() => {
        setToken('');
        setUser(null);
        localStorage.removeItem(TOKEN_STORAGE_KEY);
        localStorage.removeItem(USER_STORAGE_KEY);
      });
  }, [token]);

  const loadMatchesList = useCallback(async () => {
    try {
      const data = await apiFetch('/api/matches');
      setMatches(data.matches || []);
      if (data.matches?.length && !data.matches.some((m) => m.id === selectedMatchId)) {
        setSelectedMatchId(data.matches[0].id);
      }
    } catch (err) {
      setPageError(err.message || 'Unable to load matches');
    }
  }, [selectedMatchId]);

  const loadMatchData = useCallback(async (matchId) => {
    setLoadingMatch(true);
    setPageError('');
    try {
      const [matchRes, ballsRes, lbRes, chatRes] = await Promise.all([
        apiFetch(`/api/matches/${matchId}`),
        apiFetch(`/api/matches/${matchId}/balls?since=0`),
        apiFetch(`/api/matches/${matchId}/leaderboard`),
        apiFetch(`/api/matches/${matchId}/chat`)
      ]);

      const matchObj = matchRes.match;
      const allBalls = ballsRes.balls || [];
      const currentCycleBalls = allBalls.filter((b) => (b.cycle || 1) === (matchObj.currentCycle || 1));

      setActiveMatch(matchObj);
      setScoreboard(matchRes.scoreboard);
      setBalls(currentCycleBalls);
      setLeaderboard(lbRes.leaderboard || []);
      setChatMessages(chatRes.messages || []);
    } catch (err) {
      setPageError(err.message || 'Failed to load match details');
    } finally {
      setLoadingMatch(false);
    }
  }, []);

  useEffect(() => {
    loadMatchesList();
  }, [loadMatchesList]);

  useEffect(() => {
    if (selectedMatchId) {
      loadMatchData(selectedMatchId);
    }
  }, [selectedMatchId, loadMatchData]);

  const replayRefreshTimerRef = useRef(null);

  const initialSeq = useMemo(() => {
    return activeMatch?.id === selectedMatchId ? activeMatch.lastSeq || 0 : 0;
  }, [activeMatch?.id, activeMatch?.lastSeq, selectedMatchId]);

  useEffect(() => {
    return () => {
      if (replayRefreshTimerRef.current) {
        clearTimeout(replayRefreshTimerRef.current);
      }
    };
  }, [selectedMatchId]);

  const handleBall = useCallback(
    (msg) => {
      if (!msg.ball) return;
      setBalls((prev) => {
        if (prev.some((b) => b.seq === msg.ball.seq)) return prev;
        // If new cycle started, keep only current cycle balls
        const ballCycle = msg.ball.cycle || 1;
        const sameCycle = prev.filter((b) => (b.cycle || 1) === ballCycle);
        return [...sameCycle, msg.ball];
      });
      if (msg.scoreboard) {
        setScoreboard(msg.scoreboard);
        setActiveMatch((prev) =>
          prev
            ? {
                ...prev,
                currentCycle: msg.scoreboard.cycle,
                currentInnings: msg.scoreboard.currentInnings,
                status: msg.scoreboard.status,
                lastSeq: msg.seq
              }
            : prev
        );
      } else {
        // Coalesce replay frame summary refreshes into one request
        if (replayRefreshTimerRef.current) {
          clearTimeout(replayRefreshTimerRef.current);
        }
        replayRefreshTimerRef.current = setTimeout(() => {
          apiFetch(`/api/matches/${selectedMatchId}`)
            .then((res) => {
              setActiveMatch(res.match);
              setScoreboard(res.scoreboard);
            })
            .catch(() => {});
        }, 150);
      }
    },
    [selectedMatchId]
  );

  const handleCommentary = useCallback((msg) => {
    setBalls((prev) =>
      prev.map((b) =>
        b.seq === msg.seq
          ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource }
          : b
      )
    );
  }, []);

  const handleChat = useCallback((message) => {
    if (!message) return;
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      return [...prev, message].slice(-80);
    });
  }, []);

  const handleLeaderboard = useCallback((nextLeaderboard) => {
    if (Array.isArray(nextLeaderboard)) {
      setLeaderboard(nextLeaderboard);
    }
  }, []);

  const handleMatchReset = useCallback((msg) => {
    setBalls([]);
    if (msg.match) setActiveMatch(msg.match);
    if (msg.scoreboard) setScoreboard(msg.scoreboard);
  }, []);

  const { status: wsStatus } = useMatchSocket({
    matchId: activeMatch?.id === selectedMatchId ? selectedMatchId : null,
    initialSeq,
    onBall: handleBall,
    onCommentary: handleCommentary,
    onChat: handleChat,
    onLeaderboard: handleLeaderboard,
    onMatchReset: handleMatchReset
  });

  const handleAuthenticated = ({ token: nextToken, user: nextUser }) => {
    setToken(nextToken);
    setUser(nextUser);
    localStorage.setItem(TOKEN_STORAGE_KEY, nextToken);
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(nextUser));
  };

  const handleLogout = async () => {
    try {
      if (token) {
        await apiFetch('/api/auth/logout', { method: 'POST', token });
      }
    } catch {
      // Ignore logout network error and clear client session
    } finally {
      setToken('');
      setUser(null);
      localStorage.removeItem(TOKEN_STORAGE_KEY);
      localStorage.removeItem(USER_STORAGE_KEY);
    }
  };

  const refreshLeaderboard = useCallback(() => {
    if (!selectedMatchId) return;
    apiFetch(`/api/matches/${selectedMatchId}/leaderboard`)
      .then((res) => setLeaderboard(res.leaderboard || []))
      .catch(() => {});
  }, [selectedMatchId]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">Krikbuzz Live</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    wsStatus === 'live'
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {wsStatus === 'live' ? (
                    <Wifi className="h-3 w-3" />
                  ) : (
                    <WifiOff className="h-3 w-3" />
                  )}
                  {wsStatus === 'live'
                    ? 'WS Live'
                    : wsStatus === 'connecting'
                      ? 'Connecting'
                      : 'Reconnecting'}
                </span>
              </div>
              <p className="hidden text-[11px] text-slate-400 sm:block">
                Real-Time Cricket Match Centre with Grounded AI
              </p>
            </div>
          </div>

          {/* Match Switcher */}
          <nav aria-label="Match selector" className="flex flex-wrap items-center gap-1.5">
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelectedMatchId(m.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  selectedMatchId === m.id
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-200'
                    : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-white'
                }`}
              >
                {m.isDemo && <Radio className="h-3 w-3 text-rose-400" />}
                <span>
                  {m.teamAShort} vs {m.teamBShort}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setScheduleOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-emerald-500/60 hover:text-white"
            >
              <Calendar className="h-3.5 w-3.5 text-emerald-400" />
              <span>Schedule</span>
            </button>
          </nav>

          {/* Auth Controls */}
          <div className="flex items-center gap-2">
            {user ? (
              <>
                <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs">
                  {user.role === 'admin' ? (
                    <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <UserIcon className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                  <span className="font-medium text-white">{user.name}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                    {user.role}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Logout"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-rose-500/60 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAuthModal({ open: true, mode: 'login' })}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-200 hover:border-emerald-500 hover:text-white"
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModal({ open: true, mode: 'signup' })}
                  className="rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  Sign Up
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {pageError && (
          <div
            role="alert"
            className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <span>{pageError}</span>
            <button
              type="button"
              onClick={() => loadMatchData(selectedMatchId)}
              className="rounded-lg border border-rose-400/50 px-3 py-1 text-xs font-semibold hover:bg-rose-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {loadingMatch && !scoreboard ? (
          <div className="space-y-4" aria-busy="true">
            <div className="h-44 animate-pulse rounded-2xl bg-slate-900" />
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="h-80 animate-pulse rounded-2xl bg-slate-900 lg:col-span-2" />
              <div className="h-80 animate-pulse rounded-2xl bg-slate-900" />
            </div>
          </div>
        ) : (
          <>
            <ScoreboardHero match={activeMatch} scoreboard={scoreboard} />

            {user?.role === 'admin' && (
              <AdminControls
                match={activeMatch}
                token={token}
                onUpdated={(data) => {
                  if (data.match) setActiveMatch(data.match);
                  if (data.scoreboard) setScoreboard(data.scoreboard);
                }}
              />
            )}

            {/* Mobile Tab Switcher */}
            <div
              className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-800 bg-slate-900 p-1 lg:hidden"
              role="tablist"
              aria-label="Match sections"
            >
              {[
                { id: 'feed', label: 'Feed', icon: Activity },
                { id: 'predict', label: 'Predict', icon: Target },
                { id: 'chat', label: 'Chat', icon: MessageSquare },
                { id: 'ask', label: 'Ask AI', icon: Bot }
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={mobileTab === t.id}
                    onClick={() => setMobileTab(t.id)}
                    className={`flex items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold ${
                      mobileTab === t.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </button>
                );
              })}
            </div>

            {/* Responsive Multi-Column Dashboard */}
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Left Column: Ball Feed + Ask the Match */}
              <div
                className={`space-y-5 lg:col-span-5 ${
                  mobileTab === 'feed' || mobileTab === 'ask' ? 'block' : 'hidden lg:block'
                }`}
              >
                <div className={mobileTab === 'feed' ? 'block' : 'hidden lg:block'}>
                  <BallFeed balls={balls} loading={loadingMatch} />
                </div>
                <div className={mobileTab === 'ask' ? 'block' : 'hidden lg:block'}>
                  <AskMatchPanel matchId={selectedMatchId} />
                </div>
              </div>

              {/* Middle Column: Predictions & Leaderboard */}
              <div
                className={`lg:col-span-4 ${
                  mobileTab === 'predict' ? 'block' : 'hidden lg:block'
                }`}
              >
                <PredictionsPanel
                  match={activeMatch}
                  scoreboard={scoreboard}
                  user={user}
                  token={token}
                  leaderboard={leaderboard}
                  onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
                  onLeaderboardRefresh={refreshLeaderboard}
                />
              </div>

              {/* Right Column: Moderated Fan Chat */}
              <div
                className={`lg:col-span-3 ${
                  mobileTab === 'chat' ? 'block' : 'hidden lg:block'
                }`}
              >
                <FanChat
                  matchId={selectedMatchId}
                  messages={chatMessages}
                  user={user}
                  token={token}
                  onRequireAuth={() => setAuthModal({ open: true, mode: 'login' })}
                  onNewMessage={handleChat}
                />
              </div>
            </div>
          </>
        )}
      </main>

      <AuthModal
        isOpen={authModal.open}
        initialMode={authModal.mode}
        onClose={() => setAuthModal((prev) => ({ ...prev, open: false }))}
        onAuthenticated={handleAuthenticated}
      />

      <ScheduleModal
        isOpen={scheduleOpen}
        matches={matches}
        selectedMatchId={selectedMatchId}
        user={user}
        token={token}
        onClose={() => setScheduleOpen(false)}
        onSelectMatch={(id) => setSelectedMatchId(id)}
        onMatchCreated={(newId) => {
          loadMatchesList();
          setSelectedMatchId(newId);
        }}
      />
    </div>
  );
}
