export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+'];

/**
 * Formats legal ball count into standard cricket overs notation (e.g. 33 -> "5.3").
 */
export function formatOvers(legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  const completedOvers = Math.floor(safeBalls / 6);
  const remainder = safeBalls % 6;
  return `${completedOvers}.${remainder}`;
}

/**
 * Calculates run rate (runs per over) rounded to 2 decimal places.
 */
export function calculateRunRate(runs, legalBalls) {
  if (!legalBalls || legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

/**
 * Maps total runs in an over to one of the three allowed prediction buckets.
 */
export function getBucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/**
 * Scores a prediction: 10 points for exact bucket, 3 points for adjacent bucket, 0 otherwise.
 */
export function scorePredictionBucket(predictedBucket, actualBucket) {
  const predIdx = PREDICTION_BUCKETS.indexOf(predictedBucket);
  const actualIdx = PREDICTION_BUCKETS.indexOf(actualBucket);
  if (predIdx === -1 || actualIdx === -1) return 0;
  const distance = Math.abs(predIdx - actualIdx);
  if (distance === 0) return 10;
  if (distance === 1) return 3;
  return 0;
}

/**
 * Summarizes one innings strictly from its stored Ball events.
 */
export function summarizeInnings(inningsBalls, oversLimit = 20) {
  const ordered = [...inningsBalls].sort((a, b) => a.seq - b.seq);
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  const extrasBreakdown = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };

  const battersMap = new Map();
  const bowlersMap = new Map();
  const overRunsMap = new Map();
  const overSummariesMap = new Map();
  const fallOfWickets = [];

  const ensureBatter = (name) => {
    if (!battersMap.has(name)) {
      battersMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: null
      });
    }
    return battersMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlersMap.has(name)) {
      bowlersMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runsConceded: 0,
        wickets: 0,
        economy: 0,
        wides: 0,
        noBalls: 0
      });
    }
    return bowlersMap.get(name);
  };

  for (const ball of ordered) {
    runs += ball.totalRuns;
    extras += ball.extras;
    if (ball.isLegal) legalBalls += 1;
    if (ball.isWicket) wickets += 1;

    if (ball.extraType === 'WD') extrasBreakdown.wides += ball.extras;
    else if (ball.extraType === 'NB') extrasBreakdown.noBalls += ball.extras;
    else if (ball.extraType === 'B') extrasBreakdown.byes += ball.extras;
    else if (ball.extraType === 'LB') extrasBreakdown.legByes += ball.extras;

    overRunsMap.set(ball.over, (overRunsMap.get(ball.over) || 0) + ball.totalRuns);

    if (!overSummariesMap.has(ball.over)) {
      overSummariesMap.set(ball.over, {
        over: ball.over,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowler: ball.bowler,
        cumulativeRuns: 0,
        cumulativeWickets: 0
      });
    }
    const ovEntry = overSummariesMap.get(ball.over);
    ovEntry.runs += ball.totalRuns;
    if (ball.isWicket) ovEntry.wickets += 1;
    if (ball.isLegal) ovEntry.legalBalls += 1;
    ovEntry.bowler = ball.bowler;
    ovEntry.cumulativeRuns = runs;
    ovEntry.cumulativeWickets = wickets;

    const striker = ensureBatter(ball.striker);
    ensureBatter(ball.nonStriker);

    // Wides do not count as balls faced by the batter; no-balls do.
    if (ball.extraType !== 'WD') {
      striker.balls += 1;
    }
    striker.runs += ball.runsOffBat;
    if (ball.runsOffBat === 4) striker.fours += 1;
    if (ball.runsOffBat === 6) striker.sixes += 1;

    if (ball.isWicket) {
      const dismissedName = ball.dismissedPlayer || ball.striker;
      const dismissedBatter = ensureBatter(dismissedName);
      dismissedBatter.out = true;
      dismissedBatter.dismissal = ball.wicketType || 'out';
      fallOfWickets.push({
        wicketNumber: wickets,
        scoreAtFall: runs,
        overs: formatOvers(legalBalls),
        player: dismissedName,
        dismissal: ball.wicketType || 'out'
      });
    }

    const bowler = ensureBowler(ball.bowler);
    if (ball.isLegal) bowler.legalBalls += 1;
    if (ball.extraType === 'WD') bowler.wides += 1;
    if (ball.extraType === 'NB') bowler.noBalls += 1;
    // Byes and leg-byes are not charged against the bowler.
    const bowlerRuns =
      ball.extraType === 'B' || ball.extraType === 'LB'
        ? ball.runsOffBat
        : ball.totalRuns;
    bowler.runsConceded += bowlerRuns;
    if (ball.isWicket && ball.wicketType !== 'run out') {
      bowler.wickets += 1;
    }
  }

  const battingStats = Array.from(battersMap.values()).map((b) => ({
    ...b,
    strikeRate: b.balls > 0 ? Number(((b.runs * 100) / b.balls).toFixed(1)) : 0
  }));

  const bowlingStats = Array.from(bowlersMap.values()).map((bw) => ({
    ...bw,
    overs: formatOvers(bw.legalBalls),
    economy: bw.legalBalls > 0 ? Number(((bw.runsConceded * 6) / bw.legalBalls).toFixed(2)) : 0
  }));

  const completedOvers = Math.floor(legalBalls / 6);
  const maxLegalBalls = oversLimit * 6;
  const isAllOut = wickets >= 10;
  const isOversFinished = legalBalls >= maxLegalBalls;

  const startedOvers = new Set(ordered.map((b) => b.over));
  const legalBallsPerOver = new Map();
  for (const b of ordered) {
    if (b.isLegal) {
      legalBallsPerOver.set(b.over, (legalBallsPerOver.get(b.over) || 0) + 1);
    }
  }

  const latestBall = ordered[ordered.length - 1] || null;
  const activeOver =
    isAllOut || isOversFinished
      ? Math.max(1, completedOvers)
      : Math.min(oversLimit, completedOvers + 1);

  return {
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: calculateRunRate(runs, legalBalls),
    extras,
    extrasBreakdown,
    battingStats,
    bowlingStats,
    fallOfWickets,
    overSummaries: Array.from(overSummariesMap.values()).sort((a, b) => a.over - b.over),
    overRuns: Object.fromEntries(overRunsMap.entries()),
    startedOvers: Array.from(startedOvers),
    completedOversList: Array.from(legalBallsPerOver.entries())
      .filter(([, count]) => count >= 6)
      .map(([overNum]) => overNum),
    activeOver,
    isAllOut,
    isOversFinished,
    latestBall
  };
}

