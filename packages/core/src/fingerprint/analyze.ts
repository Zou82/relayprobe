import type { LoadedFingerprintAssets } from '@relayprobe/bank';
import { FINGERPRINT_CHALLENGE_IDS, FINGERPRINT_DEFAULT_CHALLENGE_COUNT } from '@relayprobe/bank/manifest';
import type { FingerprintAnalysis, FingerprintRound } from '@relayprobe/schema/fingerprint';
import { analyzeSharedOutputs, rankSharedNumbers, type SharedRankingCache } from '../../../../vendor/lm-detector/shared/shared-detector';
import { parseNumbers } from '../../../../vendor/lm-detector/shared/fingerprint-core.js';
import type { Challenge } from '../../../../vendor/lm-detector/shared/types';
import { selectFingerprintChallenges } from './challenge';

export function countFingerprintNumbers(text: string): number {
  return parseNumbers(text).length;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const median = (values: number[]) => {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

function sequenceMetrics(numbers: number[][]): NonNullable<FingerprintAnalysis['sequence']> | undefined {
  if (!numbers.length) return undefined;
  const shapes = numbers.map(values => {
    const center = mean(values);
    const variance = mean(values.map(value => (value - center) ** 2));
    const steps = values.slice(1).map((value, index) => value - values[index]);
    const autocorrelation = variance
      ? mean(steps.map((_, index) => (values[index + 1] - center) * (values[index] - center))) / variance
      : 1;
    const smallStepShare = mean(steps.map(step => Math.abs(step) <= 20 ? 1 : 0));
    let nearby = 0;
    let pairs = 0;
    for (let lag = 1; lag <= 3; lag++) {
      for (let index = lag; index < values.length; index++) {
        if (Math.abs(values[index] - values[index - lag]) <= 20) nearby++;
        pairs++;
      }
    }
    return { autocorrelation, smallStepShare, nearbyPairShare: nearby / pairs };
  });
  const autocorrelation = median(shapes.map(shape => shape.autocorrelation));
  const smallStepShare = median(shapes.map(shape => shape.smallStepShare));
  const nearbyPairShare = median(shapes.map(shape => shape.nearbyPairShare));
  return {
    autocorrelation,
    smallStepShare,
    modelLike: autocorrelation <= -0.23 || smallStepShare <= 0.05 || nearbyPairShare <= 0.07,
    screening: 'diagnostic-only',
  };
}

function minimumNumbers(challenge: Challenge): number {
  return Math.max(80, Math.ceil((challenge.expected_count || 0) * 0.55));
}

function withRelativeMatches(ranking: FingerprintAnalysis['ranking']): FingerprintAnalysis['ranking'] {
  if (!ranking.length) return ranking;
  // Unit-temperature softmax is a display share, not calibrated model confidence.
  const maxScore = Math.max(...ranking.map(row => row.score));
  const weights = ranking.map(row => Math.exp(row.score - maxScore));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return ranking.map((row, index) => ({ ...row, relativeMatch: weights[index] / total }));
}

function makeStability(
  accepted: number[][],
  topModel: string | undefined,
  assets: LoadedFingerprintAssets,
  cache: SharedRankingCache,
): FingerprintAnalysis['stability'] {
  if (accepted.length < 2 || !topModel) return undefined;
  const retained = accepted.reduce((count, _, omittedIndex) => {
    const ranking = rankSharedNumbers(accepted.filter((__, index) => index !== omittedIndex), assets.detector, cache);
    const topIndex = assets.detector.model_ids.reduce((best, _, index) => ranking[index] > ranking[best] ? index : best, 0);
    return count + Number(assets.detector.model_ids[topIndex] === topModel);
  }, 0);
  return { topModelRetained: retained, recomputations: accepted.length };
}

export function analyzeFingerprint(
  texts: readonly string[],
  assets: LoadedFingerprintAssets,
  challengeIds?: readonly string[],
): FingerprintRound {
  const { bank, detector } = assets;
  const selected = selectFingerprintChallenges(assets, texts.length, challengeIds);
  const outputs = selected.map((challenge, index) => ({
    text: texts[index], expected_count: challenge.expected_count,
  }));
  const parsed = outputs.map(output => parseNumbers(output.text));
  const diagnostics = outputs.map((output, index) => {
    const minimum = minimumNumbers(selected[index]);
    return { parsedNumbers: parsed[index].length, minimumNumbers: minimum, accepted: parsed[index].length >= minimum };
  });
  const accepted = parsed.filter((_, index) => diagnostics[index].accepted);
  const cache: SharedRankingCache = new WeakMap();
  const baselineIds = new Set<string>(FINGERPRINT_CHALLENGE_IDS);
  const isBaseline = selected.length === FINGERPRINT_DEFAULT_CHALLENGE_COUNT &&
    selected.every(challenge => baselineIds.has(challenge.id)) &&
    diagnostics.every(diagnostic => diagnostic.accepted);

  if (isBaseline) {
    const result = analyzeSharedOutputs(outputs, bank, detector);
    const calibrated = result.probability_status === 'reference_calibrated' && result.probability !== null;
    const decision: FingerprintAnalysis['decision'] = result.decision === 'not_model' ? 'not-model'
      : result.results.length ? 'scored' : 'unscorable';
    const topModel = result.prediction || undefined;
    const ranking = result.results.map(row => ({
      model: row.model, displayName: row.display_name, family: row.family, score: row.score,
      ...(calibrated && row.probability !== null ? { probability: row.probability } : {}),
    }));
    const sequence = result.sequence ? {
      modelLike: result.sequence.model_like,
      autocorrelation: result.sequence.autocorrelation,
      smallStepShare: result.sequence.small_step_share,
      screening: 'baseline-gate' as const,
    } : undefined;
    return {
      ...(topModel ? { topModel } : {}),
      ...(calibrated ? { probability: result.probability! } : {}),
      probabilityStatus: calibrated ? 'reference-calibrated' : 'unavailable',
      requestedQueries: selected.length,
      usedQueries: result.used_outputs,
      requestResults: [],
      analysis: {
        decision,
        ranking: calibrated ? ranking : withRelativeMatches(ranking),
        diagnostics: result.diagnostics.map(row => ({
          parsedNumbers: row.parsed_numbers, minimumNumbers: row.minimum_numbers, accepted: row.accepted,
        })),
        ...(sequence ? { sequence } : {}),
        ...(ranking.length > 1 ? { scoreMargin: ranking[0].score - ranking[1].score } : {}),
        ...(topModel ? { stability: makeStability(accepted, topModel, assets, cache) } : {}),
      },
    };
  }

  const scores = accepted.length ? rankSharedNumbers(accepted, detector, cache) : [];
  const order = accepted.length
    ? detector.model_ids.map((_, index) => index).sort((left, right) => scores[right] - scores[left])
    : [];
  const ranking = order.map(index => ({
    model: detector.model_ids[index],
    displayName: bank.models[index].display_name,
    family: bank.models[index].family,
    score: scores[index],
  }));
  const topModel = accepted.length ? ranking[0]?.model : undefined;
  const sequence = sequenceMetrics(accepted);
  const decision: FingerprintAnalysis['decision'] = !accepted.length ? 'unscorable'
    : accepted.length < selected.length ? 'partial' : 'scored';
  return {
    ...(topModel ? { topModel } : {}),
    probabilityStatus: 'unavailable',
    requestedQueries: selected.length,
    usedQueries: accepted.length,
    requestResults: [],
    analysis: {
      decision,
      ranking: withRelativeMatches(ranking),
      diagnostics,
      ...(sequence ? { sequence } : {}),
      ...(ranking.length > 1 ? { scoreMargin: ranking[0].score - ranking[1].score } : {}),
      ...(topModel ? { stability: makeStability(accepted, topModel, assets, cache) } : {}),
    },
  };
}
