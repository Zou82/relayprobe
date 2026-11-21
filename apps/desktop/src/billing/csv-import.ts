import Papa from 'papaparse';
import type { ChargeRecord } from '@relayprobe/schema/billing';
import { currencySchema, decimalToMicros } from '@relayprobe/core/billing/price';
import { timestamp } from '@relayprobe/core/billing/charges';

export const MAX_CHARGE_CSV_BYTES = 5 * 1024 * 1024;

export function parseChargeCsv(source: string): ChargeRecord[] {
  if (source.length > MAX_CHARGE_CSV_BYTES || new TextEncoder().encode(source).length > MAX_CHARGE_CSV_BYTES) throw new Error('CSV 超过 5 MiB');
  const parsed = Papa.parse<Record<string, string>>(source, {
    header: true, delimiter: ',', skipEmptyLines: 'greedy', transformHeader: field => field.trim().toLowerCase(),
  });
  const required = ['timestamp', 'amount', 'currency'];
  if (parsed.errors.length || Object.keys(parsed.meta.renamedHeaders ?? {}).length ||
    !required.every(field => parsed.meta.fields?.includes(field))) throw new Error('CSV 需要 timestamp、amount、currency 列');
  const seen = new Set<string>();
  return parsed.data.map((row, index) => {
    const requestId = row.request_id?.trim() || undefined;
    const batchId = row.batch_id?.trim() || undefined;
    const at = row.timestamp?.trim() ?? '';
    const currency = row.currency?.trim() ?? '';
    try {
      if (!Number.isFinite(timestamp(at)) || !currencySchema.safeParse(currency).success ||
        (requestId && (seen.has(requestId) || requestId.length > 128)) || (batchId && batchId.length > 128)) throw new Error();
      if (requestId) seen.add(requestId);
      return { timestamp: at, amountMicros: decimalToMicros(row.amount ?? ''), currency, requestId, batchId };
    } catch {
      throw new Error(`CSV 第 ${index + 2} 行含无效金额、时间、币种或重复请求标识`);
    }
  });
}
