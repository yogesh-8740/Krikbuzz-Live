const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const {
  formatOvers,
  computeRunRate,
  computeScorecard,
  buildMatchFactSheet,
} = require('../src/engine/scorecard');
const {
  runsToBucket,
  scorePrediction,
  canPredictOver,
} = require('../src/engine/predictions');
const { ChatRateLimiter } = require('../src/middleware/rateLimit');
const { fallbackAskMatch, moderateChatMessage } = require('../src/services/ai');
const { FileStore } = require('../src/db/store');
const { MatchSimulator } = require('../src/engine/simulator');

test('Scorecard math counts legal balls only for overs and calculates run rate accurately', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(computeRunRate(18, 12), 9);

  const match = {
    id: 'demo',
    title: 'IND vs AUS',
    team_a: 'India',
    team_b: 'Australia',
    venue: 'Wankhede',
    status: 'live',
    cycle: 1,
    current_innings: 1,
  };

  const balls = [
    { seq: 1, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 4, extras: 0, extra_type: null, is_legal: true, is_wicket: false },
    { seq: 2, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 0, extras: 1, extra_type: 'WD', is_legal: false, is_wicket: false },
    { seq: 3, cycle: 1, innings: 1, over_num: 1, ball_in_over: 2, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 6, extras: 0, extra_type: null, is_legal: true, is_wicket: false },
    { seq: 4, cycle: 1, innings: 1, over_num: 1, ball_in_over: 3, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 0, extras: 0, extra_type: null, is_legal: true, is_wicket: true, wicket_type: 'bowled', dismissed_batter: 'R. Sharma' },
  ];

  const sc = computeScorecard(match, balls);
  assert.equal(sc.runs, 11);
  assert.equal(sc.wickets, 1);
  assert.equal(sc.legalBalls, 3);
  assert.equal(sc.overs, '0.3');
  assert.equal(sc.runRate, 22);
});

test('Prediction buckets, locking, and 10/3/0 scoring rules work accurately', () => {
  assert.equal(runsToBucket(0), '0-5');
  assert.equal(runsToBucket(5), '0-5');
  assert.equal(runsToBucket(6), '6-10');
  assert.equal(runsToBucket(10), '6-10');
  assert.equal(runsToBucket(11), '11+');

  assert.deepEqual(scorePrediction('0-5', 4), { actualBucket: '0-5', points: 10 });
  assert.deepEqual(scorePrediction('0-5', 8), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePrediction('0-5', 14), { actualBucket: '11+', points: 0 });
  assert.deepEqual(scorePrediction('6-10', 14), { actualBucket: '11+', points: 3 });
  assert.deepEqual(scorePrediction('11+', 15), { actualBucket: '11+', points: 10 });

  assert.equal(
    canPredictOver({ currentInnings: 1, startedMaxOverInCurrentInnings: 3, targetInnings: 1, targetOver: 3 }).ok,
    false
  );
  assert.equal(
    canPredictOver({ currentInnings: 1, startedMaxOverInCurrentInnings: 3, targetInnings: 1, targetOver: 4 }).ok,
    true
  );
  assert.equal(
    canPredictOver({ currentInnings: 2, startedMaxOverInCurrentInnings: 1, targetInnings: 1, targetOver: 20 }).ok,
    false
  );
});

test('Chat rate limiter allows 5 messages per 10 seconds and blocks the 6th', async () => {
  const rl = new ChatRateLimiter({ limit: 5, windowMs: 10000 });
  for (let i = 0; i < 5; i++) {
    const res = await rl.check('user-1');
    assert.equal(res.allowed, true);
  }
  const blocked = await rl.check('user-1');
  assert.equal(blocked.allowed, false);
});

test('AI moderation blocks abuse and allows normal fan banter', async () => {
  const clean = await moderateChatMessage('What a massive six by Kohli! Come on India!');
  assert.equal(clean.allowed, true);

  const toxic = await moderateChatMessage('You are a fucking idiot, shut the hell up');
  assert.equal(toxic.allowed, false);
});

test('Grounded Ask the match answers stored stats and refuses unknown questions', () => {
  const match = { id: 'demo', title: 'IND vs AUS', team_a: 'India', team_b: 'Australia', venue: 'Wankhede', cycle: 1, current_innings: 1 };
  const balls = [
    { seq: 1, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, batting_team: 'India', bowling_team: 'Australia', batter: 'V. Kohli', bowler: 'M. Starc', runs_off_bat: 6, extras: 0, extra_type: null, is_legal: true, is_wicket: false },
    { seq: 2, cycle: 1, innings: 1, over_num: 1, ball_in_over: 2, batting_team: 'India', bowling_team: 'Australia', batter: 'V. Kohli', bowler: 'M. Starc', runs_off_bat: 4, extras: 0, extra_type: null, is_legal: true, is_wicket: false },
  ];
  const factSheet = buildMatchFactSheet(match, balls);

  const topAns = fallbackAskMatch('Who is the top scorer?', factSheet);
  assert.match(topAns, /V\. Kohli/);
  assert.match(topAns, /10 runs/);

  const unknownAns = fallbackAskMatch('What is the humidity and ticket price?', factSheet);
  assert.match(unknownAns, /does not contain information/i);
});

