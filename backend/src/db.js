import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__krikbuzzPrisma ||
  new PrismaClient({
    log: process.env.NODE_ENV === 'test' ? ['error'] : ['warn', 'error']
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__krikbuzzPrisma = prisma;
}
