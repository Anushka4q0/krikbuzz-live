import { config } from '../config.js';
import { formatOvers } from './cricket.js';

const ABUSIVE_PATTERNS = [
  /\b(fuck|fucking|fucked|shit|shitty|bitch|asshole|bastard|dick|cunt|whore|slut|motherfucker)\b/i,
  /\b(idiot|moron|stupid|dumbass|loser|scum|trash|pathetic|shut\s+up)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|die\s+in|i\s+will\s+kill)\b/i,
  /\b(nigger|nigga|faggot|retard|retarded|chink|spic|kike)\b/i
];

async function callGemini(prompt, { maxOutputTokens = 160, temperature = 0.2 } = {}) {
  if (!config.geminiApiKey) {
    return null;
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    config.geminiModel
  )}:generateContent?key=${encodeURIComponent(config.geminiApiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.aiTimeoutMs);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature,
          maxOutputTokens
        }
      })
    });

    if (!response.ok) {
      throw new Error(`Gemini API HTTP ${response.status}`);
    }

    const json = await response.json();
    const text = json?.candidates?.[0]?.content?.parts
      ?.map((p) => p.text || '')
      .join(' ')
      .trim();

    return text || null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Deterministic ball commentary built strictly from that ball's stored fields.
 */
export function buildDeterministicBallCommentary(ball) {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  const bowler = ball.bowler;
  const striker = ball.striker;

  if (ball.isWicket) {
    const how = ball.wicketType || 'out';
    const who = ball.dismissedPlayer || striker;
    if (how === 'run out') {
      return `${overLabel}: WICKET! ${who} is run out off ${bowler}'s delivery (${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'}).`;
    }
    return `${overLabel}: WICKET! ${bowler} gets ${who} ${how}!`;
  }

  if (ball.extraType === 'WD') {
    return `${overLabel}: Wide called against ${bowler} to ${striker}, ${ball.extras} extra run${ball.extras === 1 ? '' : 's'} added.`;
  }

  if (ball.extraType === 'NB') {
    if (ball.runsOffBat > 0) {
      return `${overLabel}: No-ball from ${bowler}! ${striker} scores ${ball.runsOffBat} off the bat (${ball.totalRuns} total runs).`;
    }
    return `${overLabel}: No-ball bowled by ${bowler} to ${striker}, ${ball.extras} extra run.`;
  }

  if (ball.extraType === 'B' || ball.extraType === 'LB') {
    const label = ball.extraType === 'B' ? 'byes' : 'leg-byes';
    return `${overLabel}: ${bowler} to ${striker}, ${ball.extras} ${label} taken.`;
  }

  if (ball.runsOffBat === 6) {
    return `${overLabel}: SIX! ${striker} launches ${bowler} cleanly for 6 runs!`;
  }
  if (ball.runsOffBat === 4) {
    return `${overLabel}: FOUR! ${striker} finds the boundary off ${bowler} for 4 runs.`;
  }
  if (ball.runsOffBat === 0) {
    return `${overLabel}: Dot ball — ${bowler} keeps ${striker} quiet with 0 runs.`;
  }
  return `${overLabel}: ${striker} takes ${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} off ${bowler}.`;
}

/**
 * Generates one short commentary line for a single ball using ONLY its stored fields.
 * Never throws; always falls back deterministically.
 */
export async function generateBallCommentary(ball) {
  const fallback = buildDeterministicBallCommentary(ball);
  if (!config.geminiApiKey) {
    return { commentary: fallback, source: 'fallback' };
  }

  const factPayload = {
    innings: ball.innings,
    overDisplay: `${ball.over - 1}.${ball.ballInOver}`,
    striker: ball.striker,
    nonStriker: ball.nonStriker,
    bowler: ball.bowler,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isLegal: ball.isLegal,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer
  };

  const prompt = [
    'You are a concise cricket commentator.',
    'Write ONE short commentary sentence (max 22 words) describing ONLY the single delivery in the JSON below.',
    'STRICT RULES:',
    '- Use ONLY facts present in the JSON.',
    '- NEVER invent cumulative player scores, strike rates, match totals, wickets fallen, pitch conditions, or external context.',
    '- Output plain text only.',
    `BALL_JSON: ${JSON.stringify(factPayload)}`
  ].join('\n');

  try {
    const aiText = await callGemini(prompt, { maxOutputTokens: 70, temperature: 0.3 });
    if (aiText && aiText.length >= 8 && aiText.length <= 220) {
      return { commentary: aiText.replace(/\s+/g, ' ').trim(), source: 'gemini' };
    }
  } catch {
    // Fall back deterministically on timeout or provider error
  }

  return { commentary: fallback, source: 'fallback' };
}

