import http from 'node:http';
import { config } from './config.js';
import { prisma } from './db.js';
import { createApp } from './app.js';
import { wsHub } from './lib/wsHub.js';
import { ensureSeedData, startDemoMatchLoop, stopDemoMatchLoop } from './lib/bootstrap.js';

async function connectDatabaseWithRetry(maxAttempts = 4, delayMs = 1500) {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      await prisma.$connect();
      return;
    } catch (err) {
      if (attempt === maxAttempts) throw err;
      console.warn(`[DB] Connect attempt ${attempt}/${maxAttempts} failed (${err.code || err.message}); retrying in ${delayMs}ms...`);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function main() {
  await connectDatabaseWithRetry();
  await ensureSeedData();

  const app = createApp();
  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(config.port, () => {
    console.log(`Krikbuzz Live backend listening on http://localhost:${config.port}`);
    startDemoMatchLoop();
  });

  const shutdown = async () => {
    stopDemoMatchLoop();
    wsHub.close();
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start backend:', err);
  process.exit(1);
});
