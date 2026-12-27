/**
 * Sliding-window per-user rate limiter for Fan Chat (5 messages per 10 seconds).
 */
export class ChatRateLimiter {
  constructor(maxMessages = 5, windowMs = 10_000) {
    this.maxMessages = maxMessages;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  checkAndConsume(userId, now = Date.now()) {
    const timestamps = this.buckets.get(userId) || [];
    const recent = timestamps.filter((t) => now - t < this.windowMs);

    if (recent.length >= this.maxMessages) {
      const oldest = recent[0];
      const retryAfterMs = Math.max(1, this.windowMs - (now - oldest));
      this.buckets.set(userId, recent);
      return { allowed: false, retryAfterMs, remaining: 0 };
    }

    recent.push(now);
    this.buckets.set(userId, recent);
    return {
      allowed: true,
      retryAfterMs: 0,
      remaining: this.maxMessages - recent.length
    };
  }

  reset(userId) {
    if (userId) {
      this.buckets.delete(userId);
    } else {
      this.buckets.clear();
    }
  }
}

export const chatRateLimiter = new ChatRateLimiter(5, 10_000);
