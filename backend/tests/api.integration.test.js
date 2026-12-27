import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import { startTestEnvironment } from './testHarness.js';

let env;
let adminToken;
let fan1Token;
let fan2Token;

beforeAll(async () => {
  env = await startTestEnvironment({ pgPort: 54345 });

  const adminLogin = await request(env.app).post('/api/auth/login').send({
    email: 'admin@krikbuzz.live',
    password: 'AdminPassword123!'
  });
  adminToken = adminLogin.body.token;
});

afterAll(async () => {
  if (env) await env.teardown();
});

describe('API Integration Tests', () => {
  it('GET /api/health returns exact {"status":"ok"}', async () => {
    const res = await request(env.app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('supports signup, bcrypt password hashing, login, and logout token revocation', async () => {
    const signup = await request(env.app).post('/api/auth/signup').send({
      email: 'alice@example.com',
      password: 'Password123!',
      name: 'Alice Fan'
    });
    expect(signup.status).toBe(201);
    expect(signup.body.token).toBeTruthy();
    expect(signup.body.user.role).toBe('fan');
    fan1Token = signup.body.token;

    const dbUser = await env.prisma.user.findUnique({ where: { email: 'alice@example.com' } });
    expect(dbUser.passwordHash).not.toBe('Password123!');
    expect(dbUser.passwordHash.startsWith('$2')).toBe(true);

    const signup2 = await request(env.app).post('/api/auth/signup').send({
      email: 'bob@example.com',
      password: 'Password123!',
      name: 'Bob Fan'
    });
    expect(signup2.status).toBe(201);
    fan2Token = signup2.body.token;

    // Wrong password rejected
    const badLogin = await request(env.app).post('/api/auth/login').send({
      email: 'alice@example.com',
      password: 'WrongPassword'
    });
    expect(badLogin.status).toBe(401);

    // Logout revokes token
    const logoutSignup = await request(env.app).post('/api/auth/signup').send({
      email: 'charlie@example.com',
      password: 'Password123!',
      name: 'Charlie'
    });
    const tempToken = logoutSignup.body.token;
    const logoutRes = await request(env.app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(logoutRes.status).toBe(200);

    const meAfterLogout = await request(env.app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it('enforces admin role on /simulate endpoint', async () => {
    const unauth = await request(env.app).post('/api/matches/demo/simulate').send({});
    expect(unauth.status).toBe(401);

    const fanAttempt = await request(env.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({});
    expect(fanAttempt.status).toBe(403);

    const adminAttempt = await request(env.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'custom_ball', runsOffBat: 4 });
    expect(adminAttempt.status).toBe(201);
    expect(adminAttempt.body.ball.seq).toBe(1);
    expect(adminAttempt.body.scoreboard.runs).toBe(4);
  });

  it('handles predictions, over locking, duplicate prevention, scoring, and leaderboard', async () => {
    // Over 1 has already started (seq 1 was bowled above) -> must lock!
    const lockedPred = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 1, bucket: '6-10' });
    expect(lockedPred.status).toBe(409);

    // Fan 1 predicts Over 2: 6-10; Fan 2 predicts Over 2: 0-5
    const p1 = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 2, bucket: '6-10' });
    expect(p1.status).toBe(201);

    const p1Dup = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ innings: 1, over: 2, bucket: '11+' });
    expect(p1Dup.status).toBe(409);

    const p2 = await request(env.app)
      .post('/api/matches/demo/predictions')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ innings: 1, over: 2, bucket: '0-5' });
    expect(p2.status).toBe(201);

    // Complete Over 1 (5 more legal balls + 1 wide)
    await request(env.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'custom_ball', runsOffBat: 0, extraType: 'WD', extras: 1, isLegal: false });

    for (let i = 0; i < 5; i += 1) {
      await request(env.app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'custom_ball', runsOffBat: 1 });
    }

    // Verify balls?since=2 returns monotonic balls > 2
    const sinceRes = await request(env.app).get('/api/matches/demo/balls?since=2');
    expect(sinceRes.status).toBe(200);
    expect(sinceRes.body.balls.map((b) => b.seq)).toEqual([3, 4, 5, 6, 7]);

    // Simulate Over 2 with 8 total runs (bucket 6-10)
    const over2Runs = [4, 2, 1, 1, 0, 0];
    for (const r of over2Runs) {
      await request(env.app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'custom_ball', runsOffBat: r });
    }

    const lbRes = await request(env.app).get('/api/matches/demo/leaderboard');
    expect(lbRes.status).toBe(200);
    expect(lbRes.body.leaderboard.length).toBe(2);
    expect(lbRes.body.leaderboard[0].name).toBe('Alice Fan');
    expect(lbRes.body.leaderboard[0].totalPoints).toBe(10);
    expect(lbRes.body.leaderboard[1].name).toBe('Bob Fan');
    expect(lbRes.body.leaderboard[1].totalPoints).toBe(3);
  });

  it('moderates abusive chat with HTTP 422 and enforces 5 msgs / 10s rate limit', async () => {
    const blocked = await request(env.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan2Token}`)
      .send({ text: 'You are a fucking idiot' });
    expect(blocked.status).toBe(422);
    expect(blocked.body.moderated).toBe(true);

    for (let i = 1; i <= 5; i += 1) {
      const ok = await request(env.app)
        .post('/api/matches/demo/chat')
        .set('Authorization', `Bearer ${fan1Token}`)
        .send({ text: `Great shot #${i}!` });
      expect(ok.status).toBe(201);
    }

    const limited = await request(env.app)
      .post('/api/matches/demo/chat')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({ text: 'Message 6 too fast' });
    expect(limited.status).toBe(429);

    const chatHistory = await request(env.app).get('/api/matches/demo/chat');
    expect(chatHistory.status).toBe(200);
    expect(chatHistory.body.messages.length).toBe(5);
    expect(chatHistory.body.messages.some((m) => m.text.includes('idiot'))).toBe(false);
  });

  it('answers Ask the Match from stored stats only and adds async ball commentary', async () => {
    // Allow async commentary promise to flush
    await new Promise((r) => setTimeout(r, 150));

    const ballsRes = await request(env.app).get('/api/matches/demo/balls?since=0');
    expect(ballsRes.body.balls.length).toBeGreaterThan(0);
    expect(ballsRes.body.balls[0].commentary).toBeTruthy();

    const askScore = await request(env.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the current score?' });
    expect(askScore.status).toBe(200);
    expect(askScore.body.answer).toContain('18/0');
    expect(askScore.body.answer).toContain('2.0');

    const askWeather = await request(env.app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the weather forecast?' });
    expect(askWeather.status).toBe(200);
    expect(askWeather.body.answer).toContain('available match data cannot answer');
  });

  it('serves match list, AI 3-highlight summary, unconfigured external feed notice, and admin-only match creation', async () => {
    const listRes = await request(env.app).get('/api/matches');
    expect(listRes.status).toBe(200);
    expect(listRes.body.matches.map((m) => m.id)).toEqual(
      expect.arrayContaining(['demo', 'eng-sa-t20', 'nz-pak-t20'])
    );

    const summaryRes = await request(env.app).get('/api/matches/demo/summary');
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.summary.headline).toContain('18/0');
    expect(summaryRes.body.summary.highlights).toHaveLength(3);

    const extRes = await request(env.app).get('/api/matches/external/live');
    expect(extRes.status).toBe(200);
    expect(extRes.body.configured).toBe(false);
    expect(extRes.body.matches).toEqual([]);

    const fanCreate = await request(env.app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${fan1Token}`)
      .send({
        title: 'Unauthorized Match',
        teamA: 'India',
        teamAShort: 'IND',
        teamB: 'Sri Lanka',
        teamBShort: 'SL',
        venue: 'Colombo',
        oversLimit: 20
      });
    expect(fanCreate.status).toBe(403);

    const adminCreate = await request(env.app)
      .post('/api/matches')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        id: 'ind-sl-t20',
        title: 'India vs Sri Lanka — T20 Classic',
        teamA: 'India',
        teamAShort: 'IND',
        teamB: 'Sri Lanka',
        teamBShort: 'SL',
        venue: 'Colombo',
        format: 'T20',
        oversLimit: 20
      });
    expect(adminCreate.status).toBe(201);
    expect(adminCreate.body.match.id).toBe('ind-sl-t20');
    expect(adminCreate.body.match.status).toBe('UPCOMING');
  });
});
