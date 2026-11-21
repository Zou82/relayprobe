import { beforeAll, expect, test } from 'vitest';
import { loadFingerprintAssets } from '../src/load';
import { readPinnedAssets } from './fixtures';

let assets: Awaited<ReturnType<typeof readPinnedAssets>>;
beforeAll(async () => { assets = await readPinnedAssets(); });

test('loads the pinned bank with its bound detector and fixed challenge order', async () => {
  const result = await loadFingerprintAssets(assets);
  expect(result.manifest).toMatchObject({
    commit: '70159b7536a2ceb55c478c8c9472da81d3627e59',
    builtAt: '2026-11-19T05:26:09.347356+00:00',
    modelCount: 75,
  });
  expect(result.challenges.map(item => item.id)).toEqual(['query-01', 'query-02', 'query-03']);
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
  const suite = JSON.parse(new TextDecoder().decode(assets.suiteBytes)) as { challenge_id: string }[];
  const suiteBytes = new TextEncoder().encode(JSON.stringify(suite.filter(row => row.challenge_id !== 'query-02')));
  await expect(loadFingerprintAssets({ ...assets, suiteBytes })).rejects.toThrow(/enrollment-suite\.json/);
});
