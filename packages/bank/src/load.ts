/// <reference path="./vendor-types.d.ts" />

import { decodeDetector } from '../../../vendor/lm-detector/shared/detector-codec';
import { supportsSharedDetector, type SharedDetector } from '../../../vendor/lm-detector/shared/shared-detector';
import type { Bank, Challenge } from '../../../vendor/lm-detector/shared/types';
import {
  BANK_BUILT_AT,
  BANK_COMMIT,
  BANK_FILES,
  BANK_HASHES,
  BANK_MODEL_COUNT,
  FINGERPRINT_MAX_CHALLENGES,
} from './manifest';

export type FingerprintAssetBytes = Record<keyof typeof BANK_FILES, Uint8Array>;
export type LoadedFingerprintAssets = {
  manifest: { commit: string; builtAt: string; modelCount: number; hashes: Record<string, string> };
  bank: Bank;
  detector: SharedDetector;
  challenges: Challenge[];
  suiteSha256: string;
};

const UPSTREAM_CHALLENGE_COUNT = 36;
const EXTENSION_CHALLENGE_COUNT = FINGERPRINT_MAX_CHALLENGES - UPSTREAM_CHALLENGE_COUNT;

function challengeId(number: number): string {
  return `query-${String(number).padStart(2, '0')}`;
}

function readChallengeRows(bytes: Uint8Array, first: number, count: number, source: string): Challenge[] {
  const rows: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!Array.isArray(rows)) throw new Error(`Invalid fingerprint challenge suite: ${source}`);
  if (rows.length > count) throw new Error(`Invalid fingerprint challenge: ${challengeId(first + count)}`);

  const seen = new Set<string>();
  const challenges = rows.map((row: unknown, index: number) => {
    const id = challengeId(first + index);
    if (typeof row !== 'object' || row === null) throw new Error(`Invalid fingerprint challenge: ${id}`);
    const candidate = row as { challenge_id?: unknown; expected_count?: unknown; prompt?: unknown };
    if (candidate.challenge_id !== id || seen.has(id) || typeof candidate.expected_count !== 'number' ||
      !Number.isSafeInteger(candidate.expected_count) || candidate.expected_count < 1 ||
      typeof candidate.prompt !== 'string' || !candidate.prompt.trim()) {
      throw new Error(`Invalid fingerprint challenge: ${id}`);
    }
    seen.add(id);
    return { id, expected_count: candidate.expected_count, prompt: candidate.prompt };
  });
  if (challenges.length !== count) {
    throw new Error(`Invalid fingerprint challenge: ${challengeId(first + challenges.length)}`);
  }
  return challenges;
}

export function parseFingerprintChallenges(suiteBytes: Uint8Array, extensionBytes: Uint8Array): Challenge[] {
  const suite = readChallengeRows(suiteBytes, 1, UPSTREAM_CHALLENGE_COUNT, BANK_FILES.suiteBytes);
  const extension = readChallengeRows(
    extensionBytes,
    UPSTREAM_CHALLENGE_COUNT + 1,
    EXTENSION_CHALLENGE_COUNT,
    BANK_FILES.extensionBytes,
  );
  if (suite.length + extension.length !== FINGERPRINT_MAX_CHALLENGES) {
    throw new Error('Invalid fingerprint challenge count');
  }
  return [...suite, ...extension];
}

export async function loadFingerprintAssets(input: FingerprintAssetBytes): Promise<LoadedFingerprintAssets> {
  const [bankBytes, detectorBytes, suiteBytes, extensionBytes] = await Promise.all(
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
  const challenges = parseFingerprintChallenges(suiteBytes, extensionBytes);
  const combinedSuiteHash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(
      `${BANK_HASHES['enrollment-suite.json']}:${BANK_HASHES['fingerprint-challenges-extension.json']}`,
    ),
  );
  const suiteSha256 = Array.from(new Uint8Array(combinedSuiteHash), byte => byte.toString(16).padStart(2, '0')).join('');
  return {
    manifest: { commit: BANK_COMMIT, builtAt: bank.built_at, modelCount: bank.models.length, hashes: { ...BANK_HASHES } },
    bank, detector, challenges, suiteSha256,
  };
}
