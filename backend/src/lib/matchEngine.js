import { prisma } from '../db.js';
import {
  computeScoreboard,
  getBucketForRuns,
  scorePredictionBucket,
  summarizeInnings
} from './cricket.js';
import { generateBallCommentary } from './aiAdapter.js';
import { wsHub } from './wsHub.js';

export const TEAM_ROSTERS = {
  India: {
    short: 'IND',
    batters: [
      'R. Sharma',
      'Y. Jaiswal',
      'V. Kohli',
      'S. Yadav',
      'R. Pant',
      'H. Pandya',
      'R. Jadeja',
      'A. Patel',
      'K. Yadav',
      'J. Bumrah',
      'A. Singh'
    ],
    bowlers: ['J. Bumrah', 'A. Singh', 'H. Pandya', 'K. Yadav', 'A. Patel', 'R. Jadeja']
  },
  Australia: {
    short: 'AUS',
    batters: [
      'T. Head',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'M. Stoinis',
      'T. David',
      'M. Wade',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood'
    ],
    bowlers: ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell', 'M. Stoinis']
  },
  England: {
    short: 'ENG',
    batters: [
      'P. Salt',
      'J. Buttler',
      'W. Jacks',
      'H. Brook',
      'L. Livingstone',
      'J. Bethell',
      'S. Curran',
      'J. Archer',
      'A. Rashid',
      'M. Wood',
      'R. Topley'
    ],
    bowlers: ['J. Archer', 'M. Wood', 'S. Curran', 'A. Rashid', 'R. Topley', 'L. Livingstone']
  },
  'South Africa': {
    short: 'SA',
    batters: [
      'Q. de Kock',
      'R. Hendricks',
      'A. Markram',
      'H. Klaasen',
      'D. Miller',
      'T. Stubbs',
      'M. Jansen',
      'K. Maharaj',
      'K. Rabada',
      'A. Nortje',
      'T. Shamsi'
    ],
    bowlers: ['K. Rabada', 'A. Nortje', 'M. Jansen', 'K. Maharaj', 'T. Shamsi', 'A. Markram']
  },
  'New Zealand': {
    short: 'NZ',
    batters: [
      'F. Allen',
      'D. Conway',
      'K. Williamson',
      'D. Mitchell',
      'G. Phillips',
      'M. Chapman',
      'M. Santner',
      'T. Southee',
      'L. Ferguson',
      'M. Henry',
      'T. Boult'
    ],
    bowlers: ['T. Boult', 'L. Ferguson', 'M. Henry', 'T. Southee', 'M. Santner', 'G. Phillips']
  },
  Pakistan: {
    short: 'PAK',
    batters: [
      'M. Rizwan',
      'B. Azam',
      'F. Zaman',
      'S. Ayub',
      'I. Ahmed',
      'S. Khan',
      'I. Wasim',
      'S. Afridi',
      'N. Shah',
      'H. Rauf',
      'M. Amir'
    ],
    bowlers: ['S. Afridi', 'N. Shah', 'H. Rauf', 'M. Amir', 'S. Khan', 'I. Wasim']
  }
};

function getRosterForTeam(teamName) {
  if (TEAM_ROSTERS[teamName]) return TEAM_ROSTERS[teamName];
  return {
    short: teamName.slice(0, 3).toUpperCase(),
    batters: Array.from({ length: 11 }, (_, i) => `${teamName} Batter ${i + 1}`),
    bowlers: Array.from({ length: 5 }, (_, i) => `${teamName} Bowler ${i + 1}`)
  };
}

function chooseWeightedOutcome() {
  const r = Math.random();
  if (r < 0.28) return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.62) return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.74) return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.77) return { runsOffBat: 3, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.87) return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.92) return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, isWicket: false };
  if (r < 0.95) return { runsOffBat: 0, extras: 1, extraType: 'WD', isLegal: false, isWicket: false };
  if (r < 0.965) return { runsOffBat: 1, extras: 1, extraType: 'NB', isLegal: false, isWicket: false };
  const wicketTypes = ['caught', 'bowled', 'lbw', 'caught', 'run out'];
  return {
    runsOffBat: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    isWicket: true,
    wicketType: wicketTypes[Math.floor(Math.random() * wicketTypes.length)]
  };
}

