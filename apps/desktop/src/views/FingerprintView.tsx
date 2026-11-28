import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Fingerprint, RefreshCw, Square, X } from 'lucide-react';
import { createUuid } from '@relayprobe/platform/uuid';
import {
  BANK_FILES,
  FINGERPRINT_DEFAULT_CHALLENGE_COUNT,
  FINGERPRINT_MAX_CHALLENGES,
} from '@relayprobe/bank/manifest';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint, RequestResult, RunEvent } from '@relayprobe/schema';
import type { FingerprintAssets } from '@relayprobe/schema/fingerprint';
import { countFingerprintNumbers, runFingerprintRound } from '@relayprobe/core/fingerprint/index';
import { FingerprintResults } from '../components/FingerprintResults';
import './fingerprint.css';

type Result = Awaited<ReturnType<typeof runFingerprintRound>>;
type Preview = {
  endpoint: Endpoint;
  retainBodies: boolean;
  roundIndex: 1 | 2;
  challengeIds: string[];
  first?: Result;
};
type RequestSummary = {
  state: 'running' | RequestResult['status'];
  elapsedMs?: number;
  receivedBytes?: number;
  parsedNumbers?: number;
  responseModel?: string;
  errorCode?: string;
};
type Progress = {
  runId: string;
  challengeIds: string[];
  requests: Record<string, RequestSummary>;
};

const challengeIds = Array.from(
  { length: FINGERPRINT_MAX_CHALLENGES },
  (_, index) => `query-${String(index + 1).padStart(2, '0')}`,
);

let bundledBytes: Promise<FingerprintAssets> | undefined;
async function fetchBundledAsset(name: string): Promise<Uint8Array> {
  const response = await fetch(`${import.meta.env.BASE_URL}bank/${name}`, { redirect: 'error' });
  if (!response.ok) throw new Error('Fingerprint assets unavailable');
  return new Uint8Array(await response.arrayBuffer());
}

function loadBundledAssets(): Promise<FingerprintAssets> {
  return bundledBytes ??= Promise.all([
    fetchBundledAsset(BANK_FILES.bankBytes), fetchBundledAsset(BANK_FILES.detectorBytes), fetchBundledAsset(BANK_FILES.suiteBytes),
    fetchBundledAsset(BANK_FILES.extensionBytes),
  ]).then(([bank, detector, suite, extension]) => ({ bank, detector, suite, extension })).catch(error => {
    bundledBytes = undefined;
    throw error;
  });
}

function applyProgress(previous: Progress | undefined, event: RunEvent): Progress | undefined {
  if (!previous || previous.runId !== event.runId) return previous;
  const { requests } = previous;
  const updated = (id: string, item: RequestSummary) => ({ ...previous, requests: { ...requests, [id]: item } });
  switch (event.kind) {
    case 'request-started':
      return updated(event.requestId, { state: 'running' });
    case 'request-progress':
      return updated(event.requestId, { ...requests[event.requestId], receivedBytes: event.receivedBytes });
    case 'request-settled': {
      const { id, status: state, elapsedMs, completion, errorCode } = event.request;
      return updated(id, {
        state, elapsedMs, errorCode, responseModel: completion?.responseModel,
        parsedNumbers: completion ? countFingerprintNumbers(completion.text) : undefined,
      });
    }
    default:
      return previous;
  }
}

function FingerprintProgress({
  progress, challengeIds: selectedChallengeIds, result,
}: { progress: Progress; challengeIds: string[]; result?: Result }) {
  return <section className="section-block fingerprint-section">
    <header className="section-title"><div><h2>请求进度</h2><span className="section-count">{result?.run.actualRequests ?? Object.keys(progress.requests).length} / {selectedChallengeIds.length}</span></div></header>
    <ul className="fingerprint-requests" aria-live="polite">
      {selectedChallengeIds.map((id, index) => {
        const request = progress.requests[`${progress.runId}-${id}`];
        const diagnostic = result?.evidence.round.analysis.diagnostics[index];
        const parsed = diagnostic?.parsedNumbers ?? request?.parsedNumbers;
        const status = request?.state === 'success' ? '已收到' : request?.state === 'error' ? '请求失败' :
          request?.state === 'cancelled' ? '已取消' : result ? '未发送' : request ? '请求中' : '等待中';
        return <li key={id}>
          <code>{id}</code><span>{status}</span><span>{request?.elapsedMs === undefined ? '—' : `${request.elapsedMs} ms`}</span>
          <span>{parsed === undefined ? '—' : `${parsed} 个整数${diagnostic ? ` / 门槛 ${diagnostic.minimumNumbers}` : ''}`}</span>
          {request?.responseModel && <small>协议回显：{request.responseModel}</small>}
          {request?.errorCode && <small>{request.errorCode}</small>}
          {request?.receivedBytes !== undefined && request.state === 'running' && <small>已接收 {request.receivedBytes.toLocaleString()} B</small>}
        </li>;
      })}
    </ul>
  </section>;
}

