import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAdmin, requireAuth } from '../lib/auth.js';
import { computeScoreboard, PREDICTION_BUCKETS } from '../lib/cricket.js';
import { chatRateLimiter } from '../lib/rateLimit.js';
import { answerMatchQuestion, generateMatchSummary, moderateChatMessage } from '../lib/aiAdapter.js';
import { fetchExternalLiveMatches } from '../lib/cricketDataAdapter.js';
import { getMatchLeaderboard, recordNextDelivery } from '../lib/matchEngine.js';
import { wsHub } from '../lib/wsHub.js';

const router = Router();

const predictionSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(1).max(50),
  bucket: z.enum(['0-5', '6-10', '11+'])
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(300, 'Message max length is 300 characters')
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Question is required').max(300)
});

const simulateSchema = z
  .object({
    action: z.enum(['next_ball', 'custom_ball', 'toggle_auto', 'reset_demo']).optional(),
    autoPlay: z.boolean().optional(),
    runsOffBat: z.number().int().min(0).max(6).optional(),
    extras: z.number().int().min(0).max(6).optional(),
    extraType: z.enum(['WD', 'NB', 'B', 'LB']).nullable().optional(),
    isLegal: z.boolean().optional(),
    isWicket: z.boolean().optional(),
    wicketType: z.enum(['caught', 'bowled', 'lbw', 'run out', 'stumped']).nullable().optional()
  })
  .optional();

const createMatchSchema = z.object({
  id: z
    .string()
    .trim()
    .min(3)
    .max(40)
    .regex(/^[a-z0-9-]+$/, 'Match ID may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  title: z.string().trim().min(4).max(120),
  teamA: z.string().trim().min(2).max(50),
  teamAShort: z.string().trim().min(2).max(6).toUpperCase(),
  teamB: z.string().trim().min(2).max(50),
  teamBShort: z.string().trim().min(2).max(6).toUpperCase(),
  venue: z.string().trim().min(2).max(100),
  format: z.enum(['T20', 'ODI', 'T10']).default('T20'),
  oversLimit: z.coerce.number().int().min(1).max(50).default(20)
});

router.get('/', async (_req, res, next) => {
  try {
    const matches = await prisma.match.findMany({
      orderBy: [{ isDemo: 'desc' }, { createdAt: 'asc' }]
    });

    const enriched = await Promise.all(
      matches.map(async (match) => {
        const balls = await prisma.ball.findMany({
          where: { matchId: match.id, cycle: match.currentCycle },
          orderBy: { seq: 'asc' }
        });
        return {
          ...match,
          scoreboard: computeScoreboard(match, balls)
        };
      })
    );

    return res.json({ matches: enriched });
  } catch (err) {
    return next(err);
  }
});

router.get('/external/live', async (_req, res, next) => {
  try {
    const result = await fetchExternalLiveMatches();
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

router.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const parsed = createMatchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid match payload' });
    }

    const d = parsed.data;
    const slug =
      d.id ||
      `${d.teamAShort.toLowerCase()}-${d.teamBShort.toLowerCase()}-${Date.now().toString(36).slice(-4)}`;

    const existing = await prisma.match.findUnique({ where: { id: slug } });
    if (existing) {
      return res.status(409).json({ error: `Match with ID "${slug}" already exists` });
    }

    const created = await prisma.match.create({
      data: {
        id: slug,
        title: d.title,
        teamA: d.teamA,
        teamAShort: d.teamAShort,
        teamB: d.teamB,
        teamBShort: d.teamBShort,
        venue: d.venue,
        format: d.format,
        oversLimit: d.oversLimit,
        status: 'UPCOMING',
        currentInnings: 1,
        currentCycle: 1,
        battingTeam: d.teamA,
        bowlingTeam: d.teamB,
        isDemo: false,
        autoPlay: false
      }
    });

    return res.status(201).json({
      match: created,
      scoreboard: computeScoreboard(created, [])
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/summary', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const balls = await prisma.ball.findMany({
      where: { matchId: match.id, cycle: match.currentCycle },
      orderBy: { seq: 'asc' }
    });
    const scoreboard = computeScoreboard(match, balls);
    const summary = await generateMatchSummary(match, scoreboard);
    return res.json({ summary });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const balls = await prisma.ball.findMany({
      where: { matchId: match.id, cycle: match.currentCycle },
      orderBy: { seq: 'asc' }
    });
    return res.json({
      match,
      scoreboard: computeScoreboard(match, balls)
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/balls', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const rawSince = req.query.since;
    const since = rawSince !== undefined ? Math.max(0, Number.parseInt(String(rawSince), 10) || 0) : 0;

    const balls = await prisma.ball.findMany({
      where: {
        matchId: match.id,
        seq: { gt: since }
      },
      orderBy: { seq: 'asc' }
    });

    return res.json({ balls });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/predictions/me', requireAuth, async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const predictions = await prisma.prediction.findMany({
      where: {
        matchId: match.id,
        userId: req.user.id,
        cycle: match.currentCycle
      },
      orderBy: [{ innings: 'asc' }, { over: 'asc' }]
    });

    return res.json({ predictions });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/predictions', requireAuth, async (req, res, next) => {
  try {
    const parsed = predictionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.issues[0]?.message || `Invalid prediction. Allowed buckets: ${PREDICTION_BUCKETS.join(', ')}`
      });
    }

    const { innings, over, bucket } = parsed.data;
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (match.status === 'COMPLETED') {
      return res.status(409).json({ error: 'Match is already completed' });
    }

    if (over > match.oversLimit) {
      return res.status(400).json({ error: `Over must be between 1 and ${match.oversLimit}` });
    }

    if (innings < match.currentInnings) {
      return res.status(409).json({ error: 'Predictions for a completed innings are locked' });
    }

    // Lock predictions as soon as any ball of (innings, over) has been bowled
    const startedBall = await prisma.ball.findFirst({
      where: {
        matchId: match.id,
        cycle: match.currentCycle,
        innings,
        over
      }
    });

    if (startedBall) {
      return res.status(409).json({
        error: `Predictions for Innings ${innings}, Over ${over} are locked because the over has already started`
      });
    }

    const existing = await prisma.prediction.findUnique({
      where: {
        matchId_userId_cycle_innings_over: {
          matchId: match.id,
          userId: req.user.id,
          cycle: match.currentCycle,
          innings,
          over
        }
      }
    });

    if (existing) {
      return res.status(409).json({
        error: `You have already submitted a prediction for Innings ${innings}, Over ${over}`
      });
    }

    const prediction = await prisma.prediction.create({
      data: {
        matchId: match.id,
        userId: req.user.id,
        cycle: match.currentCycle,
        innings,
        over,
        bucket
      }
    });

    return res.status(201).json({ prediction });
  } catch (err) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: 'Duplicate prediction for this over is not allowed' });
    }
    return next(err);
  }
});

