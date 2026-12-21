/**
 * Prediction bucket math, over-locking rules, and scoring engine (M4).
 * Buckets: '0-5', '6-10', '11+'
 * Points: 10 for exact bucket, 3 for adjacent bucket, 0 otherwise.
 */

const VALID_BUCKETS = ['0-5', '6-10', '11+'];

function runsToBucket(totalRuns) {
  if (totalRuns <= 5) return '0-5';
  if (totalRuns <= 10) return '6-10';
  return '11+';
}

function scorePrediction(predictedBucket, actualRuns) {
  const actualBucket = runsToBucket(actualRuns);
  const predIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const actualIdx = VALID_BUCKETS.indexOf(actualBucket);

  if (predIdx === -1 || actualIdx === -1) {
    return { actualBucket, points: 0 };
  }
  const diff = Math.abs(predIdx - actualIdx);
  const points = diff === 0 ? 10 : diff === 1 ? 3 : 0;
  return { actualBucket, points };
}

/**
 * Validates whether a prediction for (innings, over) is still open.
 * An over is locked as soon as any ball of that over (or a later over/innings) has started.
 */
function canPredictOver({ currentInnings, startedMaxOverInCurrentInnings, targetInnings, targetOver }) {
  if (!Number.isInteger(targetInnings) || (targetInnings !== 1 && targetInnings !== 2)) {
    return { ok: false, reason: 'Innings must be 1 or 2.' };
  }
  if (!Number.isInteger(targetOver) || targetOver < 1 || targetOver > 20) {
    return { ok: false, reason: 'Over must be an integer between 1 and 20.' };
  }
  if (targetInnings < currentInnings) {
    return { ok: false, reason: `Innings ${targetInnings} is already complete.` };
  }
  if (targetInnings === currentInnings && targetOver <= startedMaxOverInCurrentInnings) {
    return {
      ok: false,
      reason: `Over ${targetOver} of innings ${targetInnings} has already started and is locked.`,
    };
  }
  return { ok: true };
}

module.exports = {
  VALID_BUCKETS,
  runsToBucket,
  scorePrediction,
  canPredictOver,
};
