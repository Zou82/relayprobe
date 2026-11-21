import { z } from 'zod';
import { rateCategories, type FeeBreakdown, type RateCard, type RateCategory, type RateLine, type UsageBreakdown } from '@relayprobe/schema/billing';

export const currencySchema = z.string().regex(/^[A-Z]{3}$/);
export const integerMoneySchema = z.string().regex(/^\d{1,36}$/);
const rateSchema = z.strictObject({
  priceMicrosPerUnit: integerMoneySchema,
  unitTokens: z.int().positive(),
  multiplierBps: z.int().min(0).max(100000),
  rounding: z.enum(['floor', 'nearest', 'ceil']),
  minimumMicros: integerMoneySchema.optional(),
});
export const rateCardSchema = z.strictObject({
  id: z.string().min(1).max(128), version: z.int().positive(),
  currency: currencySchema, currencyDecimals: z.int().min(0).max(6),
  lines: z.partialRecord(z.enum(rateCategories), rateSchema),
  cachedFallback: z.enum(['unknown', 'uncached-rate']), reasoningFallback: z.enum(['unknown', 'output-rate']),
});

function priceLine(tokens: number, rate: RateLine): bigint {
  const divisor = BigInt(rate.unitTokens) * 10000n;
  const numerator = BigInt(tokens) * BigInt(rate.priceMicrosPerUnit) * BigInt(rate.multiplierBps);
  const adjustment = rate.rounding === 'ceil' ? divisor - 1n : rate.rounding === 'nearest' ? divisor / 2n : 0n;
  const price = (numerator + adjustment) / divisor;
  const minimum = BigInt(rate.minimumMicros ?? '0');
  return price < minimum ? minimum : price;
}

export function priceUsage(usage: UsageBreakdown, snapshot: RateCard): FeeBreakdown {
  const parsed = rateCardSchema.safeParse(snapshot);
  const fee: FeeBreakdown = { currency: snapshot.currency, lines: [], unknownCategories: [], complete: false };
  if (!parsed.success) return { ...fee, unknownCategories: ['totalInput', 'output'] };
  const card = parsed.data;
  let total = 0n;
  function charge(category: RateCategory, tokens: number | undefined, rule = card.lines[category]) {
    if (tokens === 0) return;
    if (tokens === undefined || !rule) {
      fee.unknownCategories.push(category);
      return;
    }
    const amount = priceLine(tokens, rule);
    total += amount;
    fee.lines.push({ category, tokens, amountMicros: String(amount) });
  }

  if (usage.totalInputTokens !== undefined && usage.uncachedInputTokens !== undefined) {
    charge('uncachedInput', usage.uncachedInputTokens);
    const cachedRule = card.lines.cachedReadInput ?? (card.cachedFallback === 'uncached-rate' ? card.lines.uncachedInput : undefined);
    if (usage.cachedReadInputTokens !== undefined) charge('cachedReadInput', usage.cachedReadInputTokens, cachedRule);
    if (usage.cacheWriteInputTokens !== undefined) {
      const five = usage.cacheWrite5mTokens ?? 0;
      const hour = usage.cacheWrite1hTokens ?? 0;
      charge('cacheWrite5m', five);
      charge('cacheWrite1h', hour);
      charge('cacheWriteOther', usage.cacheWriteInputTokens - five - hour);
    }
  } else {
    charge('totalInput', usage.totalInputTokens);
  }

  const reasoning = usage.reasoningOutputTokens;
  if (usage.outputTokens !== undefined && reasoning !== undefined && reasoning > 0) {
    if (!card.lines.reasoningOutput && card.reasoningFallback === 'output-rate') charge('output', usage.outputTokens);
    else {
      charge('output', usage.outputTokens - reasoning);
      charge('reasoningOutput', reasoning);
    }
  } else if (reasoning === undefined && card.lines.reasoningOutput && usage.outputTokens !== 0) {
    fee.unknownCategories.push('reasoningOutput');
  } else {
    charge('output', usage.outputTokens);
  }
  fee.complete = fee.unknownCategories.length === 0 && !usage.notes.length;
  if (fee.complete) fee.totalMicros = String(total);
  return fee;
}

export function decimalToMicros(value: string, precision = 6): string {
  const match = /^(\d{1,24})(?:\.(\d{1,6}))?$/.exec(value.trim());
  if (!match || !Number.isInteger(precision) || precision < 0 || precision > 6 || (match[2]?.length ?? 0) > precision) throw new Error('invalid_amount');
  return String(BigInt(match[1]) * 1000000n + BigInt((match[2] ?? '').padEnd(6, '0')));
}

export function formatMicros(value: string, decimals = 2): string {
  const amount = BigInt(value);
  const absolute = amount < 0n ? -amount : amount;
  const fraction = String(absolute % 1000000n).padStart(6, '0').replace(/0+$/, '').padEnd(decimals, '0');
  return `${amount < 0n ? '−' : ''}${absolute / 1000000n}${fraction ? `.${fraction}` : ''}`;
}
