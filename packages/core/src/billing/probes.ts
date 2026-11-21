import type { Endpoint, Probe, Tokenizer } from '@relayprobe/schema';
import type { EstimateResult } from '@relayprobe/schema/billing';

export const BILLING_VERSION = 'billing-v1';
export const BILLING_REPEATS = [4, 16, 64] as const;
const line = 'For this measurement, reply with only the word OK.';

export function billingProbes(endpoint: Endpoint, runId: string): Probe[] {
  return BILLING_REPEATS.map(repeats => ({
    id: `${runId}-${repeats}`, endpoint, prompt: Array<string>(repeats).fill(line).join('\n'),
    stream: false, maxOutputTokens: 32,
  }));
}

const encoders = {
  o200k_base: () => import('gpt-tokenizer/encoding/o200k_base'),
  cl100k_base: () => import('gpt-tokenizer/encoding/cl100k_base'),
  r50k_base: () => import('gpt-tokenizer/encoding/r50k_base'),
};

export async function estimateVisibleInput(probe: Probe, tokenizer: Tokenizer): Promise<EstimateResult> {
  const result: EstimateResult = { tokenizer, scope: 'visible-request-only',
    caveats: ['估算仅计入可见提示词；服务端模板、隐藏提示与分词器差异可能改变用量。'] };
  if (tokenizer !== 'unsupported') {
    const { encode } = await encoders[tokenizer]();
    result.visibleInputTokens = encode(probe.prompt, { disallowedSpecial: new Set() }).length;
  }
  return result;
}