function deriveNextPlayers(match, inningsSummary) {
  const battingRoster = getRosterForTeam(match.battingTeam).batters;
  const bowlingRoster = getRosterForTeam(match.bowlingTeam).bowlers;

  const activeBatters = inningsSummary.battingStats.filter((b) => !b.out).map((b) => b.name);
  const dismissedCount = inningsSummary.wickets;

  let striker = activeBatters[0] || battingRoster[0];
  let nonStriker = activeBatters[1] || battingRoster[Math.min(1, battingRoster.length - 1)];

  if (inningsSummary.battingStats.length === 0) {
    striker = battingRoster[0];
    nonStriker = battingRoster[1];
  } else {
    // Ensure two distinct active batters when wickets < 10
    const usedNames = new Set(inningsSummary.battingStats.map((b) => b.name));
    const nextFresh = battingRoster.find((name) => !usedNames.has(name)) || battingRoster[Math.min(dismissedCount + 1, 10)];

    if (activeBatters.length === 1) {
      striker = activeBatters[0];
      nonStriker = nextFresh;
    } else if (activeBatters.length === 0) {
      striker = nextFresh;
      nonStriker = battingRoster.find((name) => name !== striker && !usedNames.has(name)) || battingRoster[1];
    } else {
      const last = inningsSummary.latestBall;
      if (last) {
        if (last.isWicket) {
          const survivor = last.dismissedPlayer === last.striker ? last.nonStriker : last.striker;
          striker = nextFresh;
          nonStriker = survivor;
        } else {
          // Rotate strike on odd runs, and rotate at end of over
          const oddRuns = last.runsOffBat % 2 === 1;
          const overEnded = last.isLegal && last.ballInOver === 6;
          const swap = oddRuns !== overEnded; // XOR
          striker = swap ? last.nonStriker : last.striker;
          nonStriker = swap ? last.striker : last.nonStriker;
        }
      }
    }
  }

  const completedOvers = Math.floor(inningsSummary.legalBalls / 6);
  const bowler = bowlingRoster[completedOvers % bowlingRoster.length];

  return { striker, nonStriker, bowler };
}

/**
 * Scores all unscored predictions for a finished over inside a DB transaction.
 */
async function scoreCompletedOver(tx, matchId, cycle, innings, over, overTotalRuns) {
  const actualBucket = getBucketForRuns(overTotalRuns);
  const unscored = await tx.prediction.findMany({
    where: {
      matchId,
      cycle,
      innings,
      over,
      scoredAt: null
    }
  });

  if (unscored.length === 0) return [];

  const now = new Date();
  const scoredResults = [];
  for (const pred of unscored) {
    const points = scorePredictionBucket(pred.bucket, actualBucket);
    const updated = await tx.prediction.updateMany({
      where: {
        id: pred.id,
        scoredAt: null
      },
      data: {
        points,
        actualRuns: overTotalRuns,
        actualBucket,
        scoredAt: now
      }
    });
    if (updated.count > 0) {
      scoredResults.push({ ...pred, points, actualRuns: overTotalRuns, actualBucket, scoredAt: now });
    }
  }
  return scoredResults;
}

/**
 * Generates and persists the next delivery for a match atomically,
 * updates match state/innings/cycle, scores completed overs, broadcasts over WS,
 * and triggers asynchronous AI commentary.
 */