export function FingerprintView({
  endpoints, platform, onRunComplete, onRunningChange, defaultRetainBodies = false, loadAssets = loadBundledAssets, estimateCost,
}: {
  endpoints: Endpoint[];
  platform: Platform;
  onRunComplete?: () => void | Promise<void>;
  onRunningChange?: (running: boolean) => void;
  defaultRetainBodies?: boolean;
  loadAssets?: () => Promise<FingerprintAssets>;
  estimateCost?: (endpoint: Endpoint) => string | undefined;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [challengeCount, setChallengeCount] = useState(FINGERPRINT_DEFAULT_CHALLENGE_COUNT);
  const [retainBodies, setRetainBodies] = useState(defaultRetainBodies);
  const [preview, setPreview] = useState<Preview>();
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState<Progress>();
  const [rounds, setRounds] = useState<Result[]>([]);
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => setRetainBodies(defaultRetainBodies), [defaultRetainBodies]);

  const endpoint = endpoints.find(item => item.id === selectedId);
  const validChallengeCount = Number.isSafeInteger(challengeCount) &&
    challengeCount >= 1 && challengeCount <= FINGERPRINT_MAX_CHALLENGES;
  const first = rounds[0];
  const last = rounds[rounds.length - 1];
  const canRetest = !!first && rounds.length === 1 && first.run.status !== 'cancelled' &&
    endpoint?.id === first.run.targets[0]?.endpointId && endpoint?.model === first.evidence.claimedModel;

  async function confirm() {
    if (!preview || active.current) return;
    const plan = preview;
    const controller = new AbortController();
    const runId = createUuid();
    active.current = controller;
    setPreview(undefined);
    setError('');
    setWorking(true);
    onRunningChange?.(true);
    setProgress({ runId, challengeIds: [...plan.challengeIds], requests: {} });
    if (plan.roundIndex === 1) setRounds([]);
    try {
      const bytes = await loadAssets();
      const result = await runFingerprintRound({
        runId, comparisonGroupId: plan.first?.evidence.comparisonGroupId ?? createUuid(),
        roundIndex: plan.roundIndex, endpoint: plan.endpoint, priorRound: plan.first?.evidence.round,
        retainBodies: plan.retainBodies,
        challengeCount: plan.challengeIds.length,
        challengeIds: plan.challengeIds,
      }, platform, bytes, controller.signal, event => setProgress(previous => applyProgress(previous, event)));
      setRounds(previous => [...previous, result]);
    } catch {
      setError('指纹检查未能完成。请核对端点配置与本地参考库。');
      setProgress(undefined);
      return;
    } finally {
      active.current = null;
      setWorking(false);
      onRunningChange?.(false);
    }
    try {
      await onRunComplete?.();
    } catch {
      setError('指纹结果已保存。历史记录刷新失败。');
    }
  }

  return <div className="secondary-view fingerprint-view">
    <section className="page-heading"><div><p className="eyebrow">MODEL FINGERPRINT</p><h1>模型指纹</h1></div></section>
    {endpoints.length || working ? <section className="section-block fingerprint-section">
      <header className="section-title"><div><h2>挑战配置</h2><span className="section-count">{challengeCount} 个请求</span></div></header>
      <label className="field">目标端点
        <select value={selectedId} disabled={working || Boolean(preview)} onChange={event => {
          setSelectedId(event.target.value);
          setRounds([]);
          setProgress(undefined);
          setError('');
        }}>
          <option value="">选择端点</option>
          {endpoints.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label className="field fingerprint-count-field">挑战组数
        <input aria-label="挑战组数" type="number" min="1" max={FINGERPRINT_MAX_CHALLENGES} step="1"
          value={Number.isNaN(challengeCount) ? '' : challengeCount}
          aria-invalid={!validChallengeCount}
          disabled={working || Boolean(preview)}
          onChange={event => setChallengeCount(event.target.value === '' ? Number.NaN : event.target.valueAsNumber)}
          onBlur={() => {
            if (!validChallengeCount) {
              setChallengeCount(Number.isFinite(challengeCount)
                ? Math.max(1, Math.min(FINGERPRINT_MAX_CHALLENGES, Math.trunc(challengeCount)))
                : FINGERPRINT_DEFAULT_CHALLENGE_COUNT);
            }
          }} />
      </label>
      {endpoint && <p className="fingerprint-model">{endpoint.model}</p>}
      <label className="check-control"><input type="checkbox" checked={retainBodies} disabled={working || Boolean(preview)}
        onChange={event => setRetainBodies(event.target.checked)} />将响应正文写入记录</label>
      <div className="fingerprint-actions">
        <button className="button primary" disabled={!endpoint || !validChallengeCount || working || Boolean(preview)} onClick={() =>
          endpoint && validChallengeCount && setPreview({
            endpoint: { ...endpoint }, retainBodies, roundIndex: 1,
            challengeIds: challengeIds.slice(0, challengeCount),
          })}><Fingerprint size={16} />开始指纹检查</button>
        {canRetest && <button className="button quiet" disabled={working || Boolean(preview)} onClick={() =>
          endpoint && setPreview({
            endpoint: { ...endpoint }, retainBodies, roundIndex: 2, first,
            challengeIds: [...first.evidence.challengeIds],
          })}><RefreshCw size={15} />发起第二轮复测</button>}
        {working && <button className="button quiet" onClick={() => active.current?.abort()}><Square size={14} />取消运行</button>}
      </div>
    </section> : <section className="view-placeholder"><Fingerprint size={21} /><p className="status-note">尚无端点</p></section>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {working && progress && <FingerprintProgress progress={progress} challengeIds={progress.challengeIds} />}
    {rounds.map(result => <FingerprintResults key={result.run.id} {...result} />)}
    {!working && progress && <FingerprintProgress progress={progress} challengeIds={progress.challengeIds} result={last?.run.id === progress.runId ? last : undefined} />}
    {preview && <div className="modal-backdrop" onClick={event => { if (event.target === event.currentTarget) setPreview(undefined); }}>
      <section className="dialog fingerprint-preview" role="dialog" aria-modal="true" aria-labelledby="fingerprint-confirm-title"
        onKeyDown={event => { if (event.key === 'Escape') setPreview(undefined); }}>
        <header className="dialog-header"><h2 id="fingerprint-confirm-title">确认指纹请求</h2>
          <button autoFocus className="icon-button" aria-label="关闭" title="关闭" onClick={() => setPreview(undefined)}><X size={18} /></button>
        </header>
        <dl className="fingerprint-details">
          <dt>目标端点</dt><dd>{preview.endpoint.name}</dd><dt>主机</dt><dd>{new URL(preview.endpoint.baseUrl).host}</dd>
          <dt>协议</dt><dd>{preview.endpoint.protocol}</dd><dt>标称模型</dt><dd>{preview.endpoint.model}</dd>
          <dt>轮次</dt><dd>第 {preview.roundIndex} 轮</dd>
          <dt>挑战范围</dt><dd>{preview.challengeIds[0]} – {preview.challengeIds[preview.challengeIds.length - 1]}</dd>
          <dt>预计请求</dt><dd>{preview.challengeIds.length} 次</dd>
          <dt>并发上限</dt><dd>{preview.endpoint.maxFingerprintConcurrency ?? 3}</dd>
          <dt>预算估算</dt><dd>{estimateCost?.(preview.endpoint) ?? '未知'}</dd>
        </dl>
        <footer className="dialog-footer"><button className="button quiet" onClick={() => setPreview(undefined)}>返回</button>
          <button className="button primary" onClick={() => void confirm()}>确认发送<ArrowRight size={15} /></button></footer>
      </section>
    </div>}
  </div>;
}
