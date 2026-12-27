import EmbeddedPostgres from 'embedded-postgres';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

export async function startTestEnvironment({ port = 0, pgPort = 54345 } = {}) {
  process.env.NODE_ENV = 'test';
  process.env.DISABLE_DEMO_LOOP = 'true';
  process.env.JWT_SECRET = 'test-secret-for-vitest-suite-32-chars';
  process.env.GEMINI_API_KEY = '';

  let pg = null;
  let pgDir = null;
  if (!process.env.TEST_DATABASE_URL) {
    pgDir = path.resolve(backendRoot, `.pg-test-${pgPort}-${process.pid}`);
    fs.rmSync(pgDir, { recursive: true, force: true });
    pg = new EmbeddedPostgres({
      databaseDir: pgDir,
      user: 'postgres',
      password: 'postgres',
      port: pgPort,
      persistent: false
    });
    await pg.initialise();
    await pg.start();
    try {
      await pg.createDatabase('krikbuzz_test');
    } catch (e) {
      if (!String(e?.message || '').includes('already exists')) {
        console.warn('[TestPG] createDatabase warning:', e?.message);
      }
    }
    process.env.DATABASE_URL = `postgresql://postgres:postgres@127.0.0.1:${pgPort}/krikbuzz_test?schema=public`;
    process.env.DATABASE_URL_UNPOOLED = process.env.DATABASE_URL;
  } else {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    process.env.DATABASE_URL_UNPOOLED = process.env.TEST_DATABASE_URL_UNPOOLED || process.env.TEST_DATABASE_URL;
  }

  const prismaCli = path.resolve(backendRoot, 'node_modules/prisma/build/index.js');
  try {
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: backendRoot,
      env: process.env,
      stdio: 'inherit'
    });
  } catch (err) {
    if (pg) await pg.stop();
    throw err;
  }

  const { prisma } = await import('../src/db.js');
  const { ensureSeedData } = await import('../src/lib/bootstrap.js');
  const { createApp } = await import('../src/app.js');
  const { wsHub } = await import('../src/lib/wsHub.js');
  const { chatRateLimiter } = await import('../src/lib/rateLimit.js');

  await prisma.$connect();
  await ensureSeedData();
  chatRateLimiter.reset();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  await new Promise((resolve) => server.listen(port, resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const wsBaseUrl = `ws://127.0.0.1:${addr.port}`;

  return {
    app,
    server,
    prisma,
    baseUrl,
    wsBaseUrl,
    async teardown() {
      wsHub.close();
      await new Promise((resolve) => server.close(resolve));
      await prisma.$disconnect();
      if (pg) {
        await pg.stop();
      }
      if (pgDir) {
        fs.rmSync(pgDir, { recursive: true, force: true });
      }
    }
  };
}
