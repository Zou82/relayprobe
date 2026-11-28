import { expect, test, vi } from 'vitest';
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

test('creates a valid endpoint ID without crypto.randomUUID', async () => {
  const browserCrypto = globalThis.crypto;
  vi.stubGlobal('crypto', {
    getRandomValues: browserCrypto.getRandomValues.bind(browserCrypto),
  });
  try {
    const platform = createMemoryPlatform(async () => ({
      status: 200, mediaType: 'application/json', bodyText: '{}',
    }));
    const saved = await platform.saveEndpoint({
      name: 'Legacy WebView', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
      allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
    }, 'secret');

    expect(saved.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('persists and redacts fixture data without newer browser collection APIs', async () => {
  const fromEntriesDescriptor = Object.getOwnPropertyDescriptor(Object, 'fromEntries');
  const replaceAllDescriptor = Object.getOwnPropertyDescriptor(String.prototype, 'replaceAll');
  vi.stubGlobal('structuredClone', undefined);
  Object.defineProperty(Object, 'fromEntries', { configurable: true, value: undefined });
  Object.defineProperty(String.prototype, 'replaceAll', { configurable: true, value: undefined });
  try {
    const platform = createMemoryPlatform(async () => ({
      status: 200, mediaType: 'application/json', bodyText: '{}',
    }));
    const saved = await platform.saveEndpoint({
      name: 'Legacy WebView', baseUrl: 'https://relay.example', model: 'm', protocol: 'chat',
      allowLocalHttp: false, timeoutMs: 5000, tokenizer: 'unsupported',
    }, 'secret-key');

    expect((await platform.listEndpoints())[0].name).toBe('Legacy WebView');
    expect(await platform.sealEvidence(saved.id, {
      'secret-key-field': 'secret-key', nested: ['secret-key'],
    })).toEqual({
      '[REDACTED]-field': '[REDACTED]', nested: ['[REDACTED]'],
    });
    const sealed = await platform.sealEvidence(saved.id, {
      ['__proto__']: { token: 'secret-key' },
    });
    expect(Object.getPrototypeOf(sealed)).toBe(Object.prototype);
    expect(JSON.stringify(sealed)).toBe('{"__proto__":{"token":"[REDACTED]"}}');
  } finally {
    vi.unstubAllGlobals();
    if (fromEntriesDescriptor) Object.defineProperty(Object, 'fromEntries', fromEntriesDescriptor);
    if (replaceAllDescriptor) Object.defineProperty(String.prototype, 'replaceAll', replaceAllDescriptor);
  }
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
