import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

export function sanitizeUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role
  };
}

export function signToken(user) {
  const jti = crypto.randomUUID();
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      jti
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export async function verifyAndLoadUser(token) {
  const payload = jwt.verify(token, config.jwtSecret);
  if (payload.jti) {
    const revoked = await prisma.revokedToken.findUnique({
      where: { jti: payload.jti }
    });
    if (revoked) {
      throw new Error('Token revoked');
    }
  }
  const user = await prisma.user.findUnique({
    where: { id: payload.sub }
  });
  if (!user) {
    throw new Error('User not found');
  }
  return { user, payload };
}

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export async function requireAuth(req, res, next) {
  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  try {
    const { user, payload } = await verifyAndLoadUser(token);
    req.user = sanitizeUser(user);
    req.tokenPayload = payload;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export async function optionalAuth(req, _res, next) {
  const token = extractBearerToken(req);
  if (!token) return next();
  try {
    const { user, payload } = await verifyAndLoadUser(token);
    req.user = sanitizeUser(user);
    req.tokenPayload = payload;
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin role required' });
  }
  return next();
}
