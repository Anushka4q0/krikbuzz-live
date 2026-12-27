import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeOrigin } from './lib/cors.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load backend/.env first, then root .env.local and root .env as fallbacks
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

if (!process.env.DATABASE_URL_UNPOOLED && process.env.DATABASE_URL) {
  process.env.DATABASE_URL_UNPOOLED = process.env.DATABASE_URL;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => normalizeOrigin(s))
    .filter(Boolean),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 4000),
  cricketApiKey: process.env.CRICKET_API_KEY || '',
  demoIntervalMs: Number(process.env.DEMO_INTERVAL_MS || 3000),
  disableDemoLoop: process.env.DISABLE_DEMO_LOOP === 'true',
  seedAdminEmail: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
  seedAdminPassword: process.env.ADMIN_PASSWORD || 'AdminPassword123!',
  seedFanEmail: process.env.FAN_EMAIL || 'fan@krikbuzz.live',
  seedFanPassword: process.env.FAN_PASSWORD || 'FanPassword123!'
};
