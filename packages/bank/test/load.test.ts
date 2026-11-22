import { beforeAll, expect, test } from 'vitest';
import { loadFingerprintAssets, parseFingerprintChallenges } from '../src/load';
import { FINGERPRINT_CHALLENGE_IDS, FINGERPRINT_DEFAULT_CHALLENGE_COUNT } from '../src/manifest';
import { readPinnedAssets } from './fixtures';

let assets: Awaited<ReturnType<typeof readPinnedAssets>>;
beforeAll(async () => { assets = await readPinnedAssets(); });

function decode(bytes: Uint8Array): Record<string, unknown>[] {
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>[];
}

function encode(rows: Record<string, unknown>[]): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(rows));
}

test('loads the pinned bank with its bound detector and fixed challenge order', async () => {
  const result = await loadFingerprintAssets(assets);
  expect(result.manifest).toMatchObject({
    commit: '70159b7536a2ceb55c478c8c9472da81d3627e59',
    builtAt: '2026-11-19T05:26:09.347356+00:00',
    modelCount: 75,
  });
  expect(result.challenges.map(item => item.id)).toEqual(
    Array.from({ length: 50 }, (_, index) => `query-${String(index + 1).padStart(2, '0')}`),
  );
  expect(FINGERPRINT_CHALLENGE_IDS).toEqual(['query-01', 'query-02', 'query-03']);
  expect(FINGERPRINT_DEFAULT_CHALLENGE_COUNT).toBe(3);
  expect(result.suiteSha256).toBe('2e0123744a72434bcb221102174f11c5390d6a8c5d5494954ade6b0a9a3f2911');

  const sourceRows = decode(assets.suiteBytes);
  expect(result.challenges.slice(0, 3)).toEqual(sourceRows.slice(0, 3).map(row => ({
    id: row.challenge_id,
    expected_count: row.expected_count,
    prompt: row.prompt,
  })));
});

test('rejects a changed but JSON-compatible bank', async () => {
  const bankBytes = new TextEncoder().encode('{}');
  await expect(loadFingerprintAssets({ ...assets, bankBytes })).rejects.toThrow(/unified_bank\.json/);
});

test('rejects a one-byte change to the detector', async () => {
  const detectorBytes = Uint8Array.from(assets.detectorBytes);
  detectorBytes[detectorBytes.length - 1] ^= 1;
  await expect(loadFingerprintAssets({ ...assets, detectorBytes })).rejects.toThrow(/shared_detector\.bin/);
});

test('rejects a suite with query-02 removed', async () => {
  const suite = decode(assets.suiteBytes) as Array<Record<string, unknown> & { challenge_id: string }>;
  const suiteBytes = new TextEncoder().encode(JSON.stringify(suite.filter(row => row.challenge_id !== 'query-02')));
  await expect(loadFingerprintAssets({ ...assets, suiteBytes })).rejects.toThrow(/enrollment-suite\.json/);
});

test('rejects a one-byte change to the application challenge extension', async () => {
  const extensionBytes = Uint8Array.from(assets.extensionBytes);
  extensionBytes[extensionBytes.length - 1] ^= 1;
  await expect(loadFingerprintAssets({ ...assets, extensionBytes })).rejects.toThrow(/fingerprint-challenges-extension\.json/);
});

test('rejects duplicate or missing challenge IDs in either source', () => {
  const suite = decode(assets.suiteBytes);
  const extension = decode(assets.extensionBytes);

  const duplicateExtension = [...extension];
  duplicateExtension[0] = { ...duplicateExtension[0], challenge_id: 'query-36' };
  expect(() => parseFingerprintChallenges(assets.suiteBytes, encode(duplicateExtension))).toThrow(/query-37/);

  const missingSuite = suite.filter(row => row.challenge_id !== 'query-18');
  expect(() => parseFingerprintChallenges(encode(missingSuite), assets.extensionBytes)).toThrow(/query-18/);
});

test('rejects malformed expected counts in extension rows', () => {
  const extension = decode(assets.extensionBytes);
  extension[4] = { ...extension[4], expected_count: 1.5 };
  expect(() => parseFingerprintChallenges(assets.suiteBytes, encode(extension))).toThrow(/query-41/);
});
