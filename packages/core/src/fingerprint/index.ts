import { loadFingerprintAssets } from '@relayprobe/bank';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint, Json, RunEvent, RunRecord } from '@relayprobe/schema';
import type { FingerprintAssets, FingerprintEvidence, FingerprintRound } from '@relayprobe/schema/fingerprint';
import { projectReport } from '../report';
import { runProbes } from '../runner';
import { analyzeFingerprint } from './analyze';
import { FINGERPRINT_MAX_OUTPUT_TOKENS, fingerprintProbes, selectFingerprintChallenges } from './challenge';
import { fingerprintVerdict } from './verdict';

export { countFingerprintNumbers } from './analyze';
export { FINGERPRINT_MAX_OUTPUT_TOKENS } from './challenge';
export { selectFingerprintChallenges } from './challenge';

type RoundInput = {
  runId: string;
  comparisonGroupId: string;
  roundIndex: 1 | 2;
  endpoint: Endpoint;
  priorRound?: FingerprintRound;
  retainBodies: boolean;
  challengeCount?: number;
  challengeIds?: string[];
};

const DEFAULT_FINGERPRINT_CONCURRENCY = 3;

function fingerprintConcurrency(value: number | undefined): number {
  const concurrency = value === undefined ? DEFAULT_FINGERPRINT_CONCURRENCY : value;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 10) {
    throw new RangeError('maxFingerprintConcurrency must be an integer from 1 to 10');
  }
  return concurrency;
}

export async function runFingerprintRound(
  input: RoundInput,
  platform: Platform,
  bytes: FingerprintAssets,
  signal: AbortSignal,
  onEvent: (event: RunEvent) => void,
): Promise<{ run: RunRecord; evidence: FingerprintEvidence }> {
  if (input.roundIndex === 2 && !input.priorRound) throw new Error('A prior round is required to retest');
  const { runId, endpoint, retainBodies, roundIndex, comparisonGroupId } = input;
  const assets = await loadFingerprintAssets({
    bankBytes: bytes.bank, detectorBytes: bytes.detector, suiteBytes: bytes.suite, extensionBytes: bytes.extension,
  });
  if (input.challengeIds && input.challengeCount !== undefined && input.challengeIds.length !== input.challengeCount) {
    throw new RangeError('Fingerprint challenge IDs must match the requested count');
  }
  const requestedQueries = input.challengeIds?.length ?? input.challengeCount ?? 3;
  const selectedChallenges = selectFingerprintChallenges(assets, requestedQueries, input.challengeIds);
  const challengeIds = selectedChallenges.map(challenge => challenge.id);
  const concurrency = fingerprintConcurrency(endpoint.maxFingerprintConcurrency);
  const probes = fingerprintProbes(endpoint, runId, assets, requestedQueries, challengeIds);
  const policy = { responseText: retainBodies, svg: retainBodies };
  const prior = roundIndex === 2 ? input.priorRound : undefined;
  let evidence!: FingerprintEvidence;
  const run = await runProbes({
    id: runId,
    check: 'fingerprint',
    probes,
    version: assets.suiteSha256,
    parameters: {
      roundIndex, comparisonGroupId, challengeIds, challengeCount: requestedQueries, concurrency,
      stream: true, maxOutputTokens: FINGERPRINT_MAX_OUTPUT_TOKENS,
    },
    concurrency,
    retainBodies,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    finalize: record => {
      const settled = new Map(record.requests.map(request => [request.id, request.completion?.text ?? '']));
      const round = analyzeFingerprint(probes.map(probe => settled.get(probe.id) ?? ''), assets, challengeIds);
      round.requestResults = projectReport(record, policy).requests;
      evidence = {
        comparisonGroupId, roundIndex, claimedModel: endpoint.model, round,
        ...(prior?.topModel ? { priorTopModel: prior.topModel } : {}),
        verdict: fingerprintVerdict(endpoint.model, round, prior),
        queriesUsed: record.actualRequests,
        challengeIds, suiteSha256: assets.suiteSha256,
        bankCommit: assets.manifest.commit, bankBuiltAt: assets.manifest.builtAt,
        bankModelCount: assets.manifest.modelCount, detectorSchema: assets.detector.schema,
      };
      record.evidence = JSON.parse(JSON.stringify(evidence)) as Json;
    },
  }, platform, signal, onEvent);
  return { run: projectReport(run, policy), evidence };
}
