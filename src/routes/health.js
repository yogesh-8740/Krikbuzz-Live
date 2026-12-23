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

  router.get('/metrics', (_req, res) => {
    const mem = process.memoryUsage();
    res.json({
      status: 'ok',
      instance: config.instanceId,
      connectedClients: wsHub ? wsHub.getConnectedCount() : 0,
      uptimeSec: Math.round(process.uptime()),
      memoryMB: Number((mem.rss / 1024 / 1024).toFixed(1)),
      redisEnabled: Boolean(config.redisUrl),
      nodeVersion: process.version,
      timestamp: new Date().toISOString(),
    });
  });

  return router;
}

module.exports = { createHealthRouter };
