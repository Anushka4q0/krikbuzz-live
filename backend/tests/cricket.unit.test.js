import { describe, it, expect } from 'vitest';
import {
  formatOvers,
  calculateRunRate,
  getBucketForRuns,
  scorePredictionBucket,
  summarizeInnings,
  computeScoreboard
} from '../src/lib/cricket.js';
import {
  buildDeterministicBallCommentary,
  answerMatchQuestionDeterministic,
  buildGroundedMatchFacts,
  generateMatchSummaryDeterministic
} from '../src/lib/aiAdapter.js';
import { isOriginAllowed } from '../src/lib/cors.js';

describe('Cricket Scoring Engine', () => {
  it('formats overs accurately from legal ball counts', () => {
    expect(formatOvers(0)).toBe('0.0');
    expect(formatOvers(1)).toBe('0.1');
    expect(formatOvers(6)).toBe('1.0');
    expect(formatOvers(33)).toBe('5.3');
    expect(formatOvers(120)).toBe('20.0');
  });

  it('calculates run rate correctly', () => {
    expect(calculateRunRate(0, 0)).toBe(0);
    expect(calculateRunRate(45, 30)).toBe(9);
    expect(calculateRunRate(50, 33)).toBe(9.09);
  });

  it('maps runs to buckets and scores predictions accurately', () => {
    expect(getBucketForRuns(0)).toBe('0-5');
    expect(getBucketForRuns(5)).toBe('0-5');
    expect(getBucketForRuns(6)).toBe('6-10');
    expect(getBucketForRuns(10)).toBe('6-10');
    expect(getBucketForRuns(11)).toBe('11+');

    expect(scorePredictionBucket('6-10', '6-10')).toBe(10);
    expect(scorePredictionBucket('0-5', '6-10')).toBe(3);
    expect(scorePredictionBucket('6-10', '11+')).toBe(3);
    expect(scorePredictionBucket('0-5', '11+')).toBe(0);
  });

  it('handles legal and illegal deliveries when summarizing innings', () => {
    const balls = [
      {
        seq: 1,
        cycle: 1,
        innings: 1,
        over: 1,
        ballInOver: 1,
        striker: 'R. Sharma',
        nonStriker: 'Y. Jaiswal',
        bowler: 'M. Starc',
        runsOffBat: 4,
        extras: 0,
        extraType: null,
        totalRuns: 4,
        isLegal: true,
        isWicket: false
      },
      {
        seq: 2,
        cycle: 1,
        innings: 1,
        over: 1,
        ballInOver: 1,
        striker: 'R. Sharma',
        nonStriker: 'Y. Jaiswal',
        bowler: 'M. Starc',
        runsOffBat: 0,
        extras: 1,
        extraType: 'WD',
        totalRuns: 1,
        isLegal: false,
        isWicket: false
      },
      {
        seq: 3,
        cycle: 1,
        innings: 1,
        over: 1,
        ballInOver: 2,
        striker: 'R. Sharma',
        nonStriker: 'Y. Jaiswal',
        bowler: 'M. Starc',
        runsOffBat: 0,
        extras: 0,
        extraType: null,
        totalRuns: 0,
        isLegal: true,
        isWicket: true,
        wicketType: 'bowled',
        dismissedPlayer: 'R. Sharma'
      }
    ];

    const summary = summarizeInnings(balls, 20);
    expect(summary.runs).toBe(5);
    expect(summary.wickets).toBe(1);
    expect(summary.legalBalls).toBe(2);
    expect(summary.overs).toBe('0.2');
    expect(summary.extrasBreakdown.wides).toBe(1);
    expect(summary.fallOfWickets).toHaveLength(1);
    expect(summary.fallOfWickets[0]).toMatchObject({
      wicketNumber: 1,
      scoreAtFall: 5,
      overs: '0.2',
      player: 'R. Sharma',
      dismissal: 'bowled'
    });
    expect(summary.overSummaries).toHaveLength(1);
    expect(summary.overSummaries[0].runs).toBe(5);

    const rohit = summary.battingStats.find((b) => b.name === 'R. Sharma');
    expect(rohit.runs).toBe(4);
    expect(rohit.balls).toBe(2); // wide does not count as ball faced
    expect(rohit.out).toBe(true);
    expect(rohit.dismissal).toBe('bowled');
  });

  it('produces grounded commentary and refuses unrecorded match questions', () => {
    const ball = {
      seq: 1,
      innings: 1,
      over: 1,
      ballInOver: 4,
      striker: 'V. Kohli',
      nonStriker: 'R. Sharma',
      bowler: 'P. Cummins',
      runsOffBat: 6,
      extras: 0,
      extraType: null,
      totalRuns: 6,
      isLegal: true,
      isWicket: false
    };

    const line = buildDeterministicBallCommentary(ball);
    expect(line).toContain('V. Kohli');
    expect(line).toContain('P. Cummins');
    expect(line).toContain('6');

    const match = {
      id: 'demo',
      title: 'India vs Australia',
      teamA: 'India',
      teamB: 'Australia',
      venue: 'MCG',
      format: 'T20',
      oversLimit: 20,
      status: 'LIVE',
      currentInnings: 1,
      currentCycle: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      lastSeq: 1
    };
    const scoreboard = computeScoreboard(match, [{ ...ball, cycle: 1 }]);
    const facts = buildGroundedMatchFacts(match, scoreboard);

    expect(answerMatchQuestionDeterministic('What is the current score?', facts)).toContain('6/0');
    expect(answerMatchQuestionDeterministic('Who is the top scorer?', facts)).toContain('V. Kohli');
    expect(answerMatchQuestionDeterministic('What is the weather forecast?', facts)).toContain(
      'available match data cannot answer'
    );

    const matchSummary = generateMatchSummaryDeterministic(facts);
    expect(matchSummary.headline).toContain('6/0');
    expect(matchSummary.highlights).toHaveLength(3);
    expect(matchSummary.highlights.join(' ')).toContain('V. Kohli');
  });

  it('normalizes trailing slashes and matches wildcard origins in CORS checks', () => {
    const allowed = ['https://krikbuzz-live-nine-liart.vercel.app/', 'http://localhost:5173'];
    expect(isOriginAllowed('https://krikbuzz-live-nine-liart.vercel.app', allowed)).toBe(true);
    expect(isOriginAllowed('https://krikbuzz-live-nine-liart.vercel.app/', allowed)).toBe(true);
    expect(isOriginAllowed('http://localhost:5173', allowed)).toBe(true);
    expect(isOriginAllowed('https://evil.example.com', allowed)).toBe(false);
    expect(isOriginAllowed('https://preview-123.vercel.app', ['https://*.vercel.app'])).toBe(true);
    expect(isOriginAllowed(undefined, allowed)).toBe(true);
  });
});
