import type { RequestResult } from './run';

export type FingerprintAssets = { bank: Uint8Array; detector: Uint8Array; suite: Uint8Array };

export type FingerprintAnalysis = {
  decision: 'scored' | 'partial' | 'not-model' | 'unscorable';
  ranking: { model: string; displayName: string; family: string; score: number; probability?: number }[];
  diagnostics: { parsedNumbers: number; minimumNumbers: number; accepted: boolean }[];
  sequence?: { modelLike: boolean; autocorrelation: number; smallStepShare: number };
};

export type FingerprintRound = {
  topModel?: string;
  probability?: number;
  probabilityStatus: 'reference-calibrated' | 'unavailable';
  usedQueries: number;
  requestResults: RequestResult[];
  analysis: FingerprintAnalysis;
};

export type FingerprintEvidence = {
  comparisonGroupId: string;
  roundIndex: 1 | 2;
  claimedModel: string;
  round: FingerprintRound;
  priorTopModel?: string;
  verdict: 'consistent' | 'inconsistent' | 'insufficient' | 'unstable';
  queriesUsed: number;
  challengeIds: string[];
  suiteSha256: string;
  bankCommit: string;
  bankBuiltAt: string;
  bankModelCount: number;
  detectorSchema: string;
};
