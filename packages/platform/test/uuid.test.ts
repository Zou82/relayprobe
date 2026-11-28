import { expect, test, vi } from 'vitest';
import { createUuid } from '../src/uuid';

test('creates an RFC 4122 version 4 UUID from cryptographic random bytes', () => {
  const getRandomValues = vi.fn((bytes: Uint8Array) => {
    bytes.fill(0);
    return bytes;
  });
  vi.stubGlobal('crypto', { getRandomValues });
  try {
    expect(createUuid()).toBe('00000000-0000-4000-8000-000000000000');
    expect(getRandomValues).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
