import type { UsageBreakdown } from '@relayprobe/schema/billing';
import type { Json, Protocol } from '@relayprobe/schema';

const object = (value: Json | undefined): Record<string, Json> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};

export function normalizeUsage(protocol: Protocol, raw?: Json): UsageBreakdown {
  const result: UsageBreakdown = { protocol, raw, unknownFields: [], notes: [] };
  const fields = object(raw);
  const known = new Set(['total_tokens']);
  function count(key: string, values = fields, parent?: string): number | undefined {
    if (!parent) known.add(key);
    const value = values[key];
    if (value === undefined) return;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
    result.notes.push(`无效计数：${parent ? `${parent}.` : ''}${key}`);
  }
  function detail(key: string, items: string[]) {
    known.add(key);
    const values = object(fields[key]);
    if (fields[key] != null && (typeof fields[key] !== 'object' || Array.isArray(fields[key]))) result.notes.push(`无效用量细分：${key}`);
    for (const field of Object.keys(values)) {
      if (!items.includes(field)) result.unknownFields.push(`${key}.${field}`);
    }
    return values;
  }
  if (protocol === 'messages') {
    const uncached = count('input_tokens');
    const read = count('cache_read_input_tokens');
    const write = count('cache_creation_input_tokens');
    const creation = detail('cache_creation', ['ephemeral_5m_input_tokens', 'ephemeral_1h_input_tokens']);
    const five = count('ephemeral_5m_input_tokens', creation, 'cache_creation');
    const hour = count('ephemeral_1h_input_tokens', creation, 'cache_creation');
    const total = uncached === undefined ? undefined : uncached + (read ?? 0) + (write ?? 0);
    result.uncachedInputTokens = uncached;
    result.cachedReadInputTokens = read;
    result.cacheWriteInputTokens = write;
    if (total !== undefined && Number.isSafeInteger(total) &&
      (fields.cache_read_input_tokens === undefined || read !== undefined) &&
      (fields.cache_creation_input_tokens === undefined || write !== undefined) &&
      (fields.cache_creation === undefined || write !== undefined)) result.totalInputTokens = total;
    if (write !== undefined && (five ?? 0) + (hour ?? 0) <= write) {
      result.cacheWrite5mTokens = five;
      result.cacheWrite1hTokens = hour;
    } else if (five !== undefined || hour !== undefined) result.notes.push('缓存写入细分超过或缺少总量');
    result.outputTokens = count('output_tokens');
  } else {
    const input = protocol === 'chat' ? 'prompt_tokens' : 'input_tokens';
    const output = protocol === 'chat' ? 'completion_tokens' : 'output_tokens';
    result.totalInputTokens = count(input);
    result.outputTokens = count(output);
    const inputDetail = `${input}_details`;
    const cached = count('cached_tokens', detail(inputDetail, ['cached_tokens']), inputDetail);
    const outputDetail = `${output}_details`;
    const reasoning = count('reasoning_tokens', detail(outputDetail, ['reasoning_tokens']), outputDetail);
    if (cached !== undefined) {
      if (result.totalInputTokens !== undefined && cached <= result.totalInputTokens) {
        result.cachedReadInputTokens = cached;
        result.uncachedInputTokens = result.totalInputTokens - cached;
      } else result.notes.push('缓存读取细分超过或缺少输入总量');
    }
    if (reasoning !== undefined) {
      if (result.outputTokens !== undefined && reasoning <= result.outputTokens) result.reasoningOutputTokens = reasoning;
      else result.notes.push('推理细分超过或缺少输出总量');
    }
  }
  result.unknownFields.push(...Object.keys(fields).filter(field => !known.has(field)));
  for (const field of result.unknownFields) {
    const [group, child] = field.split('.', 2);
    const value = child === undefined ? fields[field] : object(fields[group])[child];
    if (value === 0 || value == null) continue;
    if (child !== undefined || /token/i.test(field)) result.notes.push(`未识别用量类别：${field}`);
  }
  return result;
}