export async function recordNextDelivery(matchId, customOutcome = null) {
  const result = await prisma.$transaction(async (tx) => {
    const match = await tx.match.findUnique({ where: { id: matchId } });
    if (!match) {
      const err = new Error('Match not found');
      err.statusCode = 404;
      throw err;
    }

    // If demo match is completed, loop smoothly to a fresh match cycle while keeping seq monotonic
    if (match.status === 'COMPLETED') {
      if (!match.isDemo) {
        const err = new Error('Match is already completed');
        err.statusCode = 409;
        throw err;
      }
      const nextCycle = match.currentCycle + 1;
      await tx.match.update({
        where: { id: match.id },
        data: {
          currentCycle: nextCycle,
          currentInnings: 1,
          status: 'LIVE',
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          targetRuns: null,
          winner: null,
          resultSummary: null
        }
      });
      // Re-fetch updated match and continue to generate ball 1 of new cycle
      match.currentCycle = nextCycle;
      match.currentInnings = 1;
      match.status = 'LIVE';
      match.battingTeam = match.teamA;
      match.bowlingTeam = match.teamB;
      match.targetRuns = null;
      match.winner = null;
      match.resultSummary = null;
    }

    const cycleBalls = await tx.ball.findMany({
      where: { matchId: match.id, cycle: match.currentCycle },
      orderBy: { seq: 'asc' }
    });

    const activeInnings = match.currentInnings === 2 ? 2 : 1;
    const innings1Balls = cycleBalls.filter((b) => b.innings === 1);
    const innings2Balls = cycleBalls.filter((b) => b.innings === 2);
    const activeBalls = activeInnings === 2 ? innings2Balls : innings1Balls;
    const inningsSummary = summarizeInnings(activeBalls, match.oversLimit);

    // Determine over and ballInOver
    const currentOver = Math.min(match.oversLimit, Math.floor(inningsSummary.legalBalls / 6) + 1);
    const legalInCurrentOver = inningsSummary.legalBalls % 6;

    const outcome = customOutcome
      ? {
          runsOffBat: Number(customOutcome.runsOffBat ?? 0),
          extras: Number(customOutcome.extras ?? 0),
          extraType: customOutcome.extraType || null,
          isLegal:
            customOutcome.isLegal !== undefined
              ? Boolean(customOutcome.isLegal)
              : !['WD', 'NB'].includes(customOutcome.extraType),
          isWicket: Boolean(customOutcome.isWicket),
          wicketType: customOutcome.isWicket ? customOutcome.wicketType || 'caught' : null
        }
      : chooseWeightedOutcome();

    // Normalize extras for WD / NB if caller omitted extras
    if (outcome.extraType === 'WD' && outcome.extras < 1) outcome.extras = 1;
    if (outcome.extraType === 'NB' && outcome.extras < 1) outcome.extras = 1;
    const totalRuns = outcome.runsOffBat + outcome.extras;
    const nextBallInOver = outcome.isLegal ? legalInCurrentOver + 1 : legalInCurrentOver;

    const { striker, nonStriker, bowler } = deriveNextPlayers(match, inningsSummary);
    const dismissedPlayer = outcome.isWicket ? striker : null;

    // Atomically increment lastSeq on Match
    const updatedMatchCounter = await tx.match.update({
      where: { id: match.id },
      data: { lastSeq: { increment: 1 } }
    });
    const seq = updatedMatchCounter.lastSeq;

    const createdBall = await tx.ball.create({
      data: {
        matchId: match.id,
        seq,
        cycle: match.currentCycle,
        innings: activeInnings,
        over: currentOver,
        ballInOver: nextBallInOver,
        striker,
        nonStriker,
        bowler,
        runsOffBat: outcome.runsOffBat,
        extras: outcome.extras,
        extraType: outcome.extraType,
        totalRuns,
        isLegal: outcome.isLegal,
        isWicket: outcome.isWicket,
        wicketType: outcome.wicketType || null,
        dismissedPlayer
      }
    });

    const updatedCycleBalls = [...cycleBalls, createdBall];
    const updatedActiveBalls = [...activeBalls, createdBall];
    const updatedInningsSummary = summarizeInnings(updatedActiveBalls, match.oversLimit);

    const overFinished =
      (outcome.isLegal && nextBallInOver === 6) ||
      updatedInningsSummary.isAllOut ||
      (activeInnings === 2 &&
        match.targetRuns !== null &&
        updatedInningsSummary.runs >= match.targetRuns);

    let scoredPredictions = [];
    if (overFinished) {
      const overRuns = updatedInningsSummary.overRuns[currentOver] || 0;
      scoredPredictions = await scoreCompletedOver(
        tx,
        match.id,
        match.currentCycle,
        activeInnings,
        currentOver,
        overRuns
      );
    }

    // Check innings / match transitions
    let matchPatch = {};
    if (match.status === 'UPCOMING') {
      matchPatch.status = 'LIVE';
    }
    if (activeInnings === 1 && (updatedInningsSummary.isAllOut || updatedInningsSummary.isOversFinished)) {
      matchPatch = {
        currentInnings: 2,
        battingTeam: match.teamB,
        bowlingTeam: match.teamA,
        targetRuns: updatedInningsSummary.runs + 1,
        status: 'LIVE'
      };
    } else if (activeInnings === 2) {
      const target = match.targetRuns || summarizeInnings(innings1Balls, match.oversLimit).runs + 1;
      if (updatedInningsSummary.runs >= target) {
        const wicketsLeft = Math.max(0, 10 - updatedInningsSummary.wickets);
        matchPatch = {
          status: 'COMPLETED',
          winner: match.teamB,
          resultSummary: `${match.teamB} won by ${wicketsLeft} wicket${wicketsLeft === 1 ? '' : 's'}`
        };
      } else if (updatedInningsSummary.isAllOut || updatedInningsSummary.isOversFinished) {
        if (updatedInningsSummary.runs === target - 1) {
          matchPatch = {
            status: 'COMPLETED',
            winner: 'Tie',
            resultSummary: 'Match tied!'
          };
        } else {
          const margin = target - 1 - updatedInningsSummary.runs;
          matchPatch = {
            status: 'COMPLETED',
            winner: match.teamA,
            resultSummary: `${match.teamA} won by ${margin} run${margin === 1 ? '' : 's'}`
          };
        }
      }
    }

    const finalMatch =
      Object.keys(matchPatch).length > 0
        ? await tx.match.update({ where: { id: match.id }, data: matchPatch })
        : updatedMatchCounter;

    const scoreboard = computeScoreboard(finalMatch, updatedCycleBalls);
    return {
      match: finalMatch,
      ball: createdBall,
      scoreboard,
      scoredPredictions
    };
  });

  // Immediately broadcast ball over WS (<1s) without waiting for AI
  wsHub.broadcastBall(matchId, result.ball, result.scoreboard);

  if (result.scoredPredictions.length > 0) {
    const leaderboard = await getMatchLeaderboard(matchId);
    wsHub.broadcastEvent(matchId, {
      type: 'leaderboard',
      leaderboard
    });
  }

  // Generate commentary asynchronously so live feed never blocks
  void generateBallCommentary(result.ball)
    .then(async ({ commentary, source }) => {
      const updatedBall = await prisma.ball.update({
        where: { id: result.ball.id },
        data: { commentary, commentarySource: source }
      });
      wsHub.broadcastEvent(matchId, {
        type: 'commentary',
        seq: updatedBall.seq,
        ballId: updatedBall.id,
        commentary,
        commentarySource: source
      });
    })
    .catch(() => {
      // Non-fatal async commentary error
    });

  return result;
}

export async function getMatchLeaderboard(matchId) {
  const rows = await prisma.prediction.groupBy({
    by: ['userId'],
    where: {
      matchId,
      scoredAt: { not: null }
    },
    _sum: { points: true },
    _count: { id: true },
    orderBy: { _sum: { points: 'desc' } }
  });

  if (rows.length === 0) return [];

  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.userId) } },
    select: { id: true, name: true, role: true }
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  const exactCounts = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { matchId, points: 10 },
    _count: { id: true }
  });
  const exactMap = new Map(exactCounts.map((e) => [e.userId, e._count.id]));

  const adjacentCounts = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { matchId, points: 3 },
    _count: { id: true }
  });
  const adjacentMap = new Map(adjacentCounts.map((a) => [a.userId, a._count.id]));

  return rows
    .map((r) => {
      const u = userMap.get(r.userId);
      return {
        userId: r.userId,
        name: u?.name || 'Fan',
        totalPoints: r._sum.points || 0,
        predictionsScored: r._count.id,
        exactHits: exactMap.get(r.userId) || 0,
        adjacentHits: adjacentMap.get(r.userId) || 0
      };
    })
    .sort((a, b) => b.totalPoints - a.totalPoints || b.exactHits - a.exactHits);
}
