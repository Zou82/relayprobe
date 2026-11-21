import type { Endpoint, EndpointDraft, Json, RunRecord, WireRequest, WireResponse } from '@relayprobe/schema';
import type { RateCard } from '@relayprobe/schema/billing';

export interface Platform {
  request(request: WireRequest, signal: AbortSignal, onProgress?: (receivedBytes: number) => void): Promise<WireResponse>;
  cancelRequest(requestId: string): Promise<void>;
  sealEvidence(profileId: string, value: Json): Promise<Json>;
  saveEndpoint(endpoint: EndpointDraft, newKey?: string): Promise<Endpoint>;
  listEndpoints(): Promise<Endpoint[]>;
  deleteEndpoint(id: string): Promise<void>;
  removeCredential(endpointId: string): Promise<void>;
  saveRun(run: RunRecord): Promise<void>;
  listRuns(): Promise<RunRecord[]>;
  clearRuns(): Promise<void>;
  saveRateCard(card: RateCard): Promise<RateCard>;
  listRateCards(): Promise<RateCard[]>;
  deleteRateCard(id: string): Promise<void>;
  exportFile(name: string, contents: string): Promise<'saved' | 'cancelled'>;
}
