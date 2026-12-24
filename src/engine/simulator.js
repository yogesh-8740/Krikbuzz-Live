/**
 * Always-live T20 Cricket Ball Simulator for match `demo`.
 * Generates realistic deliveries every ~2.8s, handles strike rotation,
 * legal vs illegal deliveries, wickets, innings transitions, and infinite looping
 * while keeping `seq` strictly monotonically increasing forever.
 */

const TEAMS = {
  IND: {
    name: 'India',
    batters: [
      'R. Sharma', 'Y. Jaiswal', 'V. Kohli', 'S. Yadav', 'R. Pant',
      'H. Pandya', 'R. Jadeja', 'A. Patel', 'K. Yadav', 'J. Bumrah', 'M. Siraj',
    ],
    bowlers: ['J. Bumrah', 'M. Siraj', 'H. Pandya', 'A. Patel', 'K. Yadav', 'R. Jadeja'],
  },
  AUS: {
    name: 'Australia',
    batters: [
      'T. Head', 'M. Marsh', 'S. Smith', 'G. Maxwell', 'M. Stoinis',
      'T. David', 'J. Inglis', 'P. Cummins', 'M. Starc', 'A. Zampa', 'J. Hazlewood',
    ],
    bowlers: ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell', 'M. Stoinis'],
  },
};

const WICKET_TYPES = ['caught', 'bowled', 'lbw', 'caught behind', 'run out'];

function pickWeightedOutcome(override) {
  if (override && typeof override === 'object') {
    return {
      runsOffBat: Number(override.runs_off_bat ?? override.runsOffBat ?? 0),
      extras: Number(override.extras ?? 0),
      extraType: override.extra_type ?? override.extraType ?? null,
      isLegal: override.is_legal !== undefined ? Boolean(override.is_legal) : !(override.extra_type === 'WD' || override.extra_type === 'NB'),
      isWicket: Boolean(override.is_wicket ?? override.isWicket ?? false),
      wicketType: override.wicket_type ?? override.wicketType ?? null,
    };
  }

  const r = Math.random();
  if (r < 0.30) return { runsOffBat: 0, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.62) return { runsOffBat: 1, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.72) return { runsOffBat: 2, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.74) return { runsOffBat: 3, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.85) return { runsOffBat: 4, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.91) return { runsOffBat: 6, extras: 0, extraType: null, isLegal: true, isWicket: false, wicketType: null };
  if (r < 0.94) return { runsOffBat: 0, extras: 1, extraType: 'WD', isLegal: false, isWicket: false, wicketType: null };
  if (r < 0.96) return { runsOffBat: 1, extras: 1, extraType: 'NB', isLegal: false, isWicket: false, wicketType: null };
  return {
    runsOffBat: 0,
    extras: 0,
    extraType: null,
    isLegal: true,
    isWicket: true,
    wicketType: WICKET_TYPES[Math.floor(Math.random() * WICKET_TYPES.length)],
  };
}

class MatchSimulator {
  constructor({ store, onBallCreated, onOverCompleted, onInningsCompleted, intervalMs = 2800 }) {
    this.store = store;
    this.onBallCreated = onBallCreated;
    this.onOverCompleted = onOverCompleted;
    this.onInningsCompleted = onInningsCompleted;
    this.intervalMs = intervalMs;
    this.timer = null;
    this.running = false;
    this._ticking = false;
    this.stateByMatch = new Map();
  }

  async _getOrInitState(matchId) {
    if (this.stateByMatch.has(matchId)) {
      return this.stateByMatch.get(matchId);
    }
    const match = await this.store.getMatch(matchId);
    if (!match) return null;

    const existingBalls = await this.store.getBallsSince(matchId, 0);
    const cycle = match.cycle || 1;
    const innings = match.current_innings || 1;
    const innBalls = existingBalls.filter((b) => (b.cycle || 1) === cycle && b.innings === innings);

    const legalBalls = innBalls.filter((b) => b.is_legal).length;
    const wickets = innBalls.filter((b) => b.is_wicket).length;
    const battingKey = innings === 1 ? 'IND' : 'AUS';
    const bowlingKey = innings === 1 ? 'AUS' : 'IND';
    const batters = TEAMS[battingKey].batters;

    const state = {
      cycle,
      innings,
      legalBalls,
      wickets,
      strikerIdx: Math.min(wickets, batters.length - 1),
      nonStrikerIdx: Math.min(wickets + 1, batters.length - 1),
      nextBatterIdx: Math.min(wickets + 2, batters.length),
      targetRuns: null,
      runsInInnings: innBalls.reduce((s, b) => s + b.runs_off_bat + b.extras, 0),
      innings1Runs: existingBalls
        .filter((b) => (b.cycle || 1) === cycle && b.innings === 1)
        .reduce((s, b) => s + b.runs_off_bat + b.extras, 0),
    };
    if (innings === 2) {
      state.targetRuns = state.innings1Runs + 1;
    }
    this.stateByMatch.set(matchId, state);
    return state;
  }