test('Simulator generates strictly monotonic seq numbers and replays cleanly with since', async () => {
  const tmpFile = path.join(os.tmpdir(), `krikbuzz-test-${Date.now()}.json`);
  const store = new FileStore(tmpFile);
  await store.init();
  await store.upsertMatch({ id: 'demo', title: 'IND vs AUS', team_a: 'India', team_b: 'Australia' });

  const emitted = [];
  const sim = new MatchSimulator({
    store,
    onBallCreated: async (_matchId, ball) => emitted.push(ball),
  });

  for (let i = 0; i < 8; i++) {
    await sim.emitNextBall('demo');
  }

  assert.equal(emitted.length, 8);
  assert.deepEqual(
    emitted.map((b) => b.seq),
    [1, 2, 3, 4, 5, 6, 7, 8]
  );

  const replayed = await store.getBallsSince('demo', 5);
  assert.deepEqual(
    replayed.map((b) => b.seq),
    [6, 7, 8]
  );

  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
});


test('Simulator handles 10-wicket all-out transitions from innings 1 to 2 with monotonic seq', async () => {
  const tmpFile = path.join(os.tmpdir(), `krikbuzz-inn-${Date.now()}.json`);
  const store = new FileStore(tmpFile);
  await store.init();
  await store.upsertMatch({ id: 'demo', title: 'IND vs AUS', team_a: 'India', team_b: 'Australia' });

  const sim = new MatchSimulator({ store });
  for (let i = 0; i < 10; i++) {
    await sim.emitNextBall('demo', { is_wicket: true, wicket_type: 'bowled', runs_off_bat: 0, extras: 0, is_legal: true });
  }

  const match = await store.getMatch('demo');
  assert.equal(match.current_innings, 2);
  assert.equal(match.cycle, 1);

  const nextBall = await sim.emitNextBall('demo', { runs_off_bat: 4, extras: 0, is_legal: true });
  assert.equal(nextBall.innings, 2);
  assert.equal(nextBall.seq, 11);

  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
});

test('Simulator loops to next cycle on chase win while keeping seq strictly increasing', async () => {
  const tmpFile = path.join(os.tmpdir(), `krikbuzz-chase-${Date.now()}.json`);
  const store = new FileStore(tmpFile);
  await store.init();
  await store.upsertMatch({ id: 'demo', title: 'IND vs AUS', team_a: 'India', team_b: 'Australia' });

  const sim = new MatchSimulator({ store });
  // Score 6 in innings 1, then get all out in 10 wickets
  await sim.emitNextBall('demo', { runs_off_bat: 6, extras: 0, is_legal: true });
  for (let i = 0; i < 10; i++) {
    await sim.emitNextBall('demo', { is_wicket: true, wicket_type: 'caught', runs_off_bat: 0, extras: 0, is_legal: true });
  }

  // Chase target (7 runs) with two fours in innings 2
  await sim.emitNextBall('demo', { runs_off_bat: 4, extras: 0, is_legal: true });
  await sim.emitNextBall('demo', { runs_off_bat: 4, extras: 0, is_legal: true });

  const matchAfterChase = await store.getMatch('demo');
  assert.equal(matchAfterChase.cycle, 2);
  assert.equal(matchAfterChase.current_innings, 1);

  const newCycleBall = await sim.emitNextBall('demo', { runs_off_bat: 1, extras: 0, is_legal: true });
  assert.equal(newCycleBall.cycle, 2);
  assert.equal(newCycleBall.seq, 14);

  if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
});

test('Scorecard computes fall of wickets and handles mixed wides/no-balls accurately', () => {
  const match = {
    id: 'demo', title: 'IND vs AUS', team_a: 'India', team_b: 'Australia',
    venue: 'Wankhede', status: 'live', cycle: 1, current_innings: 1,
  };
  const balls = [
    { seq: 1, cycle: 1, innings: 1, over_num: 1, ball_in_over: 0, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 0, extras: 1, extra_type: 'WD', is_legal: false, is_wicket: false },
    { seq: 2, cycle: 1, innings: 1, over_num: 1, ball_in_over: 0, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 4, extras: 1, extra_type: 'NB', is_legal: false, is_wicket: false },
    { seq: 3, cycle: 1, innings: 1, over_num: 1, ball_in_over: 1, batting_team: 'India', bowling_team: 'Australia', batter: 'R. Sharma', bowler: 'M. Starc', runs_off_bat: 0, extras: 0, extra_type: null, is_legal: true, is_wicket: true, wicket_type: 'lbw', dismissed_batter: 'R. Sharma' },
  ];

  const sc = computeScorecard(match, balls);
  assert.equal(sc.runs, 6);
  assert.equal(sc.legalBalls, 1);
  assert.equal(sc.overs, '0.1');
  assert.equal(sc.wickets, 1);
  assert.equal(sc.innings1.fallOfWickets.length, 1);
  assert.equal(sc.innings1.fallOfWickets[0].score, '6/1');
});
