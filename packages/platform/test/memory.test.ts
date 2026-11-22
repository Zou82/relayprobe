import { expect, test } from 'vitest';
import { createMemoryPlatform } from '../src/memory';

test('persists and normalizes fingerprint concurrency on endpoint records', async () => {
  const platform = createMemoryPlatform(async () => ({
    status: 200, mediaType: 'application/json',
    bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}',
  }));
  const saved = await platform.saveEndpoint({
    name: 'Fixture', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported', maxFingerprintConcurrency: 7,
  }, 'secret');
  expect(saved.maxFingerprintConcurrency).toBe(7);
  expect((await platform.listEndpoints())[0].maxFingerprintConcurrency).toBe(7);
});

test('legacy endpoint records without concurrency default to three', async () => {
  const platform = createMemoryPlatform(async () => ({
    status: 200, mediaType: 'application/json',
    bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}',
  }));
  const saved = await platform.saveEndpoint({
    name: 'Legacy', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
  }, 'secret');
  expect(saved.maxFingerprintConcurrency).toBe(3);
  expect((await platform.listEndpoints())[0].maxFingerprintConcurrency).toBe(3);
});

test.each([0, 11, 1.5])('rejects invalid fingerprint concurrency %i', async value => {
  const platform = createMemoryPlatform(async () => ({
    status: 200, mediaType: 'application/json',
    bodyText: '{"choices":[{"message":{"content":"ok"},"finish_reason":"stop"}]}',
  }));
  await expect(platform.saveEndpoint({
    name: 'Invalid', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
    allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported', maxFingerprintConcurrency: value,
  }, 'secret')).rejects.toThrow(/concurrency/i);
});
