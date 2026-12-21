const express = require('express');

function createHealthRouter({ config, wsHub }) {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      instance: config.instanceId,
      connectedClients: wsHub ? wsHub.getConnectedCount() : 0,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

module.exports = { createHealthRouter };
