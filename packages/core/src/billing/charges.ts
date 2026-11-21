import type { BalanceSnapshot, ChargeEvidence, ChargeRecord } from '@relayprobe/schema/billing';
import type { RunRecord } from '@relayprobe/schema';
import { currencySchema, integerMoneySchema } from './price';

export function timestamp(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const day = Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== value.slice(0, 10)) return NaN;
  return Date.parse(value);
}

function evidence(source: ChargeEvidence['source'], status: ChargeEvidence['status'], notes: string[] = []): ChargeEvidence {
  return { status, source, matchedRequestIds: [], notes };
}

export const noChargeEvidence = () => evidence('none', 'not-verified');

export function reconcileCharges(run: RunRecord, records: ChargeRecord[], uniqueWindow: boolean, expectedCurrency?: string): ChargeEvidence {
  if (!records.length) return noChargeEvidence();
  const ambiguous = () => evidence('csv', 'cannot-attribute', ['流水时间窗、币种或请求标识无法完整匹配。']);
  const start = timestamp(run.startedAt);
  const end = timestamp(run.finishedAt ?? '');
  if (!run.actualRequests || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return ambiguous();
  const candidates = records.filter(record => {
    const time = timestamp(record.timestamp);
    return time >= start && time <= end;
  });
  const requestIds = run.requests.map(request => request.completion?.requestId);
  let matched = candidates.filter(record => record.batchId === run.id ||
    (record.requestId !== undefined && requestIds.includes(record.requestId)));
  const batchRows = matched.filter(record => record.batchId === run.id && !record.requestId);
  if (batchRows.length) {
    if (batchRows.length !== 1 || matched.length !== 1) return ambiguous();
  } else if (requestIds.length !== run.actualRequests || requestIds.some(id => !id) ||
    new Set(requestIds).size !== requestIds.length || matched.length !== requestIds.length ||
    new Set(matched.map(record => record.requestId)).size !== requestIds.length ||
    matched.some(record => !record.requestId || !requestIds.includes(record.requestId))) {
    if (!uniqueWindow || matched.length || candidates.some(record => record.requestId || record.batchId)) return ambiguous();
    matched = candidates;
  }
  const [first] = matched;
  if (!first || !currencySchema.safeParse(first.currency).success || (expectedCurrency && expectedCurrency !== first.currency) ||
    matched.some(record => record.currency !== first.currency || !integerMoneySchema.safeParse(record.amountMicros).success)) return ambiguous();
  const amount = matched.reduce((sum, record) => sum + BigInt(record.amountMicros), 0n);
  return { ...evidence('csv', 'matched', uniqueWindow && !matched.some(record => record.batchId || record.requestId) ? ['按已确认的唯一时间窗归属。'] : []),
    amountMicros: String(amount), currency: first.currency,
    matchedRequestIds: matched.flatMap(record => record.requestId ? [record.requestId] : []) };
}

export function reconcileBalance(run: RunRecord, before: BalanceSnapshot, after: BalanceSnapshot, noOtherActivity: boolean, expectedCurrency?: string): ChargeEvidence {
  const start = timestamp(before.at);
  const end = timestamp(after.at);
  const runStart = timestamp(run.startedAt);
  const runEnd = timestamp(run.finishedAt ?? '');
  const ambiguous = () => evidence('balance', 'cannot-attribute', ['需确认同币种同精度的余额快照覆盖运行，区间内无其他活动。']);
  if (!run.actualRequests || !noOtherActivity || ![start, end, runStart, runEnd].every(Number.isFinite) ||
    start > runStart || end < runEnd || start >= end || runEnd < runStart ||
    before.currency !== after.currency || (expectedCurrency && before.currency !== expectedCurrency) ||
    !currencySchema.safeParse(before.currency).success || before.decimals !== after.decimals ||
    !Number.isInteger(before.decimals) || before.decimals < 0 || before.decimals > 6 ||
    !integerMoneySchema.safeParse(before.balanceMicros).success || !integerMoneySchema.safeParse(after.balanceMicros).success) return ambiguous();
  const change = BigInt(before.balanceMicros) - BigInt(after.balanceMicros);
  if (change < 0n) return ambiguous();
  return { ...evidence('balance', 'matched', [`余额精度 ${before.decimals} 位；差额受余额舍入影响。`]),
    currency: before.currency, amountMicros: String(change) };
}
