import type { Protocol } from './endpoint';
import type { Completion, Json } from './wire';

export type Check = 'connection' | 'fingerprint' | 'pelican' | 'billing';
export type RunStatus = 'running' | 'partial' | 'completed' | 'failed' | 'cancelled';
export type TargetSnapshot = {
  endpointId: string;
  name: string;
  host: string;
  protocol: Protocol;
  model: string;
  timeoutMs: number;
  rateCardSnapshot?: Json;
};
export type RequestResult = {
  id: string;
  endpointId: string;
  startedAt: string;
  finishedAt: string;
  elapsedMs: number;
  status: 'success' | 'error' | 'cancelled';
  httpStatus?: number;
  errorCode?: string;
  completion?: Completion;
};
export type RunRecord = {
  schemaVersion: 1;
  id: string;
  check: Check;
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  timeZone: string;
  targets: TargetSnapshot[];
  version: string;
  parameters: Json;
  estimatedRequests: number;
  actualRequests: number;
  requests: RequestResult[];
  evidence?: Json;
};
export type RunEvent = { runId: string; sequence: number } & (
  | { kind: 'run-started'; estimatedRequests: number }
  | { kind: 'request-started'; requestId: string }
  | { kind: 'request-progress'; requestId: string; receivedBytes: number }
  | { kind: 'request-settled'; request: RequestResult }
  | { kind: 'run-finished'; status: RunStatus }
);
