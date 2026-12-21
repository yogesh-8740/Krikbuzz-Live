/**
 * Web Push notification service for wicket alerts (Bonus).
 */

const config = require('../config');

class PushService {
  constructor(store) {
    this.store = store;
    this.enabled = false;
    this.webpush = null;

    if (config.vapidPublicKey && config.vapidPrivateKey) {
      try {
        this.webpush = require('web-push');
        this.webpush.setVapidDetails(
          config.vapidSubject,
          config.vapidPublicKey,
          config.vapidPrivateKey
        );
        this.enabled = true;
        console.log('[Push] Web Push wicket notifications enabled');
      } catch (err) {
        console.warn('[Push] web-push init skipped:', err.message);
      }
    }
  }

  getPublicKey() {
    return config.vapidPublicKey || null;
  }

  async notifyWicket(matchId, ball) {
    if (!this.enabled || !this.webpush) return;
    const subs = await this.store.getPushSubscriptions(matchId);
    if (!subs.length) return;

    const payload = JSON.stringify({
      title: `WICKET! ${ball.dismissed_batter || ball.batter} out!`,
      body: `${ball.bowler} strikes (${ball.wicket_type || 'out'}) in over ${ball.over_num - 1}.${ball.ball_in_over}`,
      matchId,
      seq: ball.seq,
    });

    await Promise.allSettled(
      subs.map((sub) => this.webpush.sendNotification(sub, payload))
    );
  }
}

module.exports = { PushService };
