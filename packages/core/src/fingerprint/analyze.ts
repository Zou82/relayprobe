import type { LoadedFingerprintAssets } from '@relayprobe/bank';
import type { FingerprintAnalysis, FingerprintRound } from '@relayprobe/schema/fingerprint';
import { analyzeSharedOutputs } from '../../../../vendor/lm-detector/shared/shared-detector';
import { parseNumbers } from '../../../../vendor/lm-detector/shared/fingerprint-core.js';

export function countFingerprintNumbers(text: string): number {
  return parseNumbers(text).length;
}

export function analyzeFingerprint(texts: readonly string[], assets: LoadedFingerprintAssets): FingerprintRound {
  const { bank, detector, challenges } = assets;
  const outputs = challenges.map((challenge, index) => ({
    text: texts[index] ?? '', expected_count: challenge.expected_count,
  }));
  const result = analyzeSharedOutputs(outputs, bank, detector, { allowPartial: true });
  const calibrated = result.probability_status === 'reference_calibrated' && result.probability !== null;
  const decision: FingerprintAnalysis['decision'] = result.decision === 'not_model' ? 'not-model'
    : result.decision === 'partial' ? 'partial' : result.results.length ? 'scored' : 'unscorable';
  const { sequence } = result;
  return {
    ...(result.prediction ? { topModel: result.prediction } : {}),
    ...(calibrated ? { probability: result.probability! } : {}),
    probabilityStatus: calibrated ? 'reference-calibrated' : 'unavailable',
    usedQueries: result.used_outputs,
    requestResults: [],
    analysis: {
      decision,
      ranking: result.results.map(row => ({
        model: row.model, displayName: row.display_name, family: row.family, score: row.score,
        ...(calibrated && row.probability !== null ? { probability: row.probability } : {}),
      })),
      diagnostics: result.diagnostics.map(row => ({
        parsedNumbers: row.parsed_numbers, minimumNumbers: row.minimum_numbers, accepted: row.accepted,
      })),
      ...(sequence ? { sequence: {
        modelLike: sequence.model_like, autocorrelation: sequence.autocorrelation, smallStepShare: sequence.small_step_share,
      } } : {}),
    },
  };
}
