const express = require('express');
const { buildMatchFactSheet } = require('../engine/scorecard');
const { answerMatchQuestion } = require('../services/ai');

function createAskRouter({ store }) {
  const router = express.Router();

  // POST /api/matches/:id/ask { question } -> { answer }
  router.post('/:id/ask', async (req, res) => {
    try {
      const matchId = req.params.id;
      const match = await store.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const question = String(req.body?.question || '').trim();
      if (!question) {
        return res.status(400).json({ error: 'question is required.' });
      }
      if (question.length > 400) {
        return res.status(400).json({ error: 'Question must be 400 characters or fewer.' });
      }

      const allBalls = await store.getBallsSince(matchId, 0);
      const factSheet = buildMatchFactSheet(match, allBalls);
      const answer = await answerMatchQuestion(question, factSheet);

      return res.json({ answer });
    } catch (err) {
      console.error('[Ask] error:', err);
      return res.status(500).json({ error: 'Failed to answer match question.' });
    }
  });

  return router;
}

module.exports = { createAskRouter };