/**
 * Moderates a fan chat message. Uses deterministic abuse filter + optional Gemini check.
 */
export async function moderateChatMessage(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed) {
    return { allowed: false, reason: 'Message cannot be empty.' };
  }

  for (const pattern of ABUSIVE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        allowed: false,
        reason: 'Message blocked by moderation: abusive or disrespectful language is not permitted.'
      };
    }
  }

  // Excessive shouting/spam links check
  if (/(https?:\/\/\S+){2,}/i.test(trimmed)) {
    return {
      allowed: false,
      reason: 'Message blocked by moderation: spam links are not allowed.'
    };
  }

  if (!config.geminiApiKey) {
    return { allowed: true };
  }

  const prompt = [
    'You are a strict live sports chat moderator.',
    'Classify the following fan chat message as ALLOW or BLOCK.',
    'Block harassment, hate speech, slurs, profanity, threats, personal attacks, or spam.',
    'Allow normal sports excitement, cheering, team banter, and cricket commentary.',
    'Reply ONLY with JSON: {"decision":"ALLOW"|"BLOCK","reason":"short reason"}',
    `MESSAGE: ${JSON.stringify(trimmed)}`
  ].join('\n');

  try {
    const raw = await callGemini(prompt, { maxOutputTokens: 60, temperature: 0 });
    if (raw) {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (parsed.decision === 'BLOCK') {
          return {
            allowed: false,
            reason: parsed.reason || 'Message blocked by AI moderation.'
          };
        }
      }
    }
  } catch {
    // Deterministic check already passed; do not break chat if Gemini times out
  }

  return { allowed: true };
}

/**
 * Builds a strictly grounded data summary from stored match + scoreboard data.
 */
export function buildGroundedMatchFacts(match, scoreboard) {
  const activeInnings =
    scoreboard.currentInnings === 2 ? scoreboard.innings2 : scoreboard.innings1;

  const allBatters = [
    ...scoreboard.innings1.battingStats.map((b) => ({ ...b, innings: 1, team: match.teamA })),
    ...scoreboard.innings2.battingStats.map((b) => ({ ...b, innings: 2, team: match.teamB }))
  ];
  const allBowlers = [
    ...scoreboard.innings1.bowlingStats.map((b) => ({ ...b, innings: 1, team: match.teamB })),
    ...scoreboard.innings2.bowlingStats.map((b) => ({ ...b, innings: 2, team: match.teamA }))
  ];

  const sortedBatters = [...activeInnings.battingStats].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const overallTopBatters = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const sortedBowlers = [...allBowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  );

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    format: match.format,
    oversLimit: match.oversLimit,
    status: scoreboard.status,
    currentInnings: scoreboard.currentInnings,
    battingTeam: scoreboard.battingTeam,
    bowlingTeam: scoreboard.bowlingTeam,
    currentScore: `${scoreboard.runs}/${scoreboard.wickets}`,
    runs: scoreboard.runs,
    wicketsFallenInCurrentInnings: scoreboard.wickets,
    totalWicketsFallenInMatch: scoreboard.innings1.wickets + scoreboard.innings2.wickets,
    overs: scoreboard.overs,
    legalBalls: scoreboard.legalBalls,
    runRate: scoreboard.runRate,
    targetRuns: scoreboard.targetRuns,
    runsNeeded: scoreboard.runsNeeded,
    ballsRemaining: scoreboard.ballsRemaining,
    requiredRunRate: scoreboard.requiredRunRate,
    resultSummary: scoreboard.resultSummary,
    currentInningsTopScorer: sortedBatters[0] || null,
    matchTopScorer: overallTopBatters[0] || null,
    topBowler: sortedBowlers[0] || null,
    currentBatters: scoreboard.currentBatters,
    currentBowler: scoreboard.currentBowler,
    innings1Summary: {
      team: match.teamA,
      runs: scoreboard.innings1.runs,
      wickets: scoreboard.innings1.wickets,
      overs: scoreboard.innings1.overs,
      runRate: scoreboard.innings1.runRate,
      extras: scoreboard.innings1.extras,
      battingStats: scoreboard.innings1.battingStats,
      bowlingStats: scoreboard.innings1.bowlingStats
    },
    innings2Summary: {
      team: match.teamB,
      runs: scoreboard.innings2.runs,
      wickets: scoreboard.innings2.wickets,
      overs: scoreboard.innings2.overs,
      runRate: scoreboard.innings2.runRate,
      extras: scoreboard.innings2.extras,
      battingStats: scoreboard.innings2.battingStats,
      bowlingStats: scoreboard.innings2.bowlingStats
    },
    lastBall: scoreboard.recentBalls?.[0]
      ? {
          seq: scoreboard.recentBalls[0].seq,
          innings: scoreboard.recentBalls[0].innings,
          over: formatOvers(
            (scoreboard.recentBalls[0].over - 1) * 6 + scoreboard.recentBalls[0].ballInOver
          ),
          striker: scoreboard.recentBalls[0].striker,
          bowler: scoreboard.recentBalls[0].bowler,
          totalRuns: scoreboard.recentBalls[0].totalRuns,
          isWicket: scoreboard.recentBalls[0].isWicket,
          wicketType: scoreboard.recentBalls[0].wicketType
        }
      : null
  };
}

