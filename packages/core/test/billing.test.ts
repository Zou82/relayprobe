import { expect, test } from 'vitest';
import { normalizeUsage } from '../src/billing/usage';
import { priceUsage, rateCardSchema } from '../src/billing/price';
import { billingProbes, estimateVisibleInput } from '../src/billing/probes';
import { reconcileCharges, reconcileBalance } from '../src/billing/charges';
import { parseChargeCsv } from '../../../apps/desktop/src/billing/csv-import';
import type { Endpoint, RunRecord } from '@relayprobe/schema';

const rate = (priceMicrosPerUnit: string) => ({ priceMicrosPerUnit, unitTokens: 1, multiplierBps: 10000, rounding: 'nearest' as const });
const card = rateCardSchema.parse({ id: 'a', version: 1, currency: 'USD', currencyDecimals: 2,
  lines: { uncachedInput: rate('2'), cachedReadInput: rate('1'), output: rate('4'), reasoningOutput: rate('5') },
  cachedFallback: 'unknown', reasoningFallback: 'unknown',
});

test('subtracts cached and reasoning subsets without charging the same tokens twice', () => {
  const usage = normalizeUsage('responses', { input_tokens: 10, output_tokens: 6,
    input_tokens_details: { cached_tokens: 4 }, output_tokens_details: { reasoning_tokens: 2 } });
  expect(usage).toMatchObject({ uncachedInputTokens: 6, cachedReadInputTokens: 4, reasoningOutputTokens: 2 });
  expect(priceUsage(usage, card).totalMicros).toBe('42');
});

test('never assumes missing or malformed counts are zero', () => {
  const usage = normalizeUsage('chat', { prompt_tokens: 10, completion_tokens: 3,
    prompt_tokens_details: { cached_tokens: 11 } });
  expect(usage.uncachedInputTokens).toBeUndefined();
  expect(priceUsage(usage, card).totalMicros).toBeUndefined();
  expect(normalizeUsage('messages', { input_tokens: 11, cache_read_input_tokens: 7, output_tokens: 3 })).toMatchObject({ totalInputTokens: 18, uncachedInputTokens: 11 });
  expect(normalizeUsage('messages', { input_tokens: 11, cache_read_input_tokens: -7 }).totalInputTokens).toBeUndefined();
});

test('keeps the theoretical total unavailable when the API reports an unpriced token category', () => {
  const usage = normalizeUsage('chat', {
    prompt_tokens: 10, completion_tokens: 0, prompt_tokens_details: { audio_tokens: 4 },
  });
  const flatRate = { ...card, lines: { totalInput: rate('1'), output: rate('2') } };
  expect(usage.unknownFields).toContain('prompt_tokens_details.audio_tokens');
  expect(priceUsage(usage, flatRate).totalMicros).toBeUndefined();
});

test('retains precision for large rates and rounds each line with its configured rule', () => {
  const usage = normalizeUsage('chat', { prompt_tokens: 3, completion_tokens: 0 });
  expect(priceUsage(usage, { ...card, lines: { totalInput: { ...rate('9007199254740993'), unitTokens: 2, rounding: 'ceil' } } }).totalMicros).toBe('13510798882111490');
  expect(rateCardSchema.safeParse({ ...card, currency: 'usd' }).success).toBe(false);
});

test('builds three bounded nonstreaming requests and estimates only selected visible content', async () => {
  const probes = billingProbes({ tokenizer: 'cl100k_base' } as Endpoint, 'test');
  expect(probes.map(probe => probe.prompt.split('\n').length)).toEqual([4, 16, 64]);
  expect(probes.every(probe => !probe.stream && probe.maxOutputTokens === 32 && probe.temperature === undefined)).toBe(true);
  expect((await estimateVisibleInput({ ...probes[0], prompt: 'hello world' }, 'cl100k_base')).visibleInputTokens).toBe(2);
  expect((await estimateVisibleInput(probes[0], 'unsupported')).visibleInputTokens).toBeUndefined();
});

const run: RunRecord = { id: 'batch', check: 'billing', status: 'completed', schemaVersion: 1, timeZone: 'UTC',
  startedAt: '2026-11-22T00:00:00Z', finishedAt: '2026-11-22T00:01:00Z', targets: [], version: 'billing-v1',
  parameters: {}, estimatedRequests: 1, actualRequests: 1, requests: [{ id: 'local', endpointId: 'endpoint',
    startedAt: '2026-11-22T00:00:00Z', finishedAt: '2026-11-22T00:01:00Z', elapsedMs: 60000,
    status: 'success', completion: { text: '', finish: 'complete', requestId: 'upstream' } }],
};

test('CSV evidence requires complete distinct IDs or a confirmed unique window', () => {
  const header = 'timestamp,request_id,batch_id,amount,currency\n';
  const row = '2026-11-22T00:00:30Z,upstream,,0.010002,USD';
  expect(reconcileCharges(run, parseChargeCsv(header + row), false, 'USD')).toMatchObject({ status: 'matched', amountMicros: '10002' });
  expect(reconcileCharges(run, parseChargeCsv(header + row), false, 'CNY').status).toBe('cannot-attribute');
  expect(() => parseChargeCsv(header + row + '\n' + row)).toThrow();
  expect(reconcileCharges(run, parseChargeCsv(header + '2026-11-22T00:00:30Z,,,0.05,USD'), false).status).toBe('cannot-attribute');
  expect(reconcileCharges(run, [], false).status).toBe('not-verified');
});

test('balance comparison needs matching currency and precision, a covering window and explicit confirmation', () => {
  const before = { at: '2026-11-21T23:59:00Z', balanceMicros: '250000', currency: 'USD', decimals: 2 };
  const after = { ...before, at: '2026-11-22T00:02:00Z', balanceMicros: '210000' };
  expect(reconcileBalance(run, before, after, false).status).toBe('cannot-attribute');
  expect(reconcileBalance(run, before, { ...after, currency: 'CNY' }, true).status).toBe('cannot-attribute');
  expect(reconcileBalance(run, before, after, true)).toMatchObject({ status: 'matched', amountMicros: '40000' });
});
