import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createMemoryPlatform } from '@relayprobe/platform/memory';
import type { Endpoint, Json, RunEvent, WireRequest, WireResponse } from '@relayprobe/schema';
import * as sharedDetector from '../../../../vendor/lm-detector/shared/shared-detector';
import { readPinnedAssets } from '../../../bank/test/fixtures';
import { loadFingerprintAssets } from '../../../bank/src/load';
import { analyzeFingerprint } from '../../src/fingerprint/analyze';
import type { FingerprintRound } from '@relayprobe/schema/fingerprint';
import { runFingerprintRound } from '../../src/fingerprint';
import { fingerprintVerdict } from '../../src/fingerprint/verdict';
import { selectFingerprintChallenges } from '../../src/fingerprint/challenge';
import golden from '../fixtures/fingerprint/golden.json';

let decoded: Awaited<ReturnType<typeof loadFingerprintAssets>>;
let assets: Parameters<typeof runFingerprintRound>[2];
beforeAll(async () => {
  const bytes = await readPinnedAssets();
  decoded = await loadFingerprintAssets(bytes);
  assets = {
    bank: bytes.bankBytes, detector: bytes.detectorBytes, suite: bytes.suiteBytes, extension: bytes.extensionBytes,
  };
});
afterEach(() => vi.restoreAllMocks());

const analyzeWithChallengeIds = analyzeFingerprint as unknown as (
  texts: readonly string[],
  assets: typeof decoded,
  challengeIds?: string[],
) => FingerprintRound;

function challengeIds(count: number): string[] {
  return decoded.challenges.slice(0, count).map(challenge => challenge.id);
}

function completeOutput(challengeId: string): string {
  const challenge = decoded.challenges.find(row => row.id === challengeId)!;
  return Array(challenge.expected_count).fill('1').join(',');
}

test.each(golden.groups)('matches vendor scores for $referenceId', group => {
  const round = analyzeFingerprint(group.outputs, decoded);
  expect(decoded.manifest).toMatchObject({ commit: golden.commit, builtAt: golden.builtAt });
  expect(round.probabilityStatus).toBe(group.probabilityStatus);
  expect(round.analysis.ranking.slice(0, 5).map(row => row.model)).toEqual(group.top5.map(row => row.model));
  group.top5.forEach((row, i) => {
    expect(round.analysis.ranking[i].score).toBeCloseTo(row.score, 8);
    if (row.probability !== null) expect(round.analysis.ranking[i].probability).toBeCloseTo(row.probability, 8);
  });
});

test.each([1, 2, 4, 30, 50])('selects a stable prefix of %i fingerprint challenges', count => {
  const selected = selectFingerprintChallenges(decoded, count);
  expect(selected.map(challenge => challenge.id)).toEqual(challengeIds(count));
});

test('rejects invalid challenge counts and preserves a validated explicit challenge order', () => {
  expect(() => selectFingerprintChallenges(decoded, 0)).toThrow();
  expect(() => selectFingerprintChallenges(decoded, 1.5)).toThrow();
  expect(() => selectFingerprintChallenges(decoded, 51)).toThrow();
  expect(selectFingerprintChallenges(decoded, 3, ['query-04', 'query-02', 'query-01'])
    .map(challenge => challenge.id)).toEqual(['query-04', 'query-02', 'query-01']);
  expect(() => selectFingerprintChallenges(decoded, 2, ['query-02', 'query-02'])).toThrow();
  expect(() => selectFingerprintChallenges(decoded, 1, ['query-51'])).toThrow();
});