export function answerMatchQuestionDeterministic(question, facts) {
  const q = String(question || '').toLowerCase().trim();
  const unavailableMsg =
    'The available match data cannot answer that question. I can only answer using stored ball-by-ball statistics (score, overs, run rate, batters, bowlers, wickets, and targets).';

  if (!q) return unavailableMsg;

  if (facts.legalBalls === 0 && facts.innings1Summary.legalBalls === 0 && !facts.lastBall) {
    if (/(score|top|scorer|wicket|over|run rate|bowler|batter|target)/.test(q)) {
      return `No deliveries have been bowled yet in ${facts.title}. The current score is 0/0 (0.0 overs).`;
    }
  }

  // Explicitly refuse out-of-scope external/unrecorded facts
  if (
    /(weather|rain|forecast|temperature|pitch report|umpire|crowd|attendance|ticket|salary|age|birthday|wife|coach|captain history|world cup|ipl|next match|tomorrow|yesterday|prediction|who will win)/.test(
      q
    )
  ) {
    return unavailableMsg;
  }

  if (/(top\s*scorer|most\s*runs|leading\s*scorer|highest\s*score|who\s*scored\s*most)/.test(q)) {
    const top = facts.matchTopScorer;
    if (!top) return 'No batting data is recorded yet for this match.';
    return `The top scorer in the match is ${top.name} (${top.team}) with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).`;
  }

  if (/(top\s*bowler|best\s*bowler|most\s*wickets|leading\s*wicket)/.test(q)) {
    const topBowler = facts.topBowler;
    if (!topBowler) return 'No bowling data is recorded yet for this match.';
    return `The leading bowler is ${topBowler.name} with ${topBowler.wickets} wicket${topBowler.wickets === 1 ? '' : 's'} for ${topBowler.runsConceded} runs in ${topBowler.overs} overs (economy ${topBowler.economy}).`;
  }

  if (/(how\s*many\s*wickets|wickets\s*fallen|wickets\s*lost|wickets)/.test(q)) {
    if (facts.currentInnings === 2) {
      return `${facts.battingTeam} has lost ${facts.wicketsFallenInCurrentInnings} wicket${
        facts.wicketsFallenInCurrentInnings === 1 ? '' : 's'
      } in the 2nd innings (${facts.innings1Summary.team} lost ${facts.innings1Summary.wickets} in the 1st innings; ${facts.totalWicketsFallenInMatch} total wickets in the match).`;
    }
    return `${facts.wicketsFallenInCurrentInnings} wicket${
      facts.wicketsFallenInCurrentInnings === 1 ? '' : 's'
    } ${facts.wicketsFallenInCurrentInnings === 1 ? 'has' : 'have'} fallen so far (${facts.battingTeam} is ${facts.currentScore} in ${facts.overs} overs).`;
  }

  if (/(target|need|chase|required\s*run\s*rate|rrr)/.test(q)) {
    if (facts.targetRuns === null) {
      return `The 1st innings is still in progress (${facts.battingTeam} ${facts.currentScore} in ${facts.overs} overs), so no target has been set yet.`;
    }
    return `The target is ${facts.targetRuns}. ${facts.battingTeam} needs ${facts.runsNeeded} more run${
      facts.runsNeeded === 1 ? '' : 's'
    } from ${facts.ballsRemaining} legal balls (required run rate ${facts.requiredRunRate}).`;
  }

  if (/(run\s*rate|crr|economy)/.test(q)) {
    return `${facts.battingTeam}'s current run rate is ${facts.runRate} (${facts.currentScore} in ${facts.overs} overs).`;
  }

  if (/(who\s*is\s*batting|current\s*batter|batsman|batters|crease|striker)/.test(q)) {
    if (!facts.currentBatters.length) return 'No batters are currently recorded at the crease.';
    const list = facts.currentBatters.map((b) => `${b.name} ${b.runs}*(${b.balls})`).join(' and ');
    return `Currently at the crease for ${facts.battingTeam}: ${list}.`;
  }

  if (/(who\s*is\s*bowling|current\s*bowler|bowler)/.test(q)) {
    if (!facts.currentBowler) return 'No current bowler is recorded yet.';
    const bw = facts.currentBowler;
    return `Current bowler: ${bw.name} (${bw.overs} overs, ${bw.runsConceded} runs, ${bw.wickets} wickets, economy ${bw.economy}).`;
  }

  if (/(last\s*ball|recent\s*ball|previous\s*ball)/.test(q)) {
    if (!facts.lastBall) return 'No deliveries have been bowled yet.';
    const lb = facts.lastBall;
    return `Last ball (${lb.over} ov): ${lb.bowler} to ${lb.striker}, ${lb.totalRuns} run${
      lb.totalRuns === 1 ? '' : 's'
    }${lb.isWicket ? ` and WICKET (${lb.wicketType || 'out'})` : ''}.`;
  }

  if (/(current\s*score|score|overs|status|summary|how\s*is\s*the\s*match|who\s*is\s*winning)/.test(q)) {
    const chasePart =
      facts.targetRuns !== null
        ? ` Chasing ${facts.targetRuns}, needing ${facts.runsNeeded} off ${facts.ballsRemaining} balls.`
        : '';
    return `${facts.title}: ${facts.battingTeam} is ${facts.currentScore} in ${facts.overs} overs (CRR ${facts.runRate}).${chasePart}`;
  }

  // Check if question mentions a specific batter or bowler name
  const allPlayers = [
    ...facts.innings1Summary.battingStats,
    ...facts.innings2Summary.battingStats
  ];
  const matchedBatter = allPlayers.find((p) => q.includes(p.name.toLowerCase()));
  if (matchedBatter) {
    return `${matchedBatter.name} has scored ${matchedBatter.runs} runs off ${matchedBatter.balls} balls (${matchedBatter.fours} fours, ${matchedBatter.sixes} sixes, SR ${matchedBatter.strikeRate})${
      matchedBatter.out ? `, dismissed (${matchedBatter.dismissal})` : ', not out'
    }.`;
  }

  const allBowlers = [
    ...facts.innings1Summary.bowlingStats,
    ...facts.innings2Summary.bowlingStats
  ];
  const matchedBowler = allBowlers.find((b) => q.includes(b.name.toLowerCase()));
  if (matchedBowler) {
    return `${matchedBowler.name} has bowled ${matchedBowler.overs} overs, conceding ${matchedBowler.runsConceded} runs for ${matchedBowler.wickets} wicket${
      matchedBowler.wickets === 1 ? '' : 's'
    } (economy ${matchedBowler.economy}).`;
  }

  return unavailableMsg;
}

