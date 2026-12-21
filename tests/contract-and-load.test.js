/**
 * End-to-End Contract & 50-Client Realtime WebSocket Load Test.
 * Usage:
 *   BASE_URL=http://localhost:3000 node tests/contract-and-load.test.js
 *   BASE_URL=https://your-live-app.railway.app node tests/contract-and-load.test.js
 */

const assert = require('node:assert/strict');
const WebSocket = require('ws');

const BASE_URL = (process.env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
const WS_BASE = BASE_URL.replace(/^http/, 'ws');

async function req(path, opts = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (_) {}
  return { status: res.status, json, text };
}

async function run() {
  console.log(`\nRunning Krikbuzz Live Contract & Load Tests against ${BASE_URL}\n`);

  // 1. Health
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.json.status, 'ok');
  console.log('✓ GET /api/health -> { status: "ok" }');

  // 2. Auth signup + login + server-enforced roles
  const uniqueEmail = `fan_${Date.now()}@test.local`;
  const signup = await req('/api/auth/signup', {
    method: 'POST',
    body: JSON.stringify({ email: uniqueEmail, password: 'Password123!', name: 'Test Fan' }),
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.json.token);
  assert.equal(signup.json.user.role, 'fan');
  const fanToken = signup.json.token;

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: process.env.ADMIN_EMAIL || 'admin@krikbuzz.live',
      password: process.env.ADMIN_PASSWORD || 'AdminPass123!',
    }),
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.json.user.role, 'admin');
  const adminToken = adminLogin.json.token;
  console.log('✓ Auth signup/login + Bearer JWT roles verified');

  // 3. Admin-only /simulate enforcement
  const fanSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({}),
  });
  assert.equal(fanSim.status, 403);

  const adminSim = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({}),
  });
  assert.equal(adminSim.status, 201);
  assert.ok(adminSim.json.ball.seq >= 1);
  console.log(`✓ POST /api/matches/demo/simulate admin-only enforced (seq=${adminSim.json.ball.seq})`);

  // 4. Matches & balls replay REST
  const matches = await req('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.json.matches.some((m) => m.id === 'demo'));

  const ballsRes = await req(`/api/matches/demo/balls?since=${Math.max(0, adminSim.json.ball.seq - 1)}`);
  assert.equal(ballsRes.status, 200);
  assert.ok(Array.isArray(ballsRes.json.balls));
  assert.ok(ballsRes.json.balls.some((b) => b.seq === adminSim.json.ball.seq));
  console.log('✓ GET /api/matches & GET /api/matches/demo/balls?since= verified');

  // 5. Predictions: valid future over + duplicate rejection + leaderboard
  const demoMatch = matches.json.matches.find((m) => m.id === 'demo');
  const targetInnings = demoMatch.scorecard.currentInnings;
  const targetOver = Math.min(20, demoMatch.scorecard.currentOverNumber + 2);

  const pred1 = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: targetInnings, over: targetOver, bucket: '6-10' }),
  });
  assert.equal(pred1.status, 201);

  const predDup = await req('/api/matches/demo/predictions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ innings: targetInnings, over: targetOver, bucket: '11+' }),
  });
  assert.equal(predDup.status, 409);

  const lb = await req('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.ok(Array.isArray(lb.json.leaderboard));
  console.log('✓ Predictions locking, anti-duplicate (409), and leaderboard verified');

  // 6. Fan chat: AI moderation (422) + rate limit (5/10s -> 429)
  const toxic = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'You are a fucking idiot' }),
  });
  assert.equal(toxic.status, 422);

  for (let i = 1; i <= 5; i++) {
    const okChat = await req('/api/matches/demo/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${fanToken}` },
      body: JSON.stringify({ text: `Great shot #${i}!` }),
    });
    assert.equal(okChat.status, 201);
  }
  const rateLimited = await req('/api/matches/demo/chat', {
    method: 'POST',
    headers: { Authorization: `Bearer ${fanToken}` },
    body: JSON.stringify({ text: 'Message #6 should hit rate limit' }),
  });
  assert.equal(rateLimited.status, 429);
  console.log('✓ Fan chat moderation (422) and rate limit (429 after 5/10s) verified');

  // 7. Ask the match
  const ask = await req('/api/matches/demo/ask', {
    method: 'POST',
    body: JSON.stringify({ question: 'Who is the top scorer?' }),
  });
  assert.equal(ask.status, 200);
  assert.ok(typeof ask.json.answer === 'string' && ask.json.answer.length > 5);
  console.log(`✓ POST /api/matches/demo/ask -> "${ask.json.answer.slice(0, 75)}..."`);

  // 8. Realtime load test: 50 concurrent WS clients receive live ball within < 1000ms
  const currentSeq = adminSim.json.ball.seq;
// 8. Realtime load test: 50 concurrent WS clients receive live ball within < 1000ms
  const CLIENT_COUNT = 50;
  const clients = [];
  const receivedByClient = Array.from({ length: CLIENT_COUNT }, () => new Map());

  await Promise.all(
    Array.from({ length: CLIENT_COUNT }, (_, idx) => {
      return new Promise((resolve, reject) => {
        const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${adminSim.json.ball.seq}`);
        clients.push(ws);
        ws.on('open', resolve);
        ws.on('error', reject);
        ws.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'ball') {
            receivedByClient[idx].set(msg.seq, Date.now());
          }
        });
      });
    })
  );

  // Brief pause so all 50 sockets finish initial replay_complete before trigger
  await new Promise((r) => setTimeout(r, 150));

  const triggerTime = Date.now();
  const simLive = await req('/api/matches/demo/simulate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({}),
  });
  const expectedSeq = simLive.json.ball.seq;

  await new Promise((r) => setTimeout(r, 950));
  let maxLatency = 0;
  for (let i = 0; i < CLIENT_COUNT; i++) {
    const ts = receivedByClient[i].get(expectedSeq);
    assert.ok(ts, `Client ${i} did not receive ball seq=${expectedSeq} within 950ms`);
    maxLatency = Math.max(maxLatency, ts - triggerTime);
  }
  assert.ok(maxLatency < 1000, `Expected <1000ms fan-out, got ${maxLatency}ms`);
  console.log(`✓ 50 concurrent WS clients received ball seq=${expectedSeq} (max latency: ${maxLatency}ms)`);

  clients.forEach((ws) => ws.close());

  // 9. Reconnect replay verification
  const replayFrom = Math.max(0, expectedSeq - 2);
  const replayedSeqs = await new Promise((resolve, reject) => {
    const seqs = [];
    const ws = new WebSocket(`${WS_BASE}/ws?matchId=demo&since=${replayFrom}`);
    ws.on('error', reject);
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === 'ball') seqs.push(msg.seq);
      if (msg.type === 'replay_complete') {
        ws.close();
        resolve(seqs);
      }
    });
  });

  assert.ok(replayedSeqs.length >= 2);
  for (let i = 1; i < replayedSeqs.length; i++) {
    assert.ok(replayedSeqs[i] > replayedSeqs[i - 1], 'Replayed seqs must be strictly increasing');
  }
  console.log(`✓ Reconnect replay with since=${replayFrom} delivered ordered seqs: [${replayedSeqs.join(', ')}]`);

  console.log('\nALL CONTRACT & 50-CLIENT REALTIME TESTS PASSED!\n');
}

run().catch((err) => {
  console.error('\nTEST FAILED:', err);
  process.exit(1);
});