test.each([1, 2, 4, 30, 50])('ranks all accepted answers for non-baseline group size %i without calibration', count => {
  const ids = challengeIds(count);
  const scores = decoded.detector.model_ids.map((_, index) => -index);
  const rank = vi.spyOn(sharedDetector, 'rankSharedNumbers').mockReturnValue(scores);
  const round = analyzeWithChallengeIds(ids.map(completeOutput), decoded, ids);
  expect(rank).toHaveBeenCalledTimes(count >= 2 ? count + 1 : 1);
  expect(rank.mock.calls[0][0]).toHaveLength(count);
  expect(rank.mock.calls.slice(1).every(([numbers]) => numbers.length === count - 1)).toBe(true);
  expect(round.requestedQueries).toBe(count);
  expect(round.usedQueries).toBe(count);
  expect(round.analysis.decision).toBe('scored');
  expect(round.analysis.ranking).toHaveLength(decoded.bank.models.length);
  expect(round.analysis.sequence?.screening).toBe('diagnostic-only');
  expect(round.probabilityStatus).toBe('unavailable');
  expect(round).not.toHaveProperty('probability');
  expect(round.analysis.ranking[0]).not.toHaveProperty('probability');
  const shares = round.analysis.ranking.map(row => row.relativeMatch!);
  expect(shares.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 12);
  expect(shares[0] / shares[1]).toBeCloseTo(Math.E, 12);
  expect(shares.every((value, index) => value > 0 && (index === 0 || shares[index - 1] >= value))).toBe(true);
  expect(fingerprintVerdict('claimed-model', round)).toBe('insufficient');
});

test('ranks a valid subset, keeps sequence checks diagnostic-only, and leaves all-invalid groups unranked', () => {
  const ids = challengeIds(4);
  const partial = analyzeWithChallengeIds([completeOutput(ids[0]), '', completeOutput(ids[2]), ''], decoded, ids);
  expect(partial.analysis.decision).toBe('partial');
  expect(partial.usedQueries).toBe(2);
  expect(partial.analysis.ranking).toHaveLength(decoded.bank.models.length);
  expect(partial.analysis.sequence).toMatchObject({ modelLike: false, screening: 'diagnostic-only' });
  expect(partial.probabilityStatus).toBe('unavailable');
  expect(partial.analysis.ranking[0].relativeMatch).toBeGreaterThan(0);
  expect(fingerprintVerdict('claimed-model', partial)).toBe('insufficient');

  const invalid = analyzeWithChallengeIds(['', '', '', ''], decoded, ids);
  expect(invalid.analysis.decision).toBe('unscorable');
  expect(invalid.analysis.ranking).toEqual([]);
  expect(invalid.analysis.scoreMargin).toBeUndefined();
  expect(invalid.usedQueries).toBe(0);
});

test('reports same-run score margin and leave-one-out stability for multiple valid answers only', () => {
  const ids = challengeIds(4);
  const texts = ids.map(completeOutput);
  const multiple = analyzeWithChallengeIds(texts, decoded, ids);
  expect(multiple.analysis.scoreMargin).toBeCloseTo(
    multiple.analysis.ranking[0].score - multiple.analysis.ranking[1].score, 12,
  );
  const originalTop = multiple.analysis.ranking[0].model;
  const retained = ids.reduce((count, _, omittedIndex) => {
    const numbers = texts.filter((__, index) => index !== omittedIndex)
      .map(text => text.split(',').map(Number));
    const scores = sharedDetector.rankSharedNumbers(numbers, decoded.detector);
    const topIndex = decoded.detector.model_ids.reduce((best, _, index) => scores[index] > scores[best] ? index : best, 0);
    return count + Number(decoded.detector.model_ids[topIndex] === originalTop);
  }, 0);
  expect(multiple.analysis.stability).toEqual({
    recomputations: 4,
    topModelRetained: retained,
  });
  expect(multiple.analysis.stability!.topModelRetained).toBeGreaterThanOrEqual(0);
  expect(multiple.analysis.stability!.topModelRetained).toBeLessThanOrEqual(4);

  const singleId = [ids[0]];
  const single = analyzeWithChallengeIds([completeOutput(singleId[0])], decoded, singleId);
  expect(single.analysis.stability).toBeUndefined();
});

