import type { Protocol, Tokenizer } from './endpoint';
import type { Json } from './wire';

export type UsageBreakdown = {
  protocol: Protocol;
  raw?: Json;
  totalInputTokens?: number;
  uncachedInputTokens?: number;
  cachedReadInputTokens?: number;
  cacheWriteInputTokens?: number;
  cacheWrite5mTokens?: number;
  cacheWrite1hTokens?: number;
  outputTokens?: number;
  reasoningOutputTokens?: number;
  unknownFields: string[];
  notes: string[];
};

export type EstimateResult = {
  tokenizer: Tokenizer;
  visibleInputTokens?: number;
  scope: 'visible-request-only';
  caveats: string[];
};

export const rateCategories = ['totalInput', 'uncachedInput', 'cachedReadInput', 'cacheWrite5m', 'cacheWrite1h', 'cacheWriteOther', 'output', 'reasoningOutput'] as const;
export type RateCategory = typeof rateCategories[number];
export type RateLine = {
  priceMicrosPerUnit: string;
  unitTokens: number;
  multiplierBps: number;
  rounding: 'floor' | 'nearest' | 'ceil';
  minimumMicros?: string;
};
export type RateCard = {
  id: string;
  version: number;
  currency: string;
  currencyDecimals: number;
  lines: Partial<Record<RateCategory, RateLine>>;
  cachedFallback: 'unknown' | 'uncached-rate';
  reasoningFallback: 'unknown' | 'output-rate';
};
export type FeeBreakdown = {
  currency: string;
  complete: boolean;
  lines: { category: RateCategory; tokens: number; amountMicros: string }[];
  totalMicros?: string;
  unknownCategories: RateCategory[];
};

export type ChargeRecord = { timestamp: string; amountMicros: string; currency: string; requestId?: string; batchId?: string };
export type BalanceSnapshot = { at: string; balanceMicros: string; currency: string; decimals: number };
export type ChargeEvidence = {
  status: 'matched' | 'not-verified' | 'cannot-attribute';
  source: 'balance' | 'csv' | 'none';
  amountMicros?: string;
  currency?: string;
  matchedRequestIds: string[];
  notes: string[];
};
