import http from 'node:http';
import { config } from './config.js';
import { prisma } from './db.js';
import { createApp } from './app.js';
import { wsHub } from './lib/wsHub.js';
import { ensureSeedData, startDemoMatchLoop, stopDemoMatchLoop } from './lib/bootstrap.js';

async function main() {
  await prisma.$connect();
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
