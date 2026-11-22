import { readFile } from 'node:fs/promises';

export async function readPinnedAssets() {
  const vendorData = new URL('../../../vendor/lm-detector/data/', import.meta.url);
  const bankData = new URL('../data/', import.meta.url);
  const [bankBytes, detectorBytes, suiteBytes, extensionBytes] = await Promise.all([
    readFile(new URL('unified_bank.json', vendorData)),
    readFile(new URL('shared_detector.bin', vendorData)),
    readFile(new URL('enrollment-suite.json', vendorData)),
    readFile(new URL('fingerprint-challenges-extension.json', bankData)),
  ]);
  return { bankBytes, detectorBytes, suiteBytes, extensionBytes };
}
