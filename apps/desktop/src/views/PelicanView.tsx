import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, Square, X } from 'lucide-react';
import { createUuid } from '@relayprobe/platform/uuid';
import { encodeProbe, runProbes } from '@relayprobe/core';
import { extractSvg } from '@relayprobe/core/pelican/extract';
import { sanitizeSvgPreview } from '@relayprobe/core/pelican/sanitize-preview';
import {
  PELICAN_MAX_OUTPUT_TOKENS, PELICAN_PROMPT, PELICAN_PROMPT_SHA256, PELICAN_PROMPT_VERSION,
} from '@relayprobe/core/pelican/prompt.v1';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint, Json, Probe, RunStatus } from '@relayprobe/schema';
import { PelicanResultPane, type PelicanPaneState } from '../components/PelicanResultPane';
import './pelican.css';

const runLabels: Record<RunStatus, string> = {
  running: '运行中', completed: 'API 请求已完成', partial: 'API 请求部分完成',
  failed: 'API 请求未完成', cancelled: '运行已取消',
};

type Plan = { id: string; probes: Probe[]; retainBodies: boolean };

export function PelicanView({ endpoints, platform, onRunFinished, defaultRetainBodies = false }: {
  endpoints: Endpoint[];
  platform: Platform;
  onRunFinished?: () => void | Promise<void>;
  defaultRetainBodies?: boolean;
}) {
  const [primaryId, setPrimaryId] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [retainBodies, setRetainBodies] = useState(defaultRetainBodies);
  const [confirming, setConfirming] = useState<Plan>();
  const [displayed, setDisplayed] = useState<Plan>();
  const [states, setStates] = useState<Record<string, PelicanPaneState>>({});
  const [status, setStatus] = useState<RunStatus>();
  const [error, setError] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => setRetainBodies(defaultRetainBodies), [defaultRetainBodies]);

  const primary = endpoints.find(endpoint => endpoint.id === primaryId) ?? endpoints[0];
  const references = endpoints.filter(endpoint => endpoint.id !== primary?.id);
  const reference = references.find(endpoint => endpoint.id === referenceId);
  const running = status === 'running';

  function planRun() {
    if (!primary || active.current) return;
    setError(false);
    setConfirming({
      id: createUuid(), retainBodies,
      probes: (reference ? [primary, reference] : [primary]).map(endpoint => ({
        id: createUuid(), endpoint, prompt: PELICAN_PROMPT, stream: false,
        maxOutputTokens: PELICAN_MAX_OUTPUT_TOKENS,
      })),
    });
  }

  async function confirm(plan: Plan) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setConfirming(undefined);
    setDisplayed(plan);
    setStates({});
    setStatus('running');
    try {
      const run = await runProbes({
        id: plan.id, check: 'pelican', probes: plan.probes, version: PELICAN_PROMPT_VERSION,
        parameters: { promptSha256: PELICAN_PROMPT_SHA256, maxOutputTokens: PELICAN_MAX_OUTPUT_TOKENS, stream: false },
        retainBodies: plan.retainBodies, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        finalize(record) {
          const results = record.requests.map(request => {
            const extraction = request.completion && extractSvg(request.completion.text);
            const svg = extraction && {
              status: extraction.status,
              ...(extraction.source ? {
                preview: sanitizeSvgPreview(extraction.source).status,
                ...(plan.retainBodies ? { source: extraction.source } : {}),
              } : {}),
            };
            return { requestId: request.id, svg };
          });
          record.evidence = JSON.parse(JSON.stringify({ results })) as Json;
        },
      }, platform, controller.signal, event => {
        if (event.kind === 'request-started') {
          setStates(previous => ({ ...previous, [event.requestId]: 'running' }));
        } else if (event.kind === 'request-settled') {
          setStates(previous => ({ ...previous, [event.request.id]: event.request }));
        }
      });
      setStatus(run.status);
      await onRunFinished?.();
    } catch {
      setStatus(controller.signal.aborted ? 'cancelled' : 'failed');
      setError(true);
    } finally {
      active.current = null;
    }
  }

  return <div className="secondary-view pelican-view">
    <section className="page-heading">
      <h1>鹈鹕对照</h1>
      {running
        ? <button className="button quiet" aria-label="取消运行" title="取消运行" onClick={() => active.current?.abort()}><Square size={15} /></button>
        : <button className="button primary" disabled={!primary} onClick={planRun}><Play size={15} />生成</button>}
    </section>
    <section className="section-block" aria-label="生成配置">
      <div className="pelican-prompt"><span>{PELICAN_PROMPT_VERSION}</span><code>{PELICAN_PROMPT}</code></div>
      {primary
        ? <div className="pelican-targets">
          <label className="field">目标端点<select value={primary.id} disabled={running} onChange={event => {
            setPrimaryId(event.target.value);
            if (event.target.value === referenceId) setReferenceId('');
          }}>{endpoints.map(endpoint => <option key={endpoint.id} value={endpoint.id}>{endpoint.name}</option>)}</select></label>
          <label className="field">参考端点<select value={reference?.id ?? ''} disabled={running || references.length === 0} onChange={event => setReferenceId(event.target.value)}>
            <option value="">不选择</option>{references.map(endpoint => <option key={endpoint.id} value={endpoint.id}>{endpoint.name}</option>)}
          </select></label>
          <label className="check-control"><input type="checkbox" checked={retainBodies} disabled={running} onChange={event => setRetainBodies(event.target.checked)} />保存响应正文</label>
        </div>
        : <div className="quiet-empty">尚无端点</div>}
    </section>
    {displayed && <section className="section-block" aria-label="对照结果">
      <header className="section-title"><h2>对照结果</h2><span className="status-note" role="status">{status && runLabels[status]}</span></header>
      {error && <p className="form-error" role="alert">无法完成运行或读取本地记录</p>}
      <div className="pelican-results">{displayed.probes.map(({ id, endpoint }) =>
        <PelicanResultPane key={id} endpoint={endpoint} platform={platform} state={states[id] ?? (status === 'cancelled' ? 'cancelled' : 'queued')} />)}</div>
    </section>}
    {confirming && <div className="modal-backdrop">
      <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="pelican-confirm-title" onKeyDown={event => {
        if (event.key === 'Escape') setConfirming(undefined);
      }}>
        <header className="dialog-header"><h2 id="pelican-confirm-title">确认请求</h2><button className="icon-button" aria-label="关闭" title="关闭" onClick={() => setConfirming(undefined)}><X size={18} /></button></header>
        <div className="preview-grid pelican-plan">
          <span>版本</span><strong>{PELICAN_PROMPT_VERSION}</strong>
          <span>请求数</span><strong>{confirming.probes.length}</strong>
          <span>输出上限</span><strong>{PELICAN_MAX_OUTPUT_TOKENS} tokens</strong>
          <span>预计费用</span><strong>缺少可用估算</strong>
        </div>
        {confirming.probes.map(probe => {
          const wire = encodeProbe(probe);
          return <details className="pelican-request-details" key={probe.id}>
            <summary>{probe.endpoint.name} · {new URL(wire.url).host} · {wire.protocol}</summary>
            <pre tabIndex={0}>{JSON.stringify(wire.body, null, 2)}</pre>
          </details>;
        })}
        <footer className="dialog-footer">
          <button className="button quiet" autoFocus onClick={() => setConfirming(undefined)}>返回</button>
          <button className="button primary" onClick={() => void confirm(confirming)}>确认发送<ArrowRight size={15} /></button>
        </footer>
      </section>
    </div>}
  </div>;
}
