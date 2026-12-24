/**
 * Unified persistent storage layer.
 * Uses PostgreSQL (`pg`) when DATABASE_URL is configured; otherwise falls back to
 * an atomic local JSON file store (`./data/store.json`) so local dev works out of the box.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class FileStore {
  constructor(filePath) {
    this.filePath = filePath || path.join(process.cwd(), 'data', 'store.json');
    this.data = {
      users: [],
      matches: [],
      balls: [],
      predictions: [],
      chatMessages: [],
      inningsSummaries: [],
      pushSubscriptions: [],
    };
    this._savePending = false;
  }

  async init() {
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw);
        this.data = { ...this.data, ...parsed };
      } catch (err) {
        console.warn('[Store] Failed to parse existing store.json, starting fresh:', err.message);
      }
    }
  }

  _persist() {
    if (this._savePending) return;
    this._savePending = true;
    setTimeout(() => {
      this._savePending = false;
      try {
        const tmp = `${this.filePath}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
        fs.renameSync(tmp, this.filePath);
      } catch (err) {
        console.error('[Store] Persist error:', err.message);
      }
    }, 50);
  }

  async createUser({ email, passwordHash, name, role = 'fan' }) {
    const normalized = email.trim().toLowerCase();
    if (this.data.users.some((u) => u.email === normalized)) {
      const err = new Error('Email already registered');
      err.code = 'DUPLICATE';
      throw err;
    }
    const user = {
      id: crypto.randomUUID(),
      email: normalized,
      password_hash: passwordHash,
      name: name.trim(),
      role,
      created_at: new Date().toISOString(),
    };
    this.data.users.push(user);
    this._persist();
    return user;
  }

  async findUserByEmail(email) {
    const normalized = email.trim().toLowerCase();
    return this.data.users.find((u) => u.email === normalized) || null;
  }

  async findUserById(id) {
    return this.data.users.find((u) => u.id === id) || null;
  }

  async upsertMatch(match) {
    const idx = this.data.matches.findIndex((m) => m.id === match.id);
    if (idx === -1) {
      this.data.matches.push({
        format: 'T20',
        venue: 'Wankhede Stadium, Mumbai',
        status: 'live',
        cycle: 1,
        current_innings: 1,
        created_at: new Date().toISOString(),
        ...match,
      });
    }
    this._persist();
    return this.getMatch(match.id);
  }

  async getMatches() {
    return [...this.data.matches];
  }

  async getMatch(id) {
    return this.data.matches.find((m) => m.id === id) || null;
  }

  async updateMatchState(id, { cycle, current_innings }) {
    const match = this.data.matches.find((m) => m.id === id);
    if (match) {
      match.cycle = cycle;
      match.current_innings = current_innings;
      this._persist();
    }
    return match;
  }

  async appendBall(ballInput) {
    const matchBalls = this.data.balls.filter((b) => b.match_id === ballInput.match_id);
    const nextSeq = matchBalls.length > 0 ? matchBalls[matchBalls.length - 1].seq + 1 : 1;
    const ball = {
      id: this.data.balls.length + 1,
      ...ballInput,
      seq: nextSeq,
      created_at: new Date().toISOString(),
    };
    this.data.balls.push(ball);
    // Keep file store bounded to latest 2000 balls per match to prevent unbounded disk growth
    if (this.data.balls.length > 2500) {
      this.data.balls = this.data.balls.slice(-2000);
    }
    this._persist();
    return ball;
  }

  async updateBallCommentary(matchId, seq, commentary) {
    const ball = this.data.balls.find((b) => b.match_id === matchId && b.seq === seq);
    if (ball) {
      ball.commentary = commentary;
      this._persist();
    }
    return ball;
  }

  async getBallsSince(matchId, sinceSeq = 0, limit = 400) {
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 400));
    const filtered = this.data.balls
      .filter((b) => b.match_id === matchId && b.seq > sinceSeq)
      .sort((a, b) => a.seq - b.seq);
    return sinceSeq <= 0 ? filtered.slice(-safeLimit) : filtered.slice(0, safeLimit);
  }

  async getOverBalls(matchId, cycle, innings, overNum) {
    return this.data.balls.filter(
      (b) => b.match_id === matchId && (b.cycle || 1) === cycle && b.innings === innings && b.over_num === overNum
    );
  }

  async createPrediction({ matchId, userId, userName, cycle, innings, overNum, bucket }) {
    const exists = this.data.predictions.some(
      (p) =>
        p.match_id === matchId &&
        p.user_id === userId &&
        p.cycle === cycle &&
        p.innings === innings &&
        p.over_num === overNum
    );
    if (exists) {
      const err = new Error('You already submitted a prediction for this over.');
      err.code = 'DUPLICATE';
      throw err;
    }
    const pred = {
      id: crypto.randomUUID(),
      match_id: matchId,
      user_id: userId,
      user_name: userName,
      cycle,
      innings,
      over_num: overNum,
      bucket,
      actual_runs: null,
      actual_bucket: null,
      points: 0,
      scored: false,
      created_at: new Date().toISOString(),
    };
    this.data.predictions.push(pred);
    this._persist();
    return pred;
  }

  async getUnscoredPredictionsForOver(matchId, cycle, innings, overNum) {
    return this.data.predictions.filter(
      (p) =>
        p.match_id === matchId &&
        p.cycle === cycle &&
        p.innings === innings &&
        p.over_num === overNum &&
        !p.scored
    );
  }

  async markPredictionScored(id, { actualRuns, actualBucket, points }) {
    const pred = this.data.predictions.find((p) => p.id === id);
    if (pred) {
      pred.actual_runs = actualRuns;
      pred.actual_bucket = actualBucket;
      pred.points = points;
      pred.scored = true;
      this._persist();
    }
    return pred;
  }

  async getUserPredictions(matchId, userId) {
    return this.data.predictions
      .filter((p) => p.match_id === matchId && p.user_id === userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async getLeaderboard(matchId) {
    const map = new Map();
    for (const p of this.data.predictions) {
      if (p.match_id !== matchId) continue;
      if (!map.has(p.user_id)) {
        map.set(p.user_id, {
          userId: p.user_id,
          name: p.user_name,
          points: 0,
          predictions: 0,
          exactHits: 0,
        });
      }
      const row = map.get(p.user_id);
      row.predictions += 1;
      row.points += p.points || 0;
      if (p.points === 10) row.exactHits += 1;
    }
    return Array.from(map.values())
      .sort((a, b) => b.points - a.points || b.exactHits - a.exactHits || a.name.localeCompare(b.name))
      .map((row, idx) => ({ rank: idx + 1, ...row }));
  }

  async addChatMessage({ matchId, userId, userName, text }) {
    const msg = {
      id: crypto.randomUUID(),
      match_id: matchId,
      user_id: userId,
      user_name: userName,
      text,
      created_at: new Date().toISOString(),
    };
    this.data.chatMessages.push(msg);
    if (this.data.chatMessages.length > 500) {
      this.data.chatMessages = this.data.chatMessages.slice(-500);
    }
    this._persist();
    return msg;
  }

  async getRecentChat(matchId, limit = 50) {
    return this.data.chatMessages
      .filter((m) => m.match_id === matchId)
      .slice(-limit);
  }

  async saveInningsSummary({ matchId, cycle, innings, battingTeam, scoreLine, highlights }) {
    const rec = {
      id: crypto.randomUUID(),
      match_id: matchId,
      cycle,
      innings,
      batting_team: battingTeam,
      score_line: scoreLine,
      highlights,
      created_at: new Date().toISOString(),
    };
    this.data.inningsSummaries.push(rec);
    this._persist();
    return rec;
  }

  async getInningsSummaries(matchId) {
    return this.data.inningsSummaries.filter((s) => s.match_id === matchId).slice(-4);
  }

  async savePushSubscription(matchId, subscription) {
    this.data.pushSubscriptions = this.data.pushSubscriptions.filter(
      (s) => s.endpoint !== subscription.endpoint
    );
    this.data.pushSubscriptions.push({
      endpoint: subscription.endpoint,
      match_id: matchId,
      keys_json: subscription.keys || {},
      created_at: new Date().toISOString(),
    });
    this._persist();
  }

  async getPushSubscriptions(matchId) {
    return this.data.pushSubscriptions
      .filter((s) => s.match_id === matchId)
      .map((s) => ({ endpoint: s.endpoint, keys: s.keys_json }));
  }
}

class PostgresStore {
  constructor(databaseUrl) {
    const { Pool } = require('pg');
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') || databaseUrl.includes('postgres:')
        ? false
        : { rejectUnauthorized: false },
    });
  }

  async init() {
    const schemaPath = path.join(__dirname, '..', '..', 'db', 'schema.sql');
    const sql = fs.readFileSync(schemaPath, 'utf8');
    await this.pool.query(sql);
  }

  async createUser({ email, passwordHash, name, role = 'fan' }) {
    const id = crypto.randomUUID();
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO users (id, email, password_hash, name, role)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, email, password_hash, name, role, created_at`,
        [id, email.trim().toLowerCase(), passwordHash, name.trim(), role]
      );
      return rows[0];
    } catch (err) {
      if (err.code === '23505') {
        const dup = new Error('Email already registered');
        dup.code = 'DUPLICATE';
        throw dup;
      }
      throw err;
    }
  }

  async findUserByEmail(email) {
    const { rows } = await this.pool.query(
      'SELECT * FROM users WHERE email = $1 LIMIT 1',
      [email.trim().toLowerCase()]
    );
    return rows[0] || null;
  }

  async findUserById(id) {
    const { rows } = await this.pool.query('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }

  async upsertMatch(match) {
    await this.pool.query(
      `INSERT INTO matches (id, title, team_a, team_b, format, venue, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO NOTHING`,
      [
        match.id,
        match.title,
        match.team_a,
        match.team_b,
        match.format || 'T20',
        match.venue || 'Wankhede Stadium, Mumbai',
        match.status || 'live',
      ]
    );
    return this.getMatch(match.id);
  }

  async getMatches() {
    const { rows } = await this.pool.query('SELECT * FROM matches ORDER BY created_at ASC');
    return rows;
  }

  async getMatch(id) {
    const { rows } = await this.pool.query('SELECT * FROM matches WHERE id = $1 LIMIT 1', [id]);
    return rows[0] || null;
  }

  async updateMatchState(id, { cycle, current_innings }) {
    const { rows } = await this.pool.query(
      'UPDATE matches SET cycle = $2, current_innings = $3 WHERE id = $1 RETURNING *',
      [id, cycle, current_innings]
    );
    return rows[0] || null;
  }

  async appendBall(b) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM matches WHERE id = $1 FOR UPDATE', [b.match_id]);
      const seqRes = await client.query(
        'SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq FROM balls WHERE match_id = $1',
        [b.match_id]
      );
      const nextSeq = Number(seqRes.rows[0].next_seq);
      const { rows } = await client.query(
        `INSERT INTO balls (
          match_id, cycle, seq, innings, over_num, ball_in_over,
          batting_team, bowling_team, batter, non_striker, bowler,
          runs_off_bat, extras, extra_type, is_legal, is_wicket,
          wicket_type, dismissed_batter, commentary
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19
        ) RETURNING *`,
        [
          b.match_id, b.cycle, nextSeq, b.innings, b.over_num, b.ball_in_over,
          b.batting_team, b.bowling_team, b.batter, b.non_striker, b.bowler,
          b.runs_off_bat, b.extras, b.extra_type, b.is_legal, b.is_wicket,
          b.wicket_type, b.dismissed_batter, b.commentary,
        ]
      );
      await client.query('COMMIT');
      return rows[0];
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async updateBallCommentary(matchId, seq, commentary) {
    const { rows } = await this.pool.query(
      'UPDATE balls SET commentary = $3 WHERE match_id = $1 AND seq = $2 RETURNING *',
      [matchId, seq, commentary]
    );
    return rows[0] || null;
  }

  async getBallsSince(matchId, sinceSeq = 0, limit = 400) {
    const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 400));
    if (sinceSeq <= 0) {
      const { rows } = await this.pool.query(
        `SELECT * FROM (
           SELECT * FROM balls
           WHERE match_id = $1
           ORDER BY seq DESC
           LIMIT $2
         ) recent ORDER BY seq ASC`,
        [matchId, safeLimit]
      );
      return rows;
    }
    const { rows } = await this.pool.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC
       LIMIT $3`,
      [matchId, sinceSeq, safeLimit]
    );
    return rows;
  }

  async getOverBalls(matchId, cycle, innings, overNum) {
    const { rows } = await this.pool.query(
      `SELECT * FROM balls
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4
       ORDER BY seq ASC`,
      [matchId, cycle, innings, overNum]
    );
    return rows;
  }

  async createPrediction({ matchId, userId, userName, cycle, innings, overNum, bucket }) {
    const id = crypto.randomUUID();
    try {
      const { rows } = await this.pool.query(
        `INSERT INTO predictions (id, match_id, user_id, user_name, cycle, innings, over_num, bucket)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [id, matchId, userId, userName, cycle, innings, overNum, bucket]
      );
      return rows[0];
    } catch (err) {
      if (err.code === '23505') {
        const dup = new Error('You already submitted a prediction for this over.');
        dup.code = 'DUPLICATE';
        throw dup;
      }
      throw err;
    }
  }

  async getUnscoredPredictionsForOver(matchId, cycle, innings, overNum) {
    const { rows } = await this.pool.query(
      `SELECT * FROM predictions
       WHERE match_id = $1 AND cycle = $2 AND innings = $3 AND over_num = $4 AND scored = FALSE`,
      [matchId, cycle, innings, overNum]
    );
    return rows;
  }

  async markPredictionScored(id, { actualRuns, actualBucket, points }) {
    const { rows } = await this.pool.query(
      `UPDATE predictions
       SET actual_runs = $2, actual_bucket = $3, points = $4, scored = TRUE
       WHERE id = $1 RETURNING *`,
      [id, actualRuns, actualBucket, points]
    );
    return rows[0] || null;
  }

  async getUserPredictions(matchId, userId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM predictions WHERE match_id = $1 AND user_id = $2 ORDER BY created_at DESC LIMIT 30',
      [matchId, userId]
    );
    return rows;
  }

  async getLeaderboard(matchId) {
    const { rows } = await this.pool.query(
      `SELECT
         user_id AS "userId",
         MAX(user_name) AS name,
         COALESCE(SUM(points), 0)::INT AS points,
         COUNT(*)::INT AS predictions,
         SUM(CASE WHEN points = 10 THEN 1 ELSE 0 END)::INT AS "exactHits"
       FROM predictions
       WHERE match_id = $1
       GROUP BY user_id
       ORDER BY points DESC, "exactHits" DESC, name ASC
       LIMIT 50`,
      [matchId]
    );
    return rows.map((row, idx) => ({ rank: idx + 1, ...row }));
  }

  async addChatMessage({ matchId, userId, userName, text }) {
    const id = crypto.randomUUID();
    const { rows } = await this.pool.query(
      `INSERT INTO chat_messages (id, match_id, user_id, user_name, text)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING *`,
      [id, matchId, userId, userName, text]
    );
    return rows[0];
  }

  async getRecentChat(matchId, limit = 50) {
    const { rows } = await this.pool.query(
      `SELECT * FROM (
         SELECT * FROM chat_messages WHERE match_id = $1 ORDER BY created_at DESC LIMIT $2
       ) sub ORDER BY created_at ASC`,
      [matchId, limit]
    );
    return rows;
  }

  async saveInningsSummary({ matchId, cycle, innings, battingTeam, scoreLine, highlights }) {
    const id = crypto.randomUUID();
    const { rows } = await this.pool.query(
      `INSERT INTO innings_summaries (id, match_id, cycle, innings, batting_team, score_line, highlights)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
      [id, matchId, cycle, innings, battingTeam, scoreLine, JSON.stringify(highlights)]
    );
    return rows[0];
  }

  async getInningsSummaries(matchId) {
    const { rows } = await this.pool.query(
      'SELECT * FROM innings_summaries WHERE match_id = $1 ORDER BY created_at DESC LIMIT 4',
      [matchId]
    );
    return rows;
  }

  async savePushSubscription(matchId, subscription) {
    await this.pool.query(
      `INSERT INTO push_subscriptions (endpoint, match_id, keys_json)
       VALUES ($1, $2, $3)
       ON CONFLICT (endpoint) DO UPDATE SET match_id = EXCLUDED.match_id, keys_json = EXCLUDED.keys_json`,
      [subscription.endpoint, matchId, JSON.stringify(subscription.keys || {})]
    );
  }

  async getPushSubscriptions(matchId) {
    const { rows } = await this.pool.query(
      'SELECT endpoint, keys_json FROM push_subscriptions WHERE match_id = $1',
      [matchId]
    );
    return rows.map((r) => ({ endpoint: r.endpoint, keys: r.keys_json }));
  }
}

async function createStore(databaseUrl) {
  if (databaseUrl) {
    try {
      const pgStore = new PostgresStore(databaseUrl);
      await pgStore.init();
      console.log('[Store] Connected to PostgreSQL');
      return pgStore;
    } catch (err) {
      console.warn('[Store] PostgreSQL unavailable, falling back to local file store:', err.message);
    }
  }
  const fileStore = new FileStore();
  await fileStore.init();
  console.log('[Store] Using local JSON file store (./data/store.json)');
  return fileStore;
}

module.exports = { createStore, FileStore, PostgresStore };
