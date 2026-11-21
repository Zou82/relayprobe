/// <reference path="./vendor-types.d.ts" />

import { decodeDetector } from '../../../vendor/lm-detector/shared/detector-codec';
import { supportsSharedDetector, type SharedDetector } from '../../../vendor/lm-detector/shared/shared-detector';
import type { Bank, Challenge } from '../../../vendor/lm-detector/shared/types';
import { BANK_BUILT_AT, BANK_COMMIT, BANK_FILES, BANK_HASHES, BANK_MODEL_COUNT, FINGERPRINT_CHALLENGE_IDS } from './manifest';

export type FingerprintAssetBytes = Record<keyof typeof BANK_FILES, Uint8Array>;
export type LoadedFingerprintAssets = {
  manifest: { commit: string; builtAt: string; modelCount: number; hashes: Record<string, string> };
  bank: Bank;
  detector: SharedDetector;
  challenges: Challenge[];
  suiteSha256: string;
};

function readChallenges(bytes: Uint8Array): Challenge[] {
  const suite: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(suite)) throw new Error('Invalid fingerprint challenge suite');
  return FINGERPRINT_CHALLENGE_IDS.map(id => {
    const matches = suite.filter(row => row?.challenge_id === id);
    const row = matches[0];
    if (matches.length !== 1 || !Number.isSafeInteger(row.expected_count) || row.expected_count < 1 ||
      typeof row.prompt !== 'string' || !row.prompt.trim()) throw new Error(`Invalid fingerprint challenge: ${id}`);
    return { id, expected_count: row.expected_count, prompt: row.prompt };
  });
}

export async function loadFingerprintAssets(input: FingerprintAssetBytes): Promise<LoadedFingerprintAssets> {
  const [bankBytes, detectorBytes, suiteBytes] = await Promise.all(
    (Object.keys(BANK_FILES) as Array<keyof typeof BANK_FILES>).map(async key => {
      const fileName = BANK_FILES[key];
      const copy = new Uint8Array(input[key]);
      const digest = await crypto.subtle.digest('SHA-256', copy);
      const actual = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      if (actual !== BANK_HASHES[fileName]) throw new Error(`Fingerprint asset SHA-256 mismatch: ${fileName}`);
      return copy;
    }),
  );
  const bank: Bank = JSON.parse(new TextDecoder().decode(bankBytes));
  if (bank?.built_at !== BANK_BUILT_AT || !Array.isArray(bank.models) || bank.models.length !== BANK_MODEL_COUNT) {
    throw new Error('Unexpected fingerprint bank metadata');
  }
  const detector = decodeDetector(detectorBytes);
  if (!supportsSharedDetector(bank, detector)) throw new Error('The reference bank does not match the detector');
  const challenges = readChallenges(suiteBytes);
  return {
    manifest: { commit: BANK_COMMIT, builtAt: bank.built_at, modelCount: bank.models.length, hashes: { ...BANK_HASHES } },
    bank, detector, challenges, suiteSha256: BANK_HASHES['enrollment-suite.json'],
  };
}