router.get('/:id/leaderboard', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const leaderboard = await getMatchLeaderboard(match.id);
    return res.json({ leaderboard });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/chat', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const messages = await prisma.chatMessage.findMany({
      where: { matchId: match.id },
      orderBy: { createdAt: 'desc' },
      take: 60,
      include: {
        user: { select: { id: true, name: true, role: true } }
      }
    });

    return res.json({ messages: messages.reverse() });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/chat', requireAuth, async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid message' });
    }

    const rate = chatRateLimiter.checkAndConsume(req.user.id);
    if (!rate.allowed) {
      return res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${Math.ceil(
          rate.retryAfterMs / 1000
        )}s.`
      });
    }

    const moderation = await moderateChatMessage(parsed.data.text);
    if (!moderation.allowed) {
      return res.status(422).json({
        error: moderation.reason || 'Message blocked by AI moderation',
        moderated: true
      });
    }

    const saved = await prisma.chatMessage.create({
      data: {
        matchId: match.id,
        userId: req.user.id,
        text: parsed.data.text
      },
      include: {
        user: { select: { id: true, name: true, role: true } }
      }
    });

    wsHub.broadcastEvent(match.id, {
      type: 'chat',
      message: saved
    });

    return res.status(201).json({ message: saved });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/ask', async (req, res, next) => {
  try {
    const match = await prisma.match.findUnique({ where: { id: req.params.id } });
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const parsed = askSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Question is required' });
    }

    const balls = await prisma.ball.findMany({
      where: { matchId: match.id, cycle: match.currentCycle },
      orderBy: { seq: 'asc' }
    });
    const scoreboard = computeScoreboard(match, balls);
    const { answer } = await answerMatchQuestion(parsed.data.question, match, scoreboard);

    return res.json({ answer });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const parsed = simulateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid simulation request' });
    }

    const payload = parsed.data || {};
    const action = payload.action || (payload.runsOffBat !== undefined || payload.extraType !== undefined || payload.isWicket !== undefined ? 'custom_ball' : 'next_ball');

    if (action === 'toggle_auto') {
      const match = await prisma.match.findUnique({ where: { id: req.params.id } });
      if (!match) return res.status(404).json({ error: 'Match not found' });

      const updated = await prisma.match.update({
        where: { id: match.id },
        data: { autoPlay: payload.autoPlay !== undefined ? payload.autoPlay : !match.autoPlay }
      });
      return res.json({ match: updated });
    }

    if (action === 'reset_demo') {
      const match = await prisma.match.findUnique({ where: { id: req.params.id } });
      if (!match) return res.status(404).json({ error: 'Match not found' });

      const updated = await prisma.match.update({
        where: { id: match.id },
        data: {
          currentCycle: { increment: 1 },
          currentInnings: 1,
          status: 'LIVE',
          battingTeam: match.teamA,
          bowlingTeam: match.teamB,
          targetRuns: null,
          winner: null,
          resultSummary: null
        }
      });
      const scoreboard = computeScoreboard(updated, []);
      wsHub.broadcastEvent(match.id, { type: 'match_reset', scoreboard, match: updated });
      return res.json({ match: updated, scoreboard });
    }

    const customOutcome =
      action === 'custom_ball'
        ? {
            runsOffBat: payload.runsOffBat ?? 0,
            extras: payload.extras ?? 0,
            extraType: payload.extraType ?? null,
            isLegal: payload.isLegal,
            isWicket: payload.isWicket ?? false,
            wicketType: payload.wicketType ?? null
          }
        : null;

    const result = await recordNextDelivery(req.params.id, customOutcome);
    return res.status(201).json(result);
  } catch (err) {
    if (err?.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    return next(err);
  }
});

export default router;
