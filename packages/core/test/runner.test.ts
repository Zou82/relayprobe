import { expect, test, vi } from 'vitest';
import { runProbes } from '../src/runner';
import { createMemoryPlatform } from '@relayprobe/platform/memory';
import type { RunEvent } from '@relayprobe/schema';

test('runs and cancels probes without AbortSignal.throwIfAborted', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'throwIfAborted')!;
  Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', { ...descriptor, value: undefined });
  try {
    const controller = new AbortController();
    const platform = createMemoryPlatform(async request => {
      if (request.requestId === 'second') controller.abort();
      return {
        status: 200, mediaType: 'application/json',
        bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}',
      };
    });
    const endpoint = await platform.saveEndpoint({
      name: 'Legacy WebView', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
      allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
    }, 'test-key');
    const run = await runProbes({
      id: 'legacy-abort', check: 'fingerprint', version: 'fixture', parameters: {},
      retainBodies: true, timeZone: 'UTC',
      probes: ['first', 'second', 'third'].map(id => ({
        id, endpoint, prompt: 'test', stream: false, maxOutputTokens: 10,
      })),
    }, platform, controller.signal, () => {});

    expect(run.status).toBe('cancelled');
    expect(run.requests.map(({ id, status }) => [id, status])).toEqual([
      ['first', 'success'], ['second', 'cancelled'],
    ]);
  } finally {
    Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', descriptor);
  }
});

test('cancellation keeps completed work and does not dispatch the next request', async () => {
  const controller = new AbortController();
  const platform = createMemoryPlatform(async (_request, signal, progress) => {
    expect(signal.aborted).toBe(false);
    progress?.(20);
    progress?.(10);
    return { status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
      model: 'm', choices: [{ message: { content: 'private test-key' }, finish_reason: 'stop' }],
      usage: { nested: { value: 'test-key' } },
    }) };
  });
  const endpoint = await platform.saveEndpoint({
    name: 'Loopback', baseUrl: 'http://localhost:8421', model: 'm', protocol: 'chat',
    allowLocalHttp: true, timeoutMs: 5000, tokenizer: 'unsupported',
  }, 'test-key');
  const probes = ['first', 'second'].map(id => ({ id, endpoint, prompt: 'test', stream: false, maxOutputTokens: 10 }));
  const events: RunEvent[] = [];
  const run = await runProbes({
    id: 'r1', check: 'fingerprint', probes, version: 'fixture', parameters: {},
    retainBodies: false, timeZone: 'UTC',
  }, platform, controller.signal, event => {
    events.push(event);
    if (event.kind === 'request-settled') controller.abort();
  });
  expect(run).toMatchObject({ status: 'cancelled', actualRequests: 1, estimatedRequests: 2 });
  expect(run.requests).toHaveLength(1);
  expect(run.requests[0].completion?.text).toBe('private [REDACTED]');
  expect(run.requests[0].completion?.usage).toEqual({ nested: { value: '[REDACTED]' } });
  expect(JSON.stringify(events)).not.toContain('test-key');
  expect(events.find(event => event.kind === 'request-progress')).toEqual({
    kind: 'request-progress', runId: 'r1', sequence: 3, requestId: 'first', receivedBytes: 20,
  });
  expect(events.map(event => event.sequence)).toEqual([1, 2, 3, 4, 5]);
  expect((await platform.listRuns())[0].requests[0].completion?.text).toBe('');
  expect(JSON.stringify(await platform.listRuns())).not.toContain('test-key');
});

