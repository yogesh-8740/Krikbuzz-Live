const express = require('express');
const { VALID_BUCKETS, canPredictOver } = require('../engine/predictions');
const { requireAuth } = require('../middleware/auth');

function createPredictionsRouter({ store }) {
  const router = express.Router();

  // POST /api/matches/:id/predictions { innings, over, bucket }
  router.post('/:id/predictions', requireAuth, async (req, res) => {
    try {
      const matchId = req.params.id;
      const match = await store.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const innings = Number(req.body?.innings);
      const over = Number(req.body?.over);
      const bucket = String(req.body?.bucket || '').trim();

      if (!VALID_BUCKETS.includes(bucket)) {
        return res.status(400).json({
          error: `Invalid bucket '${bucket}'. Allowed values: ${VALID_BUCKETS.join(', ')}.`,
        });
      }

      const cycle = match.cycle || 1;
      const currentInnings = match.current_innings || 1;
      const allBalls = await store.getBallsSince(matchId, 0);
      const currentInnBalls = allBalls.filter(
        (b) => (b.cycle || 1) === cycle && b.innings === currentInnings
      );
      const startedMaxOver = currentInnBalls.reduce((max, b) => Math.max(max, b.over_num), 0);

      const check = canPredictOver({
        currentInnings,
        startedMaxOverInCurrentInnings: startedMaxOver,
        targetInnings: innings,
        targetOver: over,
      });

      if (!check.ok) {
        return res.status(409).json({ error: check.reason });
      }

      const prediction = await store.createPrediction({
        matchId,
        userId: req.user.id,
        userName: req.user.name,
        cycle,
        innings,
        overNum: over,
        bucket,
      });

      return res.status(201).json({ prediction });
    } catch (err) {
      if (err.code === 'DUPLICATE') {
        return res.status(409).json({ error: err.message });
      }
      console.error('[Predictions] create error:', err);
      return res.status(500).json({ error: 'Failed to submit prediction.' });
    }
  });

  // GET /api/matches/:id/predictions/me
  router.get('/:id/predictions/me', requireAuth, async (req, res) => {
    try {
      const predictions = await store.getUserPredictions(req.params.id, req.user.id);
      return res.json({ predictions });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to fetch predictions.' });
    }
  });

  // GET /api/matches/:id/leaderboard
  router.get('/:id/leaderboard', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) {
        return res.status(404).json({ error: 'Match not found.' });
      }
      const leaderboard = await store.getLeaderboard(req.params.id);
      return res.json({ leaderboard });
    } catch (err) {
      console.error('[Predictions] leaderboard error:', err);
      return res.status(500).json({ error: 'Failed to fetch leaderboard.' });
    }
  });

  return router;
}

module.exports = { createPredictionsRouter };
