import { readFile } from 'node:fs/promises';

export async function readPinnedAssets() {
  const base = new URL('../../../vendor/lm-detector/data/', import.meta.url);
  const [bankBytes, detectorBytes, suiteBytes] = await Promise.all([
    'unified_bank.json', 'shared_detector.bin', 'enrollment-suite.json',
  ].map(name => readFile(new URL(name, base))));
  return { bankBytes, detectorBytes, suiteBytes };
}