test('reuses each sample reference comparison across leave-one-out rankings', () => {
  const references = [...decoded.detector.ranker.references];
  const first = references[0];
  let comparisons = 0;
  Object.defineProperty(references, '0', { get() { comparisons++; return first; } });
  const detector = { ...decoded.detector, ranker: { ...decoded.detector.ranker, references } };
  const ids = challengeIds(4);
  const texts = [...golden.groups[0].outputs, completeOutput(ids[3])];
  const original = analyzeFingerprint(texts, decoded, ids);
  const ranked = analyzeFingerprint(texts, { ...decoded, detector }, ids);
  expect(ranked.analysis).toEqual(original.analysis);
  expect(comparisons).toBeLessThanOrEqual(ranked.usedQueries);
});

test('keeps aggregate ranking invariant when accepted answer order is reversed', () => {
  const ids = challengeIds(4);
  const texts = ids.map(completeOutput);
  const forward = analyzeWithChallengeIds(texts, decoded, ids);
  const reversed = analyzeWithChallengeIds([...texts].reverse(), decoded, [...ids].reverse());
  expect(reversed.analysis.ranking.map(row => row.model)).toEqual(forward.analysis.ranking.map(row => row.model));
  reversed.analysis.ranking.forEach((row, index) => {
    expect(row.score).toBeCloseTo(forward.analysis.ranking[index].score, 10);
  });
});

test('marks the unchanged default-three golden path as baseline-gated', () => {
  const round = analyzeFingerprint(golden.groups[0].outputs, decoded);
  expect(round.analysis.sequence?.screening).toBe('baseline-gate');
  expect(round.analysis.ranking[0]).toMatchObject({
    model: golden.groups[0].top5[0].model,
    score: golden.groups[0].top5[0].score,
    probability: golden.groups[0].top5[0].probability,
  });
});

test('keeps the default-three baseline when explicit challenge IDs are permuted', () => {
  const ids = ['query-03', 'query-01', 'query-02'];
  const texts = [golden.groups[0].outputs[2], golden.groups[0].outputs[0], golden.groups[0].outputs[1]];
  const round = analyzeWithChallengeIds(texts, decoded, ids);

  expect(round.analysis.sequence?.screening).toBe('baseline-gate');
  expect(round.probabilityStatus).toBe('reference-calibrated');
  expect(round.analysis.ranking.slice(0, 5).map(row => row.model))
    .toEqual(golden.groups[0].top5.map(row => row.model));
  expect(round.analysis.ranking[0].score).toBeCloseTo(golden.groups[0].top5[0].score, 8);
  expect(round.analysis.ranking[0].probability).toBeCloseTo(golden.groups[0].top5[0].probability!, 8);
});

test('requires three accepted default answers before using calibrated baseline analysis', () => {
  const ids = challengeIds(3);
  const round = analyzeWithChallengeIds([completeOutput(ids[0]), '', completeOutput(ids[2])], decoded, ids);
  expect(round.analysis.decision).toBe('partial');
  expect(round.analysis.ranking).toHaveLength(decoded.bank.models.length);
  expect(round.analysis.sequence?.screening).toBe('diagnostic-only');
  expect(round.probabilityStatus).toBe('unavailable');
  expect(round).not.toHaveProperty('probability');
  expect(fingerprintVerdict('claimed-model', round)).toBe('insufficient');
});

test('does not manufacture a calibration probability', () => {
  const round = analyzeFingerprint(golden.groups[0].outputs, { ...decoded, detector: { ...decoded.detector, calibration: null } });
  expect(round).toMatchObject({ probabilityStatus: 'unavailable', analysis: { decision: 'scored' } });
  expect(round).not.toHaveProperty('probability');
  expect(round.analysis.ranking[0]).not.toHaveProperty('probability');
  expect(round.analysis.ranking[0].relativeMatch).toBeGreaterThan(0);
});

test('rejects incompatible detector metadata before scoring', () => {
  const detector = { ...decoded.detector, bank_built_at: 'different build' };
  expect(() => analyzeFingerprint(golden.groups[0].outputs, { ...decoded, detector })).toThrow(/does not match/);
});

