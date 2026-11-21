import type { LoadedFingerprintAssets } from '@relayprobe/bank';
import type { Endpoint, Probe } from '@relayprobe/schema';

export const FINGERPRINT_MAX_OUTPUT_TOKENS = 8192;

export function fingerprintProbes(endpoint: Endpoint, runId: string, assets: LoadedFingerprintAssets): Probe[] {
  return assets.challenges.map(challenge => ({
    id: `${runId}-${challenge.id}`,
    endpoint,
    prompt: challenge.prompt,
    stream: true,
    maxOutputTokens: FINGERPRINT_MAX_OUTPUT_TOKENS,
  }));
}