/**
 * Answers a user's question strictly from stored match data.
 */
export async function answerMatchQuestion(question, match, scoreboard) {
  const facts = buildGroundedMatchFacts(match, scoreboard);
  const deterministic = answerMatchQuestionDeterministic(question, facts);

  if (!config.geminiApiKey) {
    return { answer: deterministic, source: 'fallback' };
  }

  const prompt = [
    'You are the Krikbuzz Live match data assistant.',
    'Answer the user question using ONLY the stored JSON match facts below.',
    'STRICT RULES:',
    '- NEVER invent statistics, players, scores, weather, umpires, predictions, or external facts.',
    '- If the JSON match facts cannot answer the question, respond EXACTLY with: "The available match data cannot answer that question."',
    '- Keep the answer concise (1-3 sentences) and factual.',
    `MATCH_FACTS_JSON: ${JSON.stringify(facts)}`,
    `QUESTION: ${JSON.stringify(String(question || '').trim())}`
  ].join('\n');

  try {
    const aiText = await callGemini(prompt, { maxOutputTokens: 160, temperature: 0.1 });
    if (aiText) {
      return { answer: aiText, source: 'gemini' };
    }
  } catch {
    // Fall back deterministically on timeout or provider error
  }

  return { answer: deterministic, source: 'fallback' };
}