/**
 * Computes the complete live match scoreboard solely from stored Ball rows.
 */
export function computeScoreboard(match, allBalls) {
  const cycle = match.currentCycle || 1;
  const cycleBalls = allBalls
    .filter((b) => (b.cycle || 1) === cycle)
    .sort((a, b) => a.seq - b.seq);

  const innings1Balls = cycleBalls.filter((b) => b.innings === 1);
  const innings2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings1 = summarizeInnings(innings1Balls, match.oversLimit);
  const innings2 = summarizeInnings(innings2Balls, match.oversLimit);

  const activeInningsNum = match.currentInnings === 2 ? 2 : 1;
  const activeSummary = activeInningsNum === 2 ? innings2 : innings1;

  const targetRuns =
    match.targetRuns || (activeInningsNum === 2 || innings2Balls.length > 0 ? innings1.runs + 1 : null);
  const runsNeeded = targetRuns !== null ? Math.max(0, targetRuns - innings2.runs) : null;
  const ballsRemaining =
    activeInningsNum === 2 ? Math.max(0, match.oversLimit * 6 - innings2.legalBalls) : null;
  const requiredRunRate =
    activeInningsNum === 2 && ballsRemaining !== null && ballsRemaining > 0 && runsNeeded !== null
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : 0;

  const latestBall = activeSummary.latestBall || cycleBalls[cycleBalls.length - 1] || null;

  // Determine current over balls for the recent over pill strip
  const displayOver = latestBall ? latestBall.over : 1;
  const currentOverBalls = cycleBalls
    .filter((b) => b.innings === activeInningsNum && b.over === displayOver)
    .map((b) => ({
      seq: b.seq,
      over: b.over,
      ballInOver: b.ballInOver,
      runsOffBat: b.runsOffBat,
      extras: b.extras,
      extraType: b.extraType,
      totalRuns: b.totalRuns,
      isLegal: b.isLegal,
      isWicket: b.isWicket,
      label: formatBallPill(b)
    }));

  const currentBatters = activeSummary.battingStats.filter((b) => !b.out).slice(-2);
  const currentBowler = latestBall
    ? activeSummary.bowlingStats.find((bw) => bw.name === latestBall.bowler) || null
    : null;

  return {
    matchId: match.id,
    cycle,
    status: match.status,
    currentInnings: activeInningsNum,
    battingTeam: match.battingTeam,
    bowlingTeam: match.bowlingTeam,
    runs: activeSummary.runs,
    wickets: activeSummary.wickets,
    legalBalls: activeSummary.legalBalls,
    overs: activeSummary.overs,
    runRate: activeSummary.runRate,
    extras: activeSummary.extras,
    activeOver: activeSummary.activeOver,
    targetRuns,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    winner: match.winner,
    resultSummary: match.resultSummary,
    lastSeq: match.lastSeq,
    currentBatters,
    currentBowler,
    currentOverBalls,
    recentBalls: cycleBalls.slice(-12).reverse(),
    innings1,
    innings2
  };
}

export function formatBallPill(ball) {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'WD') return ball.extras > 1 ? `${ball.totalRuns}WD` : 'WD';
  if (ball.extraType === 'NB') return ball.runsOffBat > 0 ? `${ball.totalRuns}NB` : 'NB';
  if (ball.extraType === 'B') return `${ball.totalRuns}B`;
  if (ball.extraType === 'LB') return `${ball.totalRuns}LB`;
  if (ball.runsOffBat === 0) return '•';
  return String(ball.runsOffBat);
}
