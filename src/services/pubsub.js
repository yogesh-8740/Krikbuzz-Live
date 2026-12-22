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

  subscribe(matchId, handler) {
    this.emitter.on(matchId, handler);
    return () => this.emitter.off(matchId, handler);
  }
}

module.exports = { PubSubService };
