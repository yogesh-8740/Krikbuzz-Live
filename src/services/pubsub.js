/**
 * Pub/Sub fan-out bus supporting Redis (for multi-instance WS scaling — G1)
 * with automatic in-memory EventEmitter fallback for single-node local dev.
 */

const { EventEmitter } = require('events');

class PubSubService {
  constructor(redisUrl = '') {
    this.redisUrl = redisUrl;
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(100);
    this.pub = null;
    this.sub = null;
    this.useRedis = false;
  }

  async init() {
    if (!this.redisUrl) {
      console.log('[PubSub] Using in-memory pub/sub (single instance)');
      return;
    }
    try {
      const Redis = require('ioredis');
      this.pub = new Redis(this.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
      this.sub = new Redis(this.redisUrl, { maxRetriesPerRequest: 2, lazyConnect: true });
      await Promise.all([this.pub.connect(), this.sub.connect()]);
      await this.sub.psubscribe('krikbuzz:match:*');
      this.sub.on('pmessage', (_pattern, channel, message) => {
        const matchId = channel.replace('krikbuzz:match:', '');
        try {
          const event = JSON.parse(message);
          this.emitter.emit(matchId, event);
        } catch (err) {
          console.error('[PubSub] Failed to parse Redis message:', err.message);
        }
      });
      this.useRedis = true;
      console.log('[PubSub] Connected to Redis Pub/Sub (multi-instance ready)');
    } catch (err) {
      console.warn('[PubSub] Redis unavailable, falling back to in-memory:', err.message);
      this.useRedis = false;
      if (this.pub) this.pub.disconnect();
if (this.sub) this.sub.disconnect();

      this.pub = null;
      this.sub = null;
    }
  }

  getRedisClient() {
    return this.useRedis ? this.pub : null;
  }

  async publish(matchId, event) {
    if (this.useRedis && this.pub) {
      await this.pub.publish(`krikbuzz:match:${matchId}`, JSON.stringify(event));
    } else {
      this.emitter.emit(matchId, event);
    }
  }


  async cacheBall(matchId, ball) {
    if (!this.useRedis || !this.pub || !ball || typeof ball.seq !== 'number') return;
    const key = `krikbuzz:balls:${matchId}`;
    try {
      await this.pub.zadd(key, ball.seq, JSON.stringify(ball));
      // Bound RAM usage to latest 500 balls per match
      await this.pub.zremrangebyrank(key, 0, -501);
    } catch (_) {}
  }

  async getCachedBallsSince(matchId, sinceSeq) {
    if (!this.useRedis || !this.pub) return null;
    const key = `krikbuzz:balls:${matchId}`;
    try {
      const count = await this.pub.zcard(key);
      if (count === 0) return null;
      const oldest = await this.pub.zrange(key, 0, 0, 'WITHSCORES');
      const minSeq = oldest.length >= 2 ? Number(oldest[1]) : Infinity;
      // Only serve from RAM if cache covers the requested gap cleanly
      if (sinceSeq + 1 < minSeq) return null;
      const raw = await this.pub.zrangebyscore(key, sinceSeq + 1, '+inf');
      return raw.map((item) => JSON.parse(item));
    } catch (_) {
      return null;
    }
  }

  subscribe(matchId, handler) {
    this.emitter.on(matchId, handler);
    return () => this.emitter.off(matchId, handler);
  }
}

module.exports = { PubSubService };