test('reports insufficient integers by challenge rather than producing a verdict from invalid samples', () => {
  const round = analyzeFingerprint(['0,1,355,356', '', ''], decoded);
  expect(round.analysis.decision).toBe('unscorable');
  expect(round.usedQueries).toBe(0);
  expect(round.analysis.diagnostics.slice(0, 3)).toEqual([
    { parsedNumbers: 2, minimumNumbers: 120, accepted: false },
    { parsedNumbers: 0, minimumNumbers: 129, accepted: false },
    { parsedNumbers: 0, minimumNumbers: 136, accepted: false },
  ]);
});

const draft = {
  id: 'target', name: 'Test endpoint', baseUrl: 'https://fixture.example/v1', protocol: 'chat',
  model: 'claude-haiku-4.5', allowLocalHttp: false, timeoutMs: 2000, tokenizer: 'unsupported',
} satisfies Omit<Endpoint, 'credentialRef'>;
const signal = () => new AbortController().signal;
const input = { runId: 'round-one', comparisonGroupId: 'group', roundIndex: 1 as const, retainBodies: false };

function response(protocol: Endpoint['protocol'], text: string): WireResponse {
  const model = 'relay-echo';
  const body: Record<Endpoint['protocol'], Json> = {
    chat: { model, choices: [{ message: { content: text }, finish_reason: 'stop' }] },
    messages: { model, content: [{ type: 'text', text }], stop_reason: 'end_turn' },
    responses: { model, output: [{ type: 'message', content: [{ type: 'output_text', text }] }], status: 'completed' },
  };
  return { status: 200, mediaType: 'application/json', bodyText: JSON.stringify(body[protocol]) };
}

test.each(['chat', 'responses', 'messages'] as const)('runs only the three selected %s challenges and saves projected evidence', async protocol => {
  const sent: WireRequest[] = [];
  const events: RunEvent[] = [];
  const platform = createMemoryPlatform(async request => {
    const sample = golden.groups[0].outputs[sent.length];
    sent.push(request);
    return response(protocol, `${sample} fixture-key`);
  });
  const endpoint = await platform.saveEndpoint({ ...draft, protocol }, 'fixture-key');
  const result = await runFingerprintRound({ ...input, endpoint }, platform, assets, signal(), event => events.push(event));
  expect(sent.map(request => request.requestId)).toEqual(['round-one-query-01', 'round-one-query-02', 'round-one-query-03']);
  expect(sent.map(request => JSON.stringify(request.body))).toEqual(decoded.challenges.slice(0, 3).map(challenge =>
    expect.stringContaining(challenge.prompt)));
  expect(result.run.actualRequests).toBe(3);
  expect(result.evidence.round.topModel).toBe(golden.groups[0].top5[0].model);
  expect(result.evidence.round.requestResults.map(item => item.completion?.responseModel)).toEqual(Array(3).fill('relay-echo'));
  expect(result.run.requests[0].completion?.text).toBe('');
  expect(await platform.listRuns()).toEqual([result.run]);
  expect(events.at(-1)).toMatchObject({ kind: 'run-finished', status: 'completed' });
});