test('normalizes HTTP errors and preserves successes without retrying', async () => {
  const platform = createMemoryPlatform(async request => request.requestId === 'first'
    ? { status: 429, mediaType: 'application/json', bodyText: 'arbitrary upstream response' }
    : { status: 200, mediaType: 'application/json', bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}' });
  const endpoint = await platform.saveEndpoint({
    name: 'Fixture', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
  }, 'test-key');
  const probes = ['first', 'second'].map(id => ({ id, endpoint, prompt: 'test', stream: false, maxOutputTokens: 10 }));
  const run = await runProbes({
    id: 'r2', check: 'billing', probes, version: 'fixture', parameters: {},
    retainBodies: true, timeZone: 'UTC',
  }, platform, new AbortController().signal, () => {});
  expect(run.status).toBe('partial');
  expect(run.actualRequests).toBe(2);
  expect(run.requests[0]).toMatchObject({ status: 'error', errorCode: 'http_error', httpStatus: 429 });
  expect(run.requests[1]).toMatchObject({ status: 'success', completion: { text: 'ok' } });
  expect(JSON.stringify(run)).not.toContain('arbitrary');
});

test('bounds active requests and keeps results in probe order when responses complete out of order', async () => {
  const controller = new AbortController();
  const started: string[] = [];
  const pending = new Map<string, () => void>();
  let active = 0;
  let maximumActive = 0;
  const platform = createMemoryPlatform(async request => {
    started.push(request.requestId);
    active++;
    maximumActive = Math.max(maximumActive, active);
    await new Promise<void>(resolve => pending.set(request.requestId, resolve));
    active--;
    return { status: 200, mediaType: 'application/json', bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}' };
  });
  const endpoint = await platform.saveEndpoint({
    name: 'Parallel', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
  }, 'test-key');
  const probes = ['first', 'second', 'third', 'fourth'].map(id => ({ id, endpoint, prompt: 'test', stream: false, maxOutputTokens: 10 }));
  const runPromise = runProbes({
    id: 'parallel', check: 'fingerprint', probes, version: 'fixture', parameters: {},
    retainBodies: true, timeZone: 'UTC', concurrency: 2,
  }, platform, controller.signal, () => {});

  await vi.waitFor(() => expect(started).toHaveLength(2));
  expect(maximumActive).toBe(2);
  pending.get('first')!();
  await vi.waitFor(() => expect(started).toHaveLength(3));
  pending.get('third')!();
  await vi.waitFor(() => expect(started).toHaveLength(4));
  pending.get('fourth')!();
  pending.get('second')!();

  const run = await runPromise;
  expect(maximumActive).toBeLessThanOrEqual(2);
  expect(run.requests.map(request => request.id)).toEqual(['first', 'second', 'third', 'fourth']);
  expect(run.status).toBe('completed');
});

test('does not start queued requests after cancellation while workers are still settling', async () => {
  const controller = new AbortController();
  const started: string[] = [];
  const pending = new Map<string, () => void>();
  let resolveFirstSettled!: () => void;
  const firstSettled = new Promise<void>(resolve => { resolveFirstSettled = resolve; });
  const platform = createMemoryPlatform(async request => {
    started.push(request.requestId);
    await new Promise<void>(resolve => pending.set(request.requestId, resolve));
    return { status: 200, mediaType: 'application/json', bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}' };
  });
  const endpoint = await platform.saveEndpoint({
    name: 'Parallel', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
  }, 'test-key');
  const probes = ['first', 'second', 'third', 'fourth'].map(id => ({ id, endpoint, prompt: 'test', stream: false, maxOutputTokens: 10 }));
  const runPromise = runProbes({
    id: 'cancel-queued', check: 'fingerprint', probes, version: 'fixture', parameters: {},
    retainBodies: true, timeZone: 'UTC', concurrency: 2,
  }, platform, controller.signal, event => {
    if (event.kind === 'request-settled' && event.request.id === 'first') {
      controller.abort();
      resolveFirstSettled();
    }
  });

  await vi.waitFor(() => expect(started).toHaveLength(2));
  pending.get('first')!();
  await firstSettled;
  pending.get('second')!();
  const run = await runPromise;

  expect(started).toEqual(['first', 'second']);
  expect(run.actualRequests).toBe(2);
  expect(run.requests.map(request => request.id)).toEqual(['first', 'second']);
  expect(run.status).toBe('cancelled');
});
