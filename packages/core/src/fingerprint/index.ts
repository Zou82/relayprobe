import { loadFingerprintAssets } from '@relayprobe/bank';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint, Json, RunEvent, RunRecord } from '@relayprobe/schema';
import type { FingerprintAssets, FingerprintEvidence, FingerprintRound } from '@relayprobe/schema/fingerprint';
import { projectReport } from '../report';
import { runProbes } from '../runner';
import { analyzeFingerprint } from './analyze';
import { FINGERPRINT_MAX_OUTPUT_TOKENS, fingerprintProbes } from './challenge';
import { fingerprintVerdict } from './verdict';

export { countFingerprintNumbers } from './analyze';
export { FINGERPRINT_MAX_OUTPUT_TOKENS } from './challenge';

type RoundInput = {
  runId: string;
  comparisonGroupId: string;
  roundIndex: 1 | 2;
  endpoint: Endpoint;
  priorRound?: FingerprintRound;
  retainBodies: boolean;
};

export async function runFingerprintRound(
  input: RoundInput,
  platform: Platform,
  bytes: FingerprintAssets,
  signal: AbortSignal,
  onEvent: (event: RunEvent) => void,
): Promise<{ run: RunRecord; evidence: FingerprintEvidence }> {
  if (input.roundIndex === 2 && !input.priorRound) throw new Error('A prior round is required to retest');
  const { runId, endpoint, retainBodies, roundIndex, comparisonGroupId } = input;
  const assets = await loadFingerprintAssets({ bankBytes: bytes.bank, detectorBytes: bytes.detector, suiteBytes: bytes.suite });
  const probes = fingerprintProbes(endpoint, runId, assets);
  const challengeIds = assets.challenges.map(challenge => challenge.id);
  const policy = { responseText: retainBodies, svg: retainBodies };
  const prior = roundIndex === 2 ? input.priorRound : undefined;
  let evidence!: FingerprintEvidence;
  const run = await runProbes({
    id: runId,
    check: 'fingerprint',
    probes,
    version: assets.suiteSha256,
    parameters: { roundIndex, comparisonGroupId, challengeIds, stream: true, maxOutputTokens: FINGERPRINT_MAX_OUTPUT_TOKENS },
    retainBodies,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    finalize: record => {
      const settled = new Map(record.requests.map(request => [request.id, request.completion?.text ?? '']));
      const round = analyzeFingerprint(probes.map(probe => settled.get(probe.id) ?? ''), assets);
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
