import { prisma } from '../db.js';
import { config } from '../config.js';
import { hashPassword } from './auth.js';
import { recordNextDelivery } from './matchEngine.js';

export async function ensureSeedData() {
  // Seed admin user
  const adminEmail = config.seedAdminEmail.toLowerCase();
  const existingAdmin = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existingAdmin) {
    await prisma.user.create({
      data: {
        email: adminEmail,
        name: 'Match Admin',
        passwordHash: await hashPassword(config.seedAdminPassword),
        role: 'admin'
      }
    });
  }

  // Seed fan user
  const fanEmail = config.seedFanEmail.toLowerCase();
  const existingFan = await prisma.user.findUnique({ where: { email: fanEmail } });
  if (!existingFan) {
    await prisma.user.create({
      data: {
        email: fanEmail,
        name: 'Cricket Fan',
        passwordHash: await hashPassword(config.seedFanPassword),
        role: 'fan'
      }
    });
  }

  // Ensure always-running demo match exists
  await prisma.match.upsert({
    where: { id: 'demo' },
    update: {},
    create: {
      id: 'demo',
      title: 'India vs Australia — T20 Live Centre',
      teamA: 'India',
      teamAShort: 'IND',
      teamB: 'Australia',
      teamBShort: 'AUS',
      venue: 'Melbourne Cricket Ground',
      format: 'T20',
      oversLimit: 20,
      status: 'LIVE',
      currentInnings: 1,
      currentCycle: 1,
      battingTeam: 'India',
      bowlingTeam: 'Australia',
      isDemo: true,
      autoPlay: true
    }
  });

  // Seed a secondary manual match for multi-match support
  await prisma.match.upsert({
    where: { id: 'eng-sa-t20' },
    update: {},
    create: {
      id: 'eng-sa-t20',
      title: 'England vs South Africa — T20 Showcase',
      teamA: 'England',
      teamAShort: 'ENG',
      teamB: 'South Africa',
      teamBShort: 'SA',
      venue: "Lord's, London",
      format: 'T20',
      oversLimit: 20,
      status: 'LIVE',
      currentInnings: 1,
      currentCycle: 1,
      battingTeam: 'England',
      bowlingTeam: 'South Africa',
      isDemo: false,
      autoPlay: false
    }
  });

  // Seed an upcoming scheduled fixture
  await prisma.match.upsert({
    where: { id: 'nz-pak-t20' },
    update: {},
    create: {
      id: 'nz-pak-t20',
      title: 'New Zealand vs Pakistan — T20 Series Opener',
      teamA: 'New Zealand',
      teamAShort: 'NZ',
      teamB: 'Pakistan',
      teamBShort: 'PAK',
      venue: 'Eden Park, Auckland',
      format: 'T20',
      oversLimit: 20,
      status: 'UPCOMING',
      currentInnings: 1,
      currentCycle: 1,
      battingTeam: 'New Zealand',
      bowlingTeam: 'Pakistan',
      isDemo: false,
      autoPlay: false
    }
  });
}

let demoTimer = null;
let demoTickRunning = false;

export function startDemoMatchLoop() {
  if (config.disableDemoLoop || demoTimer) return;

  const intervalMs = Math.max(1000, config.demoIntervalMs || 3000);

  demoTimer = setInterval(async () => {
    if (demoTickRunning) return;
    demoTickRunning = true;
    try {
      const demoMatch = await prisma.match.findUnique({ where: { id: 'demo' } });
      if (demoMatch && demoMatch.autoPlay) {
        await recordNextDelivery('demo');
      }
    } catch (err) {
      console.error('[DemoLoop] Error generating ball:', err.message);
    } finally {
      demoTickRunning = false;
    }
  }, intervalMs);
}

export function stopDemoMatchLoop() {
  if (demoTimer) {
    clearInterval(demoTimer);
    demoTimer = null;
  }
}
