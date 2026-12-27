import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '../..');
const pgDir = path.resolve(backendRoot, '.pg-data');

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: pgDir,
    user: 'postgres',
    password: 'postgres',
    port: Number(process.env.EMBEDDED_PG_PORT || 54329),
    persistent: true
  });

  if (!fs.existsSync(path.join(pgDir, 'PG_VERSION'))) {
    await pg.initialise();
  }
  await pg.start();

  try {
    await pg.createDatabase('krikbuzz_live');
  } catch {
    // Database already exists
  }

  const dbUrl = `postgresql://postgres:postgres@127.0.0.1:${pg.options.port}/krikbuzz_live?schema=public`;
  console.log(`[EmbeddedPG] Running at ${dbUrl}`);

  const env = { ...process.env, DATABASE_URL: dbUrl, DATABASE_URL_UNPOOLED: dbUrl };

  const prismaCli = path.resolve(backendRoot, 'node_modules/prisma/build/index.js');
  const runPrismaMigrate = () =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [prismaCli, 'migrate', 'deploy'], {
        cwd: backendRoot,
        env,
        stdio: 'inherit'
      });
      child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`prisma migrate deploy exited ${code}`))));
    });

  await runPrismaMigrate();

  const server = spawn('node', ['src/server.js'], {
    cwd: backendRoot,
    env,
    stdio: 'inherit'
  });

  const cleanup = async () => {
    server.kill('SIGTERM');
    await pg.stop();
    process.exit(0);
  };

  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
