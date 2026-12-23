const http = require('http');
const path = require('path');
const express = require('express');
const cors = require('cors');

const config = require('./config');
const { createStore } = require('./db/store');
const { seedDatabase } = require('./db/seed');
const { PubSubService } = require('./services/pubsub');
const { WebSocketHub } = require('./services/wsHub');
const { PushService } = require('./services/push');
const { ChatRateLimiter } = require('./middleware/rateLimit');
const { MatchSimulator } = require('./engine/simulator');
const { scorePrediction } = require('./engine/predictions');
const { buildMatchFactSheet } = require('./engine/scorecard');
const { generateBallCommentary, generateInningsSummary } = require('./services/ai');

const { createHealthRouter } = require('./routes/health');
const { createAuthRouter } = require('./routes/auth');
const { createMatchesRouter } = require('./routes/matches');
const { createPredictionsRouter } = require('./routes/predictions');
const { createChatRouter } = require('./routes/chat');
const { createAskRouter } = require('./routes/ask');
const { createPushRouter } = require('./routes/push');

async function startServer() {
  const store = await createStore(config.databaseUrl);
  await seedDatabase(store);

  const pubsub = new PubSubService(config.redisUrl);
  await pubsub.init();

  const pushService = new PushService(store);
  const rateLimiter = new ChatRateLimiter({
    redisClient: pubsub.getRedisClient(),
    limit: 5,
    windowMs: 10000,
  });

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const wsHub = new WebSocketHub({ server, store, pubsub });

  const simulator = new MatchSimulator({
    store,
    intervalMs: config.simulatorIntervalMs,

    // 1. Broadcast every ball IMMEDIATELY (never blocked by AI commentary)
    onBallCreated: async (matchId, ball) => {
      pubsub.cacheBall(matchId, ball).catch(() => {});
      await pubsub.publish(matchId, { type: 'ball', ...ball });

      // Async non-blocking AI commentary (M6a)
      generateBallCommentary(ball)
        .then(async (commentary) => {
          await store.updateBallCommentary(matchId, ball.seq, commentary);
          await pubsub.publish(matchId, {
            type: 'commentary',
            matchId,
            seq: ball.seq,
            commentary,
          });
        })
        .catch((err) => console.warn('[AI] Async commentary error:', err.message));

      // Async Web Push alert on wicket (Bonus)
      if (ball.is_wicket) {
        pushService.notifyWicket(matchId, ball).catch(() => {});
      }
    },

    // 2. Score over predictions automatically when 6th legal ball completes (M4)
    onOverCompleted: async (matchId, cycle, innings, overNum) => {
      try {
        const overBalls = await store.getOverBalls(matchId, cycle, innings, overNum);
        const totalRuns = overBalls.reduce((sum, b) => sum + (b.runs_off_bat || 0) + (b.extras || 0), 0);
        const pending = await store.getUnscoredPredictionsForOver(matchId, cycle, innings, overNum);

        for (const pred of pending) {
          const { actualBucket, points } = scorePrediction(pred.bucket, totalRuns);
          await store.markPredictionScored(pred.id, {
            actualRuns: totalRuns,
            actualBucket,
            points,
          });
        }

        if (pending.length > 0) {
          const leaderboard = await store.getLeaderboard(matchId);
          await pubsub.publish(matchId, {
            type: 'leaderboard',
            matchId,
            innings,
            over: overNum,
            actualRuns: totalRuns,
            leaderboard,
          });
        }
      } catch (err) {
        console.error('[Predictions] Over scoring error:', err.message);
      }
    },

    // 3. AI Innings Summary with 3 highlights when an innings completes (G2)
    onInningsCompleted: async (matchId, cycle, innings, battingTeam, scoreLine) => {
      try {
        const match = await store.getMatch(matchId);
        const allBalls = await store.getBallsSince(matchId, 0);
        const factSheet = buildMatchFactSheet({ ...match, cycle, current_innings: innings }, allBalls);
        const highlights = await generateInningsSummary(factSheet, innings);
        const summary = await store.saveInningsSummary({
          matchId,
          cycle,
          innings,
          battingTeam,
          scoreLine,
          highlights,
        });
        await pubsub.publish(matchId, {
          type: 'innings_summary',
          summary,
        });
      } catch (err) {
        console.error('[AI] Innings summary error:', err.message);
      }
    },
  });

  // Mount required API routes
  app.use('/api', createHealthRouter({ config, wsHub }));
  app.use('/api/auth', createAuthRouter({ store }));
  app.use('/api/matches', createMatchesRouter({ store, simulator }));
  app.use('/api/matches', createPredictionsRouter({ store }));
  app.use('/api/matches', createChatRouter({ store, pubsub, rateLimiter }));
  app.use('/api/matches', createAskRouter({ store }));
  app.use('/api/push', createPushRouter({ store, pushService }));

  // Serve mobile-first PWA client from /public
  const publicDir = path.join(__dirname, '..', 'public');
  app.use(express.static(publicDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  // Start always-live demo simulator (runs on api-1 only in multi-instance setups)
  if (config.enableSimulator) {
    simulator.start('demo');
  }

  server.listen(config.port, () => {
    console.log(`[Krikbuzz Live] (${config.instanceId}) listening on http://localhost:${config.port}`);
  });

  return { app, server, wsHub, simulator, store };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[Server] Fatal startup error:', err);
    process.exit(1);
  });
}

module.exports = { startServer };