test('records the frozen challenge order and configured request concurrency in round parameters', async () => {
  const selectedIds = ['query-04', 'query-02', 'query-01', 'query-03'];
  const sent: WireRequest[] = [];
  const pending = new Map<string, () => void>();
  let active = 0;
  let maximumActive = 0;
  const platform = createMemoryPlatform(async request => {
    sent.push(request);
    if (request.requestId.startsWith('frozen-first-')) {
      active++;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>(resolve => pending.set(request.requestId, resolve));
      active--;
    }
    const id = request.requestId.slice(request.requestId.lastIndexOf('-') + 1);
    return response('chat', completeOutput(`query-${id}`));
  });
  const endpoint = await platform.saveEndpoint({ ...draft, maxFingerprintConcurrency: 2 }, 'fixture-key');
  const firstPromise = runFingerprintRound({
    ...input, runId: 'frozen-first', endpoint, challengeCount: selectedIds.length, challengeIds: selectedIds,
  }, platform, assets, signal(), () => {});
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(maximumActive).toBe(2);
  for (const id of selectedIds) {
    if (!pending.has(`frozen-first-${id}`)) {
      await vi.waitFor(() => expect(pending.has(`frozen-first-${id}`)).toBe(true));
    }
    pending.get(`frozen-first-${id}`)!();
  }
  const first = await firstPromise;
  expect(maximumActive).toBeLessThanOrEqual(2);

  expect(first.run.parameters).toMatchObject({
    challengeCount: selectedIds.length, challengeIds: selectedIds, concurrency: 2,
  });
  expect(sent.map(request => request.requestId)).toEqual(selectedIds.map(id => `frozen-first-${id}`));

  sent.length = 0;
  const retest = await runFingerprintRound({
    ...input, runId: 'frozen-second', roundIndex: 2, endpoint, priorRound: first.evidence.round,
    challengeCount: first.evidence.challengeIds.length, challengeIds: first.evidence.challengeIds,
  }, platform, assets, signal(), () => {});
  expect(retest.evidence.challengeIds).toEqual(selectedIds);
  expect(sent.map(request => request.requestId)).toEqual(selectedIds.map(id => `frozen-second-${id}`));
  expect(retest.run.parameters).toMatchObject({ challengeIds: selectedIds, concurrency: 2 });
});

test('requires prior round before a retest and never sends an automatic retest', async () => {
  let sent = 0;
  const platform = createMemoryPlatform(async () => {
    const group = golden.groups[Math.floor(sent / 3)];
    return response('chat', `${group.outputs[sent++ % 3]} fixture-key`);
  });
  const endpoint = await platform.saveEndpoint(draft, 'fixture-key');
  const first = await runFingerprintRound({ ...input, endpoint }, platform, assets, signal(), () => {});
  const second = { ...input, endpoint, runId: 'round-two', roundIndex: 2 as const, retainBodies: true };
  await expect(runFingerprintRound(second, platform, assets, signal(), () => {})).rejects.toThrow(/prior/i);
  expect(sent).toBe(3);
  const retest = await runFingerprintRound({ ...second, priorRound: first.evidence.round }, platform, assets, signal(), () => {});
  expect(sent).toBe(6);
  expect(retest.evidence.verdict).toBe('unstable');
  expect(retest.run.requests[0].completion?.text).toContain('[REDACTED]');
  expect(JSON.stringify(await platform.listRuns())).not.toContain('fixture-key');
});

test('preserves partial diagnostics and does not start queued challenges after cancellation', async () => {
  let sent = 0;
  const controller = new AbortController();
  const platform = createMemoryPlatform(async () => {
    sent++;
    return response('chat', golden.groups[0].outputs[0]);
  });
  const endpoint = await platform.saveEndpoint({ ...draft, maxFingerprintConcurrency: 1 }, 'fixture-key');
  const result = await runFingerprintRound({ ...input, endpoint }, platform, assets, controller.signal, event => {
    if (event.kind === 'request-settled') controller.abort();
  });
  expect(sent).toBe(1);
  expect(result.run.status).toBe('cancelled');
  expect(result.evidence.round.analysis.diagnostics.map(item => item.accepted)).toEqual([true, false, false]);
  expect(result.evidence.verdict).toBe('insufficient');
});

test('does not dispatch any probes if the supplied assets have been changed', async () => {
  let sent = 0;
  const platform = createMemoryPlatform(async () => {
    sent++;
    throw new Error('unexpected request');
  });
  const endpoint = await platform.saveEndpoint(draft, 'fixture-key');
  const tampered = { ...assets, detector: assets.detector.slice(0, -1) };
  await expect(runFingerprintRound({ ...input, endpoint }, platform, tampered, signal(), () => {}))
    .rejects.toThrow(/shared_detector\.bin/);
  expect(sent).toBe(0);
  expect(await platform.listRuns()).toEqual([]);
});
