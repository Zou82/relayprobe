import { expect, test } from 'vitest';
import type { FingerprintRound } from '@relayprobe/schema/fingerprint';
import { fingerprintVerdict } from '../../src/fingerprint/verdict';

const confident: FingerprintRound = {
  topModel: 'model-a', probability: 0.75, probabilityStatus: 'reference-calibrated',
  requestedQueries: 3, usedQueries: 3, requestResults: [], analysis: { decision: 'scored', ranking: [], diagnostics: [] },
};

test('uses the inclusive upstream threshold and exact claimed model id', () => {
  expect(fingerprintVerdict('model-a', confident)).toBe('consistent');
  expect(fingerprintVerdict('model-b', confident)).toBe('inconsistent');
  expect(fingerprintVerdict('model-a', { ...confident, probability: 0.7499 })).toBe('insufficient');
});

test('cannot adjudicate a claim without bound calibration and a fully scored round', () => {
  expect(fingerprintVerdict('model-a', { ...confident, probabilityStatus: 'unavailable' })).toBe('insufficient');
  expect(fingerprintVerdict('model-a', { ...confident, analysis: { ...confident.analysis, decision: 'partial' } })).toBe('insufficient');
});

test('disagreement between observed candidates takes priority over a claimed match', () => {
  expect(fingerprintVerdict('model-a', confident, { ...confident, topModel: 'model-b' })).toBe('unstable');
  expect(fingerprintVerdict('model-a', confident, { ...confident, topModel: undefined })).toBe('consistent');
});
