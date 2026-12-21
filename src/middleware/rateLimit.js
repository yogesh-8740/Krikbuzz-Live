/**
 * Sliding-window rate limiter for fan chat: max 5 messages per 10 seconds per user.
 * Uses Redis sorted sets when REDIS_URL is configured; falls back to in-memory map.
 */

class ChatRateLimiter {
  constructor({ redisClient = null, limit = 5, windowMs = 10000 } = {}) {
    this.redis = redisClient;
    this.limit = limit;
    this.windowMs = windowMs;
    this.memoryBuckets = new Map();
  }

  async check(userId) {
    const now = Date.now();
    const windowStart = now - this.windowMs;

    if (this.redis) {
      try {
        const key = `krikbuzz:rl:chat:${userId}`;
        const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
        const multi = this.redis.multi();
        multi.zremrangebyscore(key, 0, windowStart);
        multi.zcard(key);
        const results = await multi.exec();
        const currentCount = Number(results[1][1] || 0);
        if (currentCount >= this.limit) {
          return { allowed: false, remaining: 0, retryAfterSec: Math.ceil(this.windowMs / 1000) };
        }
        await this.redis.zadd(key, now, member);
        await this.redis.pexpire(key, this.windowMs + 1000);
        return { allowed: true, remaining: this.limit - currentCount - 1 };
      } catch (err) {
        console.warn('[RateLimit] Redis error, falling back to memory:', err.message);
      }
    }

    const timestamps = (this.memoryBuckets.get(userId) || []).filter((ts) => ts > windowStart);
    if (timestamps.length >= this.limit) {
      this.memoryBuckets.set(userId, timestamps);
      const oldest = timestamps[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    timestamps.push(now);
    this.memoryBuckets.set(userId, timestamps);
    return { allowed: true, remaining: this.limit - timestamps.length };
  }

  middleware() {
    return async (req, res, next) => {
      const key = (req.user && req.user.id) || req.ip || 'anon';
      const result = await this.check(key);
      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec || 10));
        return res.status(429).json({
          error: `Rate limit exceeded: max ${this.limit} messages per ${this.windowMs / 1000} seconds.`,
          retryAfterSec: result.retryAfterSec,
        });
      }
      return next();
    };
  }
}

module.exports = { ChatRateLimiter };
