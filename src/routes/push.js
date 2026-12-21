const express = require('express');

function createPushRouter({ store, pushService }) {
  const router = express.Router();

  router.get('/vapid-public-key', (_req, res) => {
    res.json({
      enabled: pushService.enabled,
      publicKey: pushService.getPublicKey(),
    });
  });

  router.post('/subscribe', async (req, res) => {
    try {
      const { matchId = 'demo', subscription } = req.body || {};
      if (!subscription || !subscription.endpoint) {
        return res.status(400).json({ error: 'Valid PushSubscription is required.' });
      }
      await store.savePushSubscription(matchId, subscription);
      return res.status(201).json({ subscribed: true });
    } catch (err) {
      return res.status(500).json({ error: 'Failed to save push subscription.' });
    }
  });

  return router;
}

module.exports = { createPushRouter };
