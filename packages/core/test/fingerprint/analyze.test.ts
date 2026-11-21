import { beforeAll, expect, test } from 'vitest';
import { createMemoryPlatform } from '@relayprobe/platform/memory';
import type { Endpoint, Json, RunEvent, WireRequest, WireResponse } from '@relayprobe/schema';
import { readPinnedAssets } from '../../../bank/test/fixtures';
import { loadFingerprintAssets } from '../../../bank/src/load';
import { analyzeFingerprint } from '../../src/fingerprint/analyze';
import { runFingerprintRound } from '../../src/fingerprint';
import golden from '../fixtures/fingerprint/golden.json';

let decoded: Awaited<ReturnType<typeof loadFingerprintAssets>>;
let assets: Parameters<typeof runFingerprintRound>[2];
beforeAll(async () => {
  const bytes = await readPinnedAssets();
  decoded = await loadFingerprintAssets(bytes);
  assets = { bank: bytes.bankBytes, detector: bytes.detectorBytes, suite: bytes.suiteBytes };
});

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

test('does not manufacture a calibration probability', () => {
  const round = analyzeFingerprint(golden.groups[0].outputs, { ...decoded, detector: { ...decoded.detector, calibration: null } });
  expect(round).toMatchObject({ probabilityStatus: 'unavailable', analysis: { decision: 'scored' } });
  expect(round).not.toHaveProperty('probability');
  expect(round.analysis.ranking[0]).not.toHaveProperty('probability');
});

test('rejects incompatible detector metadata before scoring', () => {
  const detector = { ...decoded.detector, bank_built_at: 'different build' };
  expect(() => analyzeFingerprint(golden.groups[0].outputs, { ...decoded, detector })).toThrow(/does not match/);
});

test('reports insufficient integers by challenge rather than producing a verdict from invalid samples', () => {
  const round = analyzeFingerprint(['0,1,355,356', '', ''], decoded);
  expect(round.analysis.decision).toBe('unscorable');
  expect(round.usedQueries).toBe(0);
  expect(round.analysis.diagnostics).toEqual([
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
  expect(sent.map(request => JSON.stringify(request.body))).toEqual(decoded.challenges.map(challenge =>
    expect.stringContaining(challenge.prompt)));
  expect(result.run.actualRequests).toBe(3);
  expect(result.evidence.round.topModel).toBe(golden.groups[0].top5[0].model);
  expect(result.evidence.round.requestResults.map(item => item.completion?.responseModel)).toEqual(Array(3).fill('relay-echo'));
  expect(result.run.requests[0].completion?.text).toBe('');
  expect(await platform.listRuns()).toEqual([result.run]);
  expect(events.at(-1)).toMatchObject({ kind: 'run-finished', status: 'completed' });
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
  const endpoint = await platform.saveEndpoint(draft, 'fixture-key');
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
