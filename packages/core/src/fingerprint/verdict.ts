import type { FingerprintEvidence, FingerprintRound } from '@relayprobe/schema/fingerprint';
import { NORMAL_CONFIDENCE_THRESHOLD } from '../../../../vendor/lm-detector/web/src/lib/result-confidence';

export function fingerprintVerdict(
  claim: string,
  round: FingerprintRound,
  prior?: FingerprintRound,
): FingerprintEvidence['verdict'] {
  if (prior?.topModel && round.topModel && prior.topModel !== round.topModel) return 'unstable';
  if (round.analysis.decision !== 'scored' || !round.topModel ||
    round.probabilityStatus !== 'reference-calibrated' || round.probability === undefined ||
    !Number.isFinite(round.probability) || round.probability < NORMAL_CONFIDENCE_THRESHOLD) return 'insufficient';
  return round.topModel === claim ? 'consistent' : 'inconsistent';
}
