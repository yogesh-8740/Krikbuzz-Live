/**
 * Native WebSocket Hub at /ws?matchId=<id>&since=<seq>
 *
 * Race-free reconnect replay protocol (M3):
 * 1. Immediately register client in `replaying` mode with a per-socket `pendingLive` queue
 *    BEFORE querying persistent storage.
 * 2. Query all stored balls with `seq > since` ordered by `seq ASC` and send them in order.
 * 3. Drain `pendingLive`, skipping any ball with `seq <= lastSentSeq` to guarantee zero gaps
 *    and zero duplicates.
 * 4. Switch client to direct live mode for sub-second fan-out.
 */

const { WebSocketServer, WebSocket } = require('ws');
const url = require('url');

class WebSocketHub {
  constructor({ server, store, pubsub }) {
    this.store = store;
    this.pubsub = pubsub;
    this.rooms = new Map(); // matchId -> Set<clientState>
    this.matchUnsubscribers = new Map();

    this.wss = new WebSocketServer({ server, path: '/ws' });
    this.wss.on('connection', (ws, req) => this._handleConnection(ws, req));

    // Heartbeat to evict dead sockets
    this.heartbeat = setInterval(() => {
      for (const client of this.wss.clients) {
        if (client.isAlive === false) {
          client.terminate();
          continue;
        }
        client.isAlive = false;
        client.ping();
      }
    }, 30000);
    if (this.heartbeat.unref) this.heartbeat.unref();
  }

  _ensureRoom(matchId) {
    if (!this.rooms.has(matchId)) {
      this.rooms.set(matchId, new Set());
      const unsub = this.pubsub.subscribe(matchId, (event) => this._fanOut(matchId, event));
      this.matchUnsubscribers.set(matchId, unsub);
    }
    return this.rooms.get(matchId);
  }

  _sendJson(ws, obj) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(obj));
    }
  }

  _fanOut(matchId, event) {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const serialized = JSON.stringify(event);
    for (const client of room) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;

      if (client.replaying) {
        client.pendingLive.push(event);
        continue;
      }

      if (event.type === 'ball') {
        if (event.seq <= client.lastSentSeq) continue;
        client.lastSentSeq = event.seq;
      }
      client.ws.send(serialized);
    }
  }

  async _handleConnection(ws, req) {
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    const parsed = url.parse(req.url, true);
    const matchId = String(parsed.query.matchId || 'demo').trim();
    const rawSince = parsed.query.since;
    const sinceSeq = rawSince !== undefined && rawSince !== '' && !Number.isNaN(Number(rawSince))
      ? Math.max(0, Math.floor(Number(rawSince)))
      : 0;

    const room = this._ensureRoom(matchId);
    const client = {
      ws,
      matchId,
      replaying: true,
      pendingLive: [],
      lastSentSeq: sinceSeq,
    };
    room.add(client);

    ws.on('close', () => {
      room.delete(client);
      if (room.size === 0) {
        const unsub = this.matchUnsubscribers.get(matchId);
        if (unsub) unsub();
        this.matchUnsubscribers.delete(matchId);
        this.rooms.delete(matchId);
      }
    });

    ws.on('error', () => {
      room.delete(client);
    });

    try {
      // Step 2: Replay missed balls strictly in order
      let missedBalls = await this.pubsub.getCachedBallsSince(matchId, sinceSeq);
      const replaySource = missedBalls ? 'redis-ram' : 'db';
      if (!missedBalls) {
        missedBalls = await this.store.getBallsSince(matchId, sinceSeq);
      }
      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (ball.seq > client.lastSentSeq) {
          this._sendJson(ws, { type: 'ball', ...ball, replayed: true });
          client.lastSentSeq = ball.seq;
        }
      }

      // Step 3: Drain any live events buffered during the DB query
      for (const queued of client.pendingLive) {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (queued.type === 'ball') {
          if (queued.seq <= client.lastSentSeq) continue;
          client.lastSentSeq = queued.seq;
        }
        this._sendJson(ws, queued);
      }
      client.pendingLive = [];
      client.replaying = false;

      // Notify client that replay catch-up is complete
      this._sendJson(ws, {
        type: 'replay_complete',
        matchId,
        lastSeq: client.lastSentSeq,
        replayedCount: missedBalls.length,
        replaySource,
      });
    } catch (err) {
      console.error('[WS] Replay error:', err.message);
      this._sendJson(ws, { type: 'error', message: 'Failed to replay missed balls.' });
      client.replaying = false;
    }
  }

  getConnectedCount(matchId) {
    if (matchId) {
      return this.rooms.get(matchId)?.size || 0;
    }
    let total = 0;
    for (const set of this.rooms.values()) total += set.size;
    return total;
  }

  close() {
    clearInterval(this.heartbeat);
    this.wss.close();
  }
}

module.exports = { WebSocketHub };
