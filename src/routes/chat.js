const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { moderateChatMessage } = require('../services/ai');

function createChatRouter({ store, pubsub, rateLimiter }) {
  const router = express.Router();

  // GET /api/matches/:id/chat
// POST /api/matches/:id/chat { text }
  router.post('/:id/chat', requireAuth, async (req, res) => {
    try {
      const matchId = req.params.id;
      const match = await store.getMatch(matchId);
      if (!match) {
        return res.status(404).json({ error: `Match '${matchId}' not found.` });
      }

      const text = String(req.body?.text || '').trim();
      if (!text) {
        return res.status(400).json({ error: 'Message text is required.' });
      }
      if (text.length > 300) {
        return res.status(400).json({ error: 'Message must be 300 characters or fewer.' });
      }

      // AI Moderation — blocks abuse with HTTP 422 (M5)
      const mod = await moderateChatMessage(text);
      if (!mod.allowed) {
        return res.status(422).json({
          error: mod.reason || 'Message blocked by moderation.',
          moderated: true,
        });
      }

      // Rate limit: max 5 accepted messages per 10 seconds (HTTP 429)
      const rl = await rateLimiter.check(req.user.id);
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSec || 10));
        return res.status(429).json({
          error: 'Rate limit exceeded: max 5 messages per 10 seconds.',
          retryAfterSec: rl.retryAfterSec,
        });
      }

      const message = await store.addChatMessage({
        matchId,
        userId: req.user.id,
        userName: req.user.name,
        text,
      });

      await pubsub.publish(matchId, {
        type: 'chat',
        message,
      });

      return res.status(201).json({ message });
    } catch (err) {
      console.error('[Chat] post error:', err);
      return res.status(500).json({ error: 'Failed to post chat message.' });
    }
  });

  return router;
}

module.exports = { createChatRouter };

   


