import { prisma } from '../db.js';
import { ensureSeedData } from '../lib/bootstrap.js';

async function main() {
  await ensureSeedData();
  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
