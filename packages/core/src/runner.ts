import type { Platform } from '@relayprobe/platform';
import { throwIfAborted } from '@relayprobe/platform/abort';
import type { Check, Completion, Json, Probe, RequestResult, RunEvent, RunRecord } from '@relayprobe/schema';
import { decodeCompletion, encodeProbe } from './protocol';
import { projectReport } from './report';

export type RunInput = {
  id: string;
  check: Check;
  probes: Probe[];
  version: string;
  parameters: Json;
  retainBodies: boolean;
  timeZone: string;
  concurrency?: number;
  finalize?: (run: RunRecord) => void;
};

type EventPayload<T = RunEvent> = T extends RunEvent ? Omit<T, 'runId' | 'sequence'> : never;
const errorCodes = new Set([
  'credential_missing', 'credential_unavailable', 'invalid_destination', 'protocol_mismatch',
  'invalid_response', 'incomplete_stream', 'upstream_error', 'http_error', 'timeout',
  'response_too_large', 'redirect_refused', 'endpoint_changed',
]);

export async function runProbes(
  input: RunInput,
  platform: Platform,
  signal: AbortSignal,
  onEvent: (event: RunEvent) => void,
): Promise<RunRecord> {
  const prepared = input.probes.map(probe => ({ probe, wire: encodeProbe(probe) }));
  const concurrency = input.concurrency ?? 1;
  if (!Number.isSafeInteger(concurrency) || concurrency < 1) {
    throw new RangeError('Run concurrency must be a positive integer');
  }
  const targets = new Map(prepared.map(({ probe, wire }) => [probe.endpoint.id, {
    endpointId: probe.endpoint.id, name: probe.endpoint.name, host: new URL(wire.url).host,
    protocol: probe.endpoint.protocol, model: probe.endpoint.model, timeoutMs: probe.endpoint.timeoutMs,
  }]));
  const run: RunRecord = {
    schemaVersion: 1, id: input.id, check: input.check, status: 'running', startedAt: new Date().toISOString(),
    timeZone: input.timeZone, targets: [...targets.values()], version: input.version, parameters: input.parameters,
    estimatedRequests: prepared.length, actualRequests: 0, requests: [],
  };
  let sequence = 0;
  const emit = (event: EventPayload) => onEvent({ ...event, runId: input.id, sequence: ++sequence });
  emit({ kind: 'run-started', estimatedRequests: run.estimatedRequests });
  const results: Array<RunRecord['requests'][number] | undefined> = Array(prepared.length);
  let nextIndex = 0;
  async function dispatch(): Promise<void> {
    while (true) {
      const index = nextIndex++;
      const item = prepared[index];
      if (!item || signal.aborted) return;
      const { wire } = item;
      const started = Date.now();
      let bytes = 0;
      let active = true;
      let outcome: Pick<RequestResult, 'status' | 'completion' | 'httpStatus' | 'errorCode'>;
      let httpStatus: number | undefined;
      emit({ kind: 'request-started', requestId: wire.requestId });
      if (signal.aborted) return;
      try {
        run.actualRequests++;
        const response = await platform.request(wire, signal, receivedBytes => {
          if (!active || signal.aborted || !Number.isSafeInteger(receivedBytes) || receivedBytes <= bytes) return;
          bytes = receivedBytes;
          emit({ kind: 'request-progress', requestId: wire.requestId, receivedBytes });
        });
        active = false;
        throwIfAborted(signal);
        httpStatus = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599 ? response.status : undefined;
        const decoded = await decodeCompletion(wire.protocol, response);
        const completion = await platform.sealEvidence(wire.profileId, JSON.parse(JSON.stringify(decoded))) as Completion;
        throwIfAborted(signal);
        outcome = { status: 'success', completion, httpStatus };
      } catch (error) {
        const code = error instanceof Error ? error.message : error;
        outcome = signal.aborted || code === 'cancelled'
          ? { status: 'cancelled' }
          : { status: 'error', httpStatus, errorCode: typeof code === 'string' && errorCodes.has(code) ? code : 'request_failed' };
      } finally {
        active = false;
      }
      const request = {
        ...outcome, id: wire.requestId, endpointId: wire.profileId,
        startedAt: new Date(started).toISOString(), finishedAt: new Date().toISOString(),
        elapsedMs: Math.max(0, Date.now() - started),
      };
      results[index] = request;
      emit({ kind: 'request-settled', request });
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, prepared.length) }, () => dispatch()));
  run.requests = results.filter((request): request is RunRecord['requests'][number] => request !== undefined);
  const done = run.requests.filter(request => request.status === 'success').length;
  run.status = signal.aborted ? 'cancelled' : !done ? 'failed' : done === prepared.length ? 'completed' : 'partial';
  run.finishedAt = new Date().toISOString();
  input.finalize?.(run);
  await platform.saveRun(projectReport(run, { responseText: input.retainBodies, svg: input.retainBodies }));
  emit({ kind: 'run-finished', status: run.status });
  return run;
}
