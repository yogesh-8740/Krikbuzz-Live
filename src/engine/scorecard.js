/**
 * Pure deterministic cricket scorecard & grounded Fact Sheet engine.
 * Every number is computed strictly from stored ball records — zero approximations.
 */

function formatOvers(legalBalls) {
  const completed = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completed}.${rem}`;
}

function computeRunRate(runs, legalBalls) {
  if (legalBalls <= 0) return 0;
  return Number(((runs * 6) / legalBalls).toFixed(2));
}

function computeInningsStats(balls) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = 0;
  let fours = 0;
  let sixes = 0;

  const batters = new Map();
  const bowlers = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  for (const b of balls) {
    const ballRuns = (b.runs_off_bat || 0) + (b.extras || 0);
    runs += ballRuns;
    extras += b.extras || 0;
    if (b.is_legal) legalBalls += 1;
    if (b.runs_off_bat === 4) fours += 1;
    if (b.runs_off_bat === 6) sixes += 1;

    // Batter stats
    if (!batters.has(b.batter)) {
      batters.set(b.batter, {
        name: b.batter,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        out: false,
        dismissal: null,
      });
    }
    const bat = batters.get(b.batter);
    bat.runs += b.runs_off_bat || 0;
    // Wides do not count as a ball faced; legal balls & no-balls do
    if (b.is_legal || b.extra_type === 'NB') {
      bat.balls += 1;
    }
    if (b.runs_off_bat === 4) bat.fours += 1;
    if (b.runs_off_bat === 6) bat.sixes += 1;

    // Bowler stats
    if (!bowlers.has(b.bowler)) {
      bowlers.set(b.bowler, {
        name: b.bowler,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
      });
    }
    const bowl = bowlers.get(b.bowler);
    if (b.is_legal) bowl.legalBalls += 1;
    if (b.extra_type !== 'BYE' && b.extra_type !== 'LB') {
      bowl.runsConceded += ballRuns;
    }

    // Over aggregation (1-indexed over number)
    const overNum = b.over_num;
    if (!oversMap.has(overNum)) {
      oversMap.set(overNum, {
        over: overNum,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        completed: false,
      });
    }
    const ov = oversMap.get(overNum);
    ov.runs += ballRuns;
    if (b.is_legal) ov.legalBalls += 1;
    if (ov.legalBalls >= 6) ov.completed = true;

    if (b.is_wicket) {
      wickets += 1;
      ov.wickets += 1;
      if (b.wicket_type !== 'run out') {
        bowl.wickets += 1;
      }
      const dismissedName = b.dismissed_batter || b.batter;
      if (!batters.has(dismissedName)) {
        batters.set(dismissedName, {
          name: dismissedName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          out: true,
          dismissal: `${b.wicket_type || 'out'} b ${b.bowler}`,
        });
      } else {
        const dBat = batters.get(dismissedName);
        dBat.out = true;
        dBat.dismissal = `${b.wicket_type || 'out'} b ${b.bowler}`;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: `${runs}/${wickets}`,
        over: formatOvers(legalBalls),
        batter: dismissedName,
        bowler: b.bowler,
        type: b.wicket_type || 'out',
      });
    }
  }

  const battingCard = Array.from(batters.values())
    .map((x) => ({
      ...x,
      strikeRate: x.balls > 0 ? Number(((x.runs / x.balls) * 100).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const bowlingCard = Array.from(bowlers.values())
    .map((x) => ({
      name: x.name,
      overs: formatOvers(x.legalBalls),
      legalBalls: x.legalBalls,
      runs: x.runsConceded,
      wickets: x.wickets,
      economy: computeRunRate(x.runsConceded, x.legalBalls),
    }))
    .sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  const overSummaries = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);

  const lastBall = balls.length > 0 ? balls[balls.length - 1] : null;
  const completedOvers = Math.floor(legalBalls / 6);
  const currentOverNumber = completedOvers + 1;

  return {
    battingTeam: lastBall ? lastBall.batting_team : null,
    bowlingTeam: lastBall ? lastBall.bowling_team : null,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate: computeRunRate(runs, legalBalls),
    extras,
    fours,
    sixes,
    completedOvers,
    currentOverNumber,
    battingCard,
    bowlingCard,
    overSummaries,
    fallOfWickets,
  };
}

function computeScorecard(match, allBalls) {
  const cycle = match.cycle || 1;
  const cycleBalls = allBalls.filter((b) => (b.cycle || 1) === cycle);
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings1 = computeInningsStats(inn1Balls);
  const innings2 = computeInningsStats(inn2Balls);

  const activeInnings = match.current_innings === 2 ? 2 : 1;
  const activeStats = activeInnings === 2 ? innings2 : innings1;
  const lastBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;
  const latestSeq = allBalls.length > 0 ? allBalls[allBalls.length - 1].seq : 0;

  const target = activeInnings === 2 ? innings1.runs + 1 : null;
  const runsNeeded = target !== null ? Math.max(0, target - innings2.runs) : null;
  const ballsRemaining = activeInnings === 2 ? Math.max(0, 120 - innings2.legalBalls) : Math.max(0, 120 - innings1.legalBalls);
  const requiredRunRate =
    activeInnings === 2 && ballsRemaining > 0 && runsNeeded !== null
      ? Number(((runsNeeded * 6) / ballsRemaining).toFixed(2))
      : null;

  return {
    matchId: match.id,
    title: match.title,
    teamA: match.team_a,
    teamB: match.team_b,
    venue: match.venue,
    status: match.status,
    cycle,
    latestSeq,
    currentInnings: activeInnings,
    battingTeam: activeStats.battingTeam || (activeInnings === 1 ? match.team_a : match.team_b),
    bowlingTeam: activeStats.bowlingTeam || (activeInnings === 1 ? match.team_b : match.team_a),
    runs: activeStats.runs,
    wickets: activeStats.wickets,
    legalBalls: activeStats.legalBalls,
    overs: activeStats.overs,
    runRate: activeStats.runRate,
    completedOvers: activeStats.completedOvers,
    currentOverNumber: activeStats.currentOverNumber,
    nextPredictableOver: activeStats.legalBalls % 6 === 0 && activeStats.legalBalls > 0
      ? activeStats.completedOvers + 1
      : activeStats.currentOverNumber + 1,
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    lastBall,
    innings1,
    innings2,
  };
}

/**
 * Builds a strictly grounded JSON Fact Sheet for "Ask the match" AI Q&A.
 * Every stat is pre-computed from PostgreSQL/store rows so the LLM never guesses.
 */
function buildMatchFactSheet(match, allBalls) {
  const sc = computeScorecard(match, allBalls);
  const cycleBalls = allBalls.filter((b) => (b.cycle || 1) === sc.cycle);

  // Combined batters & bowlers across the current match cycle
  const allBatters = [
    ...sc.innings1.battingCard.map((b) => ({ ...b, innings: 1, team: sc.innings1.battingTeam || match.team_a })),
    ...sc.innings2.battingCard.map((b) => ({ ...b, innings: 2, team: sc.innings2.battingTeam || match.team_b })),
  ].sort((a, b) => b.runs - a.runs || a.balls - b.balls);

  const allBowlers = [
    ...sc.innings1.bowlingCard.map((b) => ({ ...b, innings: 1, team: sc.innings1.bowlingTeam || match.team_b })),
    ...sc.innings2.bowlingCard.map((b) => ({ ...b, innings: 2, team: sc.innings2.bowlingTeam || match.team_a })),
  ].sort((a, b) => b.wickets - a.wickets || a.economy - b.economy);

  return {
    match: {
      id: match.id,
      title: match.title,
      teams: [match.team_a, match.team_b],
      venue: match.venue,
      format: match.format || 'T20',
      currentInnings: sc.currentInnings,
      totalBallsRecordedInCycle: cycleBalls.length,
    },
    currentScore: {
      battingTeam: sc.battingTeam,
      bowlingTeam: sc.bowlingTeam,
      runs: sc.runs,
      wickets: sc.wickets,
      overs: sc.overs,
      runRate: sc.runRate,
      target: sc.target,
      runsNeeded: sc.runsNeeded,
      ballsRemaining: sc.ballsRemaining,
      requiredRunRate: sc.requiredRunRate,
    },
    topScorer: allBatters[0] || null,
    topWicketTaker: allBowlers[0] || null,
    innings1Summary: {
      team: sc.innings1.battingTeam || match.team_a,
      score: `${sc.innings1.runs}/${sc.innings1.wickets}`,
      overs: sc.innings1.overs,
      runRate: sc.innings1.runRate,
      fours: sc.innings1.fours,
      sixes: sc.innings1.sixes,
      extras: sc.innings1.extras,
      topBatters: sc.innings1.battingCard.slice(0, 5),
      topBowlers: sc.innings1.bowlingCard.slice(0, 5),
      fallOfWickets: sc.innings1.fallOfWickets,
    },
    innings2Summary: sc.innings2.legalBalls > 0 || sc.currentInnings === 2
      ? {
          team: sc.innings2.battingTeam || match.team_b,
          score: `${sc.innings2.runs}/${sc.innings2.wickets}`,
          overs: sc.innings2.overs,
          runRate: sc.innings2.runRate,
          fours: sc.innings2.fours,
          sixes: sc.innings2.sixes,
          extras: sc.innings2.extras,
          topBatters: sc.innings2.battingCard.slice(0, 5),
          topBowlers: sc.innings2.bowlingCard.slice(0, 5),
          fallOfWickets: sc.innings2.fallOfWickets,
        }
      : null,
    recentBalls: cycleBalls.slice(-12).map((b) => ({
      seq: b.seq,
      innings: b.innings,
      over: `${b.over_num - 1}.${b.ball_in_over}`,
      batter: b.batter,
      bowler: b.bowler,
      runsOffBat: b.runs_off_bat,
      extras: b.extras,
      extraType: b.extra_type,
      isWicket: b.is_wicket,
      wicketType: b.wicket_type,
    })),
  };
}

module.exports = {
  formatOvers,
  computeRunRate,
  computeInningsStats,
  computeScorecard,
  buildMatchFactSheet,
};
