import type { LoadedFingerprintAssets } from '@relayprobe/bank';
import { FINGERPRINT_DEFAULT_CHALLENGE_COUNT, FINGERPRINT_MAX_CHALLENGES } from '@relayprobe/bank/manifest';
import type { Endpoint, Probe } from '@relayprobe/schema';

export const FINGERPRINT_MAX_OUTPUT_TOKENS = 8192;

export function selectFingerprintChallenges(
  assets: LoadedFingerprintAssets,
  count: number = FINGERPRINT_DEFAULT_CHALLENGE_COUNT,
  challengeIds?: readonly string[],
): LoadedFingerprintAssets['challenges'] {
  if (!Number.isSafeInteger(count) || count < 1 || count > FINGERPRINT_MAX_CHALLENGES) {
    throw new RangeError(`Fingerprint challenge count must be an integer from 1 to ${FINGERPRINT_MAX_CHALLENGES}`);
  }
  if (!challengeIds) return assets.challenges.slice(0, count);
  if (challengeIds.length !== count) throw new RangeError('Fingerprint challenge IDs must match the requested count');

  const byId = new Map(assets.challenges.map(challenge => [challenge.id, challenge]));
  const seen = new Set<string>();
  return challengeIds.map(id => {
    const challenge = byId.get(id);
    if (!challenge || seen.has(id)) throw new Error(`Invalid fingerprint challenge ID: ${id}`);
    seen.add(id);
    return challenge;
  });
}

export function fingerprintProbes(
  endpoint: Endpoint,
  runId: string,
  assets: LoadedFingerprintAssets,
  count: number = FINGERPRINT_DEFAULT_CHALLENGE_COUNT,
  challengeIds?: readonly string[],
): Probe[] {
  return selectFingerprintChallenges(assets, count, challengeIds).map(challenge => ({
    id: `${runId}-${challenge.id}`,
    endpoint,
    prompt: challenge.prompt,
    stream: true,
    maxOutputTokens: FINGERPRINT_MAX_OUTPUT_TOKENS,
  }));
}
