import { afterAll, beforeAll, describe, it, expect } from 'vitest';
import request from 'supertest';
import WebSocket from 'ws';
import { startTestEnvironment } from './testHarness.js';

let env;
let adminToken;

beforeAll(async () => {
  env = await startTestEnvironment({ pgPort: 54346 });
  const adminLogin = await request(env.app).post('/api/auth/login').send({
    email: 'admin@krikbuzz.live',
    password: 'AdminPassword123!'
  });
  adminToken = adminLogin.body.token;
});

afterAll(async () => {
  if (env) await env.teardown();
});

function openWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const received = [];
    ws.on('message', (raw) => {
      const parsed = JSON.parse(raw.toString());
      if (parsed.type === 'ball') {
        received.push({ ...parsed, receivedAt: Date.now() });
      }
    });
    ws.on('open', () => resolve({ ws, received }));
    ws.on('error', reject);
  });
}

describe('WebSocket Contract & 50-Client Scale Tests', () => {
  it('replays missing balls in ascending order on reconnect without duplicates', async () => {
    // Generate 3 balls
    for (let i = 0; i < 3; i += 1) {
      await request(env.app)
        .post('/api/matches/demo/simulate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ action: 'custom_ball', runsOffBat: 1 });
    }

    // Reconnect from since=1 -> should receive seq 2 and 3 as replay
    const client = await openWs(`${env.wsBaseUrl}/ws?matchId=demo&since=1`);
    await new Promise((r) => setTimeout(r, 150));

    expect(client.received.map((m) => m.seq)).toEqual([2, 3]);
    expect(client.received.every((m) => m.type === 'ball')).toBe(true);

    // Trigger live ball seq 4
    await request(env.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'custom_ball', runsOffBat: 4 });

    await new Promise((r) => setTimeout(r, 150));
    expect(client.received.map((m) => m.seq)).toEqual([2, 3, 4]);

    client.ws.close();
  });

  it('delivers each live ball to 50 concurrent WebSocket clients within 1 second', async () => {
    const matchRes = await request(env.app).get('/api/matches/demo');
    const currentSeq = matchRes.body.match.lastSeq;

    const clients = await Promise.all(
      Array.from({ length: 50 }, () => openWs(`${env.wsBaseUrl}/ws?matchId=demo&since=${currentSeq}`))
    );

    // Give replay handoff a brief settle moment
    await new Promise((r) => setTimeout(r, 100));

    const sendStartedAt = Date.now();
    const simRes = await request(env.app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'custom_ball', runsOffBat: 6 });

    expect(simRes.status).toBe(201);
    const expectedSeq = simRes.body.ball.seq;

    // Wait up to 1000ms for all 50 clients to receive the ball
    const deadline = sendStartedAt + 1000;
    while (Date.now() < deadline) {
      const allGotIt = clients.every((c) => c.received.some((m) => m.seq === expectedSeq));
      if (allGotIt) break;
      await new Promise((r) => setTimeout(r, 20));
    }

    for (const c of clients) {
      const msg = c.received.find((m) => m.seq === expectedSeq);
      expect(msg).toBeDefined();
      expect(msg.type).toBe('ball');
      expect(msg.receivedAt - sendStartedAt).toBeLessThan(1000);
      c.ws.close();
    }
  });
});
