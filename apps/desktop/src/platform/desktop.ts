import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import type { Endpoint, EndpointDraft, Json, RunRecord, WireRequest, WireResponse } from '@relayprobe/schema';
import type { Platform } from '@relayprobe/platform';
import { throwIfAborted } from '@relayprobe/platform/abort';
import { browserPlatform } from './browser-fixtures';

declare const __FIXTURE__: boolean;

const requireNative = () => {
  if (!isTauri()) throw new Error('desktop_runtime_unavailable');
};

export const desktopPlatform: Platform = {
  request: async (request: WireRequest, signal: AbortSignal, onProgress?: (receivedBytes: number) => void): Promise<WireResponse> => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.request(request, signal, onProgress);
    requireNative();
    throwIfAborted(signal);
    const channel = new Channel<number>();
    channel.onmessage = bytes => onProgress?.(bytes);
    const onAbort = () => { void invoke('cancel_request', { requestId: request.requestId }).catch(() => {}); };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      return await invoke<WireResponse>('send_probe', { request, onProgress: channel });
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  },
  cancelRequest: async requestId => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.cancelRequest(requestId);
    requireNative();
    await invoke('cancel_request', { requestId });
  },
  sealEvidence: async (profileId, value) => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.sealEvidence(profileId, value);
    requireNative();
    return invoke<Json>('seal_evidence', { profileId, value });
  },
  saveEndpoint: async (endpoint: EndpointDraft, newKey?: string) => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.saveEndpoint(endpoint, newKey);
    requireNative();
    return invoke<Endpoint>('save_endpoint', { endpoint, newKey });
  },
  listEndpoints: async () => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.listEndpoints();
    requireNative();
    return invoke<Endpoint[]>('list_endpoints');
  },
  deleteEndpoint: async id => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.deleteEndpoint(id);
    requireNative();
    await invoke('delete_endpoint', { id });
  },
  removeCredential: async endpointId => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.removeCredential(endpointId);
    requireNative();
    await invoke('remove_credential', { endpointId });
  },
  saveRun: async (run: RunRecord) => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.saveRun(run);
    requireNative();
    await invoke('save_run', { run });
  },
  listRuns: async () => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.listRuns();
    requireNative();
    return invoke<RunRecord[]>('list_runs');
  },
  clearRuns: async () => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.clearRuns();
    requireNative();
    await invoke('clear_runs');
  },
  async saveRateCard(card) {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.saveRateCard(card);
    requireNative();
    return invoke('save_rate_card', { card });
  },
  async listRateCards() {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.listRateCards();
    requireNative();
    return invoke('list_rate_cards');
  },
  async deleteRateCard(id) {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.deleteRateCard(id);
    requireNative();
    await invoke('delete_rate_card', { id });
  },
  exportFile: async (name, contents) => {
    if (__FIXTURE__ && !isTauri()) return browserPlatform.exportFile(name, contents);
    requireNative();
    return invoke<'saved' | 'cancelled'>('export_file', { name, contents });
  },
};
