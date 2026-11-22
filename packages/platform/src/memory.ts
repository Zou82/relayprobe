import type { Endpoint, Json, RunRecord, WireRequest, WireResponse } from '@relayprobe/schema';
import type { Platform } from './ports';
import type { RateCard } from '@relayprobe/schema/billing';

type Responder = (request: WireRequest, signal: AbortSignal, progress?: (bytes: number) => void) => Promise<WireResponse>;
const DEFAULT_FINGERPRINT_CONCURRENCY = 3;

function normalizeFingerprintConcurrency(value: number | undefined): number {
  const concurrency = value === undefined ? DEFAULT_FINGERPRINT_CONCURRENCY : value;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 10) {
    throw new RangeError('maxFingerprintConcurrency must be an integer from 1 to 10');
  }
  return concurrency;
}

function seal(value: Json, secret: string): Json {
  if (typeof value === 'string') return value.replaceAll(secret, '[REDACTED]');
  if (Array.isArray(value)) return value.map(item => seal(item, secret));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [seal(key, secret), seal(item, secret)]));
  }
  return value;
}

export function createMemoryPlatform(respond: Responder): Platform {
  const endpoints = new Map<string, Endpoint>();
  const keys = new Map<string, string>();
  const runs = new Map<string, RunRecord>();
  const rates = new Map<string, RateCard>();
  const active = new Map<string, AbortController>();
  return {
    async request(request, signal, progress) {
      if (!keys.has(request.profileId)) throw new Error('credential_missing');
      const controller = new AbortController();
      active.set(request.requestId, controller);
      const abort = () => controller.abort();
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
      try {
        controller.signal.throwIfAborted();
        const response = await respond(request, controller.signal, progress);
        controller.signal.throwIfAborted();
        return response;
      } finally {
        signal.removeEventListener('abort', abort);
        active.delete(request.requestId);
      }
    },
    async cancelRequest(id) { active.get(id)?.abort(); },
    async sealEvidence(id, value) {
      const key = keys.get(id);
      if (!key) throw new Error('credential_missing');
      return seal(value, key);
    },
    async saveEndpoint(draft, newKey) {
      const maxFingerprintConcurrency = normalizeFingerprintConcurrency(draft.maxFingerprintConcurrency);
      const id = draft.id ?? crypto.randomUUID();
      const existing = endpoints.get(id);
      const originChanged = existing && new URL(existing.baseUrl).origin !== new URL(draft.baseUrl).origin;
      if ((originChanged || !keys.has(id)) && !newKey) throw new Error('credential_required');
      if (newKey) keys.set(id, newKey);
      const endpoint = { ...draft, id, credentialRef: `vault:${id}`, maxFingerprintConcurrency };
      endpoints.set(id, endpoint);
      return structuredClone(endpoint);
    },
    async listEndpoints() { return structuredClone([...endpoints.values()]); },
    async deleteEndpoint(id) { keys.delete(id); endpoints.delete(id); },
    async removeCredential(id) { keys.delete(id); },
    async saveRun(run) { runs.set(run.id, structuredClone(run)); },
    async listRuns() { return structuredClone([...runs.values()].reverse()); },
    async clearRuns() { runs.clear(); },
    async saveRateCard(card) {
      const saved = structuredClone({ ...card, version: (rates.get(card.id)?.version ?? 0) + 1 });
      rates.set(card.id, saved);
      return structuredClone(saved);
    },
    async listRateCards() { return structuredClone([...rates.values()]); },
    async deleteRateCard(id) { rates.delete(id); },
    async exportFile(_name, contents) { return contents ? 'saved' : 'cancelled'; },
  };
}