/**
 * Generates a data-grounded match summary with 3 concise highlights from stored stats only.
 */
export function generateMatchSummaryDeterministic(facts) {
  if (facts.legalBalls === 0 && facts.innings1Summary.legalBalls === 0 && !facts.lastBall) {
    return {
      headline: `${facts.title} — Match yet to begin`,
      highlights: [
        `Fixture scheduled at ${facts.venue} (${facts.format}, ${facts.oversLimit} overs per side).`,
        `${facts.battingTeam} and ${facts.bowlingTeam} are ready for the first delivery.`,
        `Score stands at 0/0 (0.0 overs) with no ball events recorded yet.`
      ],
      source: 'fallback'
    };
  }

  const chaseText =
    facts.resultSummary ||
    (facts.targetRuns !== null
      ? `Chasing ${facts.targetRuns}, needing ${facts.runsNeeded} runs off ${facts.ballsRemaining} balls.`
      : `Current run rate is ${facts.runRate}.`);

  const headline = `${facts.battingTeam} ${facts.currentScore} (${facts.overs} ov) — ${chaseText}`;

  const h1 = `${facts.battingTeam} stands at ${facts.currentScore} in ${facts.overs} overs (CRR ${facts.runRate})${
    facts.innings2Summary.legalBalls > 0 || facts.currentInnings === 2
      ? ` after ${facts.innings1Summary.team} posted ${facts.innings1Summary.runs}/${facts.innings1Summary.wickets} (${facts.innings1Summary.overs} ov).`
      : '.'
  }`;

  const top = facts.matchTopScorer;
  const h2 = top
    ? `Top batter: ${top.name} (${top.team}) with ${top.runs} runs off ${top.balls} balls (${top.fours}x4, ${top.sixes}x6, SR ${top.strikeRate}).`
    : 'No batter statistics recorded yet.';

  const bw = facts.topBowler;
  const h3 = bw
    ? `Leading bowler: ${bw.name} with ${bw.wickets}/${bw.runsConceded} in ${bw.overs} overs (economy ${bw.economy}).`
    : 'No bowler statistics recorded yet.';

  return {
    headline,
    highlights: [h1, h2, h3],
    source: 'fallback'
  };
}

export async function generateMatchSummary(match, scoreboard) {
  const facts = buildGroundedMatchFacts(match, scoreboard);
  const fallback = generateMatchSummaryDeterministic(facts);

  if (!config.geminiApiKey || (facts.legalBalls === 0 && facts.innings1Summary.legalBalls === 0)) {
    return fallback;
  }

  const prompt = [
    'You are a cricket broadcast summarizer.',
    'Generate a grounded match summary using ONLY the stored JSON match facts below.',
    'STRICT RULES:',
    '- NEVER invent statistics, players, scores, or external events.',
    '- Return valid JSON ONLY with shape: {"headline":"...","highlights":["...","...","..."]}.',
    '- Provide EXACTLY 3 concise highlights.',
    `MATCH_FACTS_JSON: ${JSON.stringify(facts)}`
  ].join('\n');

  try {
    const raw = await callGemini(prompt, { maxOutputTokens: 220, temperature: 0.2 });
    if (raw) {
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (
          typeof parsed.headline === 'string' &&
          Array.isArray(parsed.highlights) &&
          parsed.highlights.length === 3 &&
          parsed.highlights.every((h) => typeof h === 'string' && h.trim().length > 0)
        ) {
          return {
            headline: parsed.headline.trim(),
            highlights: parsed.highlights.map((h) => h.trim()),
            source: 'gemini'
          };
        }
      }
    }
  } catch {
    // Fall back deterministically on timeout or provider error
  }

  return fallback;
}
