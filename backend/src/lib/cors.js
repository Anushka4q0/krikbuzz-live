export function normalizeOrigin(origin) {
  return String(origin || '').trim().replace(/\/+$/, '');
}

export function isOriginAllowed(origin, allowedOrigins = []) {
  if (!origin) return true;
  if (!Array.isArray(allowedOrigins) || allowedOrigins.length === 0) return false;
  const normalizedOrigin = normalizeOrigin(origin);

  for (const entry of allowedOrigins) {
    const pattern = normalizeOrigin(entry);
    if (!pattern) continue;
    if (pattern === '*' || pattern === normalizedOrigin) {
      return true;
    }
    // Support simple subdomain wildcard such as https://*.vercel.app
    if (pattern.includes('*')) {
      const escaped = pattern
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]+');
      if (new RegExp(`^${escaped}$`).test(normalizedOrigin)) {
        return true;
      }
    }
  }

  return false;
}