  async emitNextBall(matchId = 'demo', override = null) {
    const match = await this.store.getMatch(matchId);
    if (!match) {
      throw new Error(`Match '${matchId}' not found`);
    }
    const state = await this._getOrInitState(matchId);

    const battingKey = state.innings === 1 ? 'IND' : 'AUS';
    const bowlingKey = state.innings === 1 ? 'AUS' : 'IND';
    const battingTeam = TEAMS[battingKey];
    const bowlingTeam = TEAMS[bowlingKey];

    const overNum = Math.floor(state.legalBalls / 6) + 1;
    const bowler = bowlingTeam.bowlers[(overNum - 1) % bowlingTeam.bowlers.length];
    const batter = battingTeam.batters[state.strikerIdx] || battingTeam.batters[battingTeam.batters.length - 1];
    const nonStriker = battingTeam.batters[state.nonStrikerIdx] || battingTeam.batters[0];

    const outcome = pickWeightedOutcome(override);

    if (outcome.isLegal) {
      state.legalBalls += 1;
    }
    const ballInOver = outcome.isLegal
      ? ((state.legalBalls - 1) % 6) + 1
      : (state.legalBalls % 6);

    const ballRuns = outcome.runsOffBat + outcome.extras;
    state.runsInInnings += ballRuns;

    let dismissedBatter = null;
    if (outcome.isWicket) {
      state.wickets += 1;
      dismissedBatter = batter;
      if (state.nextBatterIdx < battingTeam.batters.length) {
        state.strikerIdx = state.nextBatterIdx;
        state.nextBatterIdx += 1;
      }
    } else if (outcome.runsOffBat % 2 === 1) {
      // Rotate strike on odd runs off the bat
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
    }

    const overJustFinished = outcome.isLegal && state.legalBalls % 6 === 0;
    if (overJustFinished) {
      // Rotate strike at end of over
      const tmp = state.strikerIdx;
      state.strikerIdx = state.nonStrikerIdx;
      state.nonStrikerIdx = tmp;
    }

    const ball = await this.store.appendBall({
      match_id: matchId,
      cycle: state.cycle,
      innings: state.innings,
      over_num: overNum,
      ball_in_over: ballInOver,
      batting_team: battingTeam.name,
      bowling_team: bowlingTeam.name,
      batter,
      non_striker: nonStriker,
      bowler,
      runs_off_bat: outcome.runsOffBat,
      extras: outcome.extras,
      extra_type: outcome.extraType,
      is_legal: outcome.isLegal,
      is_wicket: outcome.isWicket,
      wicket_type: outcome.wicketType,
      dismissed_batter: dismissedBatter,
      commentary: null,
    });

    if (this.onBallCreated) {
      await this.onBallCreated(matchId, ball);
    }

    if (overJustFinished && this.onOverCompleted) {
      await this.onOverCompleted(matchId, state.cycle, state.innings, overNum);
    }

    // Check innings / match completion
    const chaseWon = state.innings === 2 && state.targetRuns !== null && state.runsInInnings >= state.targetRuns;
    const inningsOver = state.wickets >= 10 || state.legalBalls >= 120 || chaseWon;

    if (inningsOver) {
      const finishedInnings = state.innings;
      const finishedCycle = state.cycle;
      const finishedTeam = battingTeam.name;
      const finishedScore = `${state.runsInInnings}/${state.wickets}`;

      if (finishedInnings === 1) {
        state.innings1Runs = state.runsInInnings;
        state.innings = 2;
        state.targetRuns = state.innings1Runs + 1;
        state.legalBalls = 0;
        state.wickets = 0;
        state.runsInInnings = 0;
        state.strikerIdx = 0;
        state.nonStrikerIdx = 1;
        state.nextBatterIdx = 2;
        await this.store.updateMatchState(matchId, { cycle: state.cycle, current_innings: 2 });
      } else {
        // Loop forever: start a new cycle with innings 1, keeping seq strictly monotonic
        state.cycle += 1;
        state.innings = 1;
        state.targetRuns = null;
        state.innings1Runs = 0;
        state.legalBalls = 0;
        state.wickets = 0;
        state.runsInInnings = 0;
        state.strikerIdx = 0;
        state.nonStrikerIdx = 1;
        state.nextBatterIdx = 2;
        await this.store.updateMatchState(matchId, { cycle: state.cycle, current_innings: 1 });
      }

      if (this.onInningsCompleted) {
        await this.onInningsCompleted(matchId, finishedCycle, finishedInnings, finishedTeam, finishedScore);
      }
    }

    return ball;
  }

  start(matchId = 'demo') {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(async () => {
      if (this._ticking) return;
      this._ticking = true;
      try {
        await this.emitNextBall(matchId);
      } catch (err) {
        console.error('[Simulator] tick error:', err.message);
      } finally {
        this._ticking = false;
      }
    }, this.intervalMs);
    if (this.timer.unref) this.timer.unref();
    console.log(`[Simulator] Started always-live match '${matchId}' (${this.intervalMs}ms/ball)`);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.running = false;
  }
}

module.exports = { MatchSimulator, TEAMS };
