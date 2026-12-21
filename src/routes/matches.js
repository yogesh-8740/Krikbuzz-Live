const express = require('express');
const { computeScorecard } = require('../engine/scorecard');
const { requireAuth, requireAdmin } = require('../middleware/auth');

function createMatchesRouter({ store, simulator }) {
  const router = express.Router();

  // GET /api/matches
  router.get('/', async (_req, res) => {
    try {
      const matches = await store.getMatches();
      const enriched = await Promise.all(
        matches.map(async (m) => {
          const balls = await store.getBallsSince(m.id, 0);
          const scorecard = computeScorecard(m, balls);
          const summaries = await store.getInningsSummaries(m.id);
          return {
            id: m.id,
            title: m.title,
            teamA: m.team_a,
            teamB: m.team_b,
            venue: m.venue,
            format: m.format,
            status: m.status,
            scorecard,
            inningsSummaries: summaries,
          };
        })
      );
      res.json({ matches: enriched });
    } catch (err) {
      console.error('[Matches] list error:', err);
      res.status(500).json({ error: 'Failed to load matches.' });
    }
  });

  // GET /api/matches/:id/balls?since=<seq>
  router.get('/:id/balls', async (req, res) => {
    try {
      const matchId = req.params.id;
      const match = await store.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      const rawSince = req.query.since;
      const sinceSeq = rawSince !== undefined && rawSince !== '' && !Number.isNaN(Number(rawSince))
        ? Math.max(0, Math.floor(Number(rawSince)))
        : 0;
      const balls = await store.getBallsSince(matchId, sinceSeq);
      return res.json({ balls });
    } catch (err) {
      console.error('[Matches] balls error:', err);
      return res.status(500).json({ error: 'Failed to fetch balls.' });
    }
  });

  // GET /api/matches/:id/scorecard
  router.get('/:id/scorecard', async (req, res) => {
    try {
      const match = await store.getMatch(req.params.id);
      if (!match) return res.status(404).json({ error: 'Match not found.' });
      const balls = await store.getBallsSince(match.id, 0);
      const scorecard = computeScorecard(match, balls);
      const inningsSummaries = await store.getInningsSummaries(match.id);
      return res.json({ scorecard, inningsSummaries });
    } catch (err) {
      console.error('[Matches] scorecard error:', err);
      return res.status(500).json({ error: 'Failed to compute scorecard.' });
    }
  });

  // POST /api/matches/:id/simulate — admin only (M1)
  router.post('/:id/simulate', requireAuth, requireAdmin, async (req, res) => {
    try {
      const matchId = req.params.id;
      const match = await store.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }
      const override = req.body && Object.keys(req.body).length > 0 ? req.body : null;
      const ball = await simulator.emitNextBall(matchId, override);
      const balls = await store.getBallsSince(matchId, 0);
      const updatedMatch = await store.getMatch(matchId);
      const scorecard = computeScorecard(updatedMatch, balls);
      return res.status(201).json({ ball, scorecard });
    } catch (err) {
      console.error('[Matches] simulate error:', err);
      return res.status(500).json({ error: 'Failed to simulate ball.' });
    }
  });

  return router;
}

module.exports = { createMatchesRouter };
