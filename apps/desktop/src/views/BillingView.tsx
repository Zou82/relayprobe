import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Play, Settings2, Square, X } from 'lucide-react';
import { createUuid } from '@relayprobe/platform/uuid';
import { projectReport, runProbes } from '@relayprobe/core';
import { noChargeEvidence } from '@relayprobe/core/billing/charges';
import { formatMicros, priceUsage, rateCardSchema } from '@relayprobe/core/billing/price';
import { BILLING_REPEATS, BILLING_VERSION, billingProbes, estimateVisibleInput } from '@relayprobe/core/billing/probes';
import { normalizeUsage } from '@relayprobe/core/billing/usage';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint, Json, Probe, RequestResult, RunRecord, Tokenizer } from '@relayprobe/schema';
import type { ChargeEvidence, EstimateResult, RateCard } from '@relayprobe/schema/billing';
import { ChargeEvidenceForm } from '../components/ChargeEvidenceForm';
import { RateCardEditor, categoryLabels } from '../components/RateCardEditor';
import './billing.css';

type Plan = { id: string; endpoint: Endpoint; probes: Probe[]; estimates: EstimateResult[]; rate?: RateCard; quote?: string };
type Rows = Record<string, RequestResult>;

function auditRows(plan: Plan, results: Rows) {
  return plan.probes.map((probe, index) => {
    const request = results[probe.id];
    const usage = normalizeUsage(plan.endpoint.protocol, request?.completion?.usage);
    const estimate = plan.estimates[index];
    const difference = usage.totalInputTokens !== undefined && estimate.visibleInputTokens !== undefined
      ? usage.totalInputTokens - estimate.visibleInputTokens : undefined;
    return { repeats: BILLING_REPEATS[index], request, usage, estimate, difference, fee: plan.rate && priceUsage(usage, plan.rate) };
  });
}

function sumFees(amounts: (string | undefined)[]) {
  if (amounts.some(amount => amount === undefined)) return undefined;
  return String(amounts.reduce((total, amount) => total + BigInt(amount!), 0n));
}

export function BillingView({ endpoints, platform, onRunsChanged }: {
  endpoints: Endpoint[]; platform: Platform; onRunsChanged: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState('');
  const [tokenizer, setTokenizer] = useState<Tokenizer>();
  const [rates, setRates] = useState<RateCard[]>([]);
  const [editing, setEditing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [confirming, setConfirming] = useState<Plan>();
  const [displayed, setDisplayed] = useState<Plan>();
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<Rows>({});
  const [inFlight, setInFlight] = useState('');
  const [run, setRun] = useState<RunRecord>();
  const [error, setError] = useState('');
  const active = useRef<AbortController | null>(null);
  const endpoint = endpoints.find(item => item.id === selectedId) ?? endpoints[0];
  const card = rates.find(item => item.id === (endpoint?.rateCardId ?? endpoint?.id));
  const rows = displayed ? auditRows(displayed, results) : [];
  const total = run ? sumFees(rows.map(row => row.fee?.totalMicros)) : undefined;
  useEffect(() => {
    let mounted = true;
    void platform.listRateCards().then(items => {
      if (mounted) setRates(items.flatMap(item => {
        const parsed = rateCardSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }));
    }).catch(() => { if (mounted) setError('无法读取费率'); });
    return () => { mounted = false; active.current?.abort(); };
  }, [platform]);

  async function prepare() {
    if (!endpoint || preparing || active.current) return;
    setError('');
    setPreparing(true);
    try {
      const id = createUuid();
      const probes = billingProbes(endpoint, id);
      const estimates = await Promise.all(probes.map(probe => estimateVisibleInput(probe, tokenizer ?? endpoint.tokenizer)));
      const quote = card && sumFees(estimates.map((estimate, index) => {
        const rate = { ...card, lines: { totalInput: card.lines.totalInput, output: card.lines.output } };
        return priceUsage({ protocol: endpoint.protocol, totalInputTokens: estimate.visibleInputTokens,
          outputTokens: probes[index].maxOutputTokens, notes: [], unknownFields: [] }, rate).totalMicros;
      }));
      setConfirming({ id, endpoint, probes, estimates, rate: card, quote });
    } catch { setError('无法准备核验请求'); }
    finally { setPreparing(false); }
  }

  async function send(plan: Plan) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setConfirming(undefined);
    setDisplayed(plan);
    setResults({});
    setRun(undefined);
    setRunning(true);
    try {
      const record = await runProbes({
        id: plan.id, check: 'billing', probes: plan.probes, version: BILLING_VERSION,
        parameters: { repeats: [...BILLING_REPEATS], tokenizer: plan.estimates[0].tokenizer, maxOutputTokens: 32 },
        retainBodies: false, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        finalize(record) {
          if (plan.rate) record.targets[0].rateCardSnapshot = JSON.parse(JSON.stringify(plan.rate));
          const audits = auditRows(plan, Object.fromEntries(record.requests.map(request => [request.id, request])));
          record.evidence = JSON.parse(JSON.stringify({ billing: {
            rows: audits.map(({ request, ...row }) => ({ ...row, requestId: request?.id })),
            theoreticalMicros: sumFees(audits.map(row => row.fee?.totalMicros)), charge: noChargeEvidence(),
          } }));
        },
      }, platform, controller.signal, event => {
        if (event.kind === 'request-started') setInFlight(event.requestId);
        if (event.kind === 'request-settled') setResults(previous => ({ ...previous, [event.request.id]: event.request }));
      });
      setRun(record);
      await onRunsChanged();
    } catch { setError('无法完成核验或保存记录'); }
    finally { active.current = null; setInFlight(''); setRunning(false); }
  }

  async function saveCharge(record: RunRecord, charge: ChargeEvidence) {
    const previous = record.evidence as { billing: Record<string, Json> };
    const updated = { ...record, evidence: JSON.parse(JSON.stringify({ billing: { ...previous.billing, charge } })) };
    await platform.saveRun(projectReport(updated, { responseText: false, svg: false }));
    setRun(updated);
    await onRunsChanged();
  }

  return <div className="secondary-view billing-view">
    <section className="page-heading"><h1>计费核验</h1>
      {running ? <button className="button quiet" onClick={() => active.current?.abort()}><Square size={15} />取消运行</button>
        : <button className="button primary" disabled={!endpoint || preparing} onClick={() => void prepare()}><Play size={15} />{preparing ? '准备中' : '开始核验'}</button>}
    </section>
    {error && <p className="form-error" role="alert">{error}</p>}
    {endpoint ? <section className="section-block">
      <div className="billing-fields">
        <label className="field">目标端点<select disabled={running || preparing} value={endpoint.id} onChange={event => { setSelectedId(event.target.value); setTokenizer(undefined); }}>
          {endpoints.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <label className="field">本地分词器<select disabled={running || preparing} value={tokenizer ?? endpoint.tokenizer} onChange={event => setTokenizer(event.target.value as Tokenizer)}>
          <option value="unsupported">不估算</option><option>o200k_base</option><option>cl100k_base</option><option>r50k_base</option>
        </select></label>
      </div>
      <div className="billing-actions billing-rate-bar"><span className="status-note">{card ? `${card.currency} · v${card.version}` : '费率未配置'}</span>
        <button className="button quiet" disabled={running || preparing} onClick={() => setEditing(true)}><Settings2 size={15} />编辑费率</button></div>
    </section> : <div className="quiet-empty">尚无端点</div>}
    {displayed && <section className="section-block billing-results">
      <header className="section-title"><div><h2>用量对照</h2><span className="section-count">{Object.keys(results).length} / 3</span></div>
        <span className="status-note">{displayed.endpoint.name}{run?.status === 'cancelled' ? ' · 已取消' : ''}</span></header>
      <div className="billing-table-scroll" tabIndex={0} role="region" aria-label="三档用量明细">
        <table className="billing-table" aria-label="用量对照"><thead><tr><th>档位</th><th>请求</th><th>本地输入</th><th>API 输入</th><th>API 输出</th><th>输入差值</th><th>理论费用</th></tr></thead>
          <tbody>{rows.map((row, index) => <tr key={row.repeats}><th scope="row">{row.repeats}×</th>
            <td>{row.request?.status === 'success' ? '已收到' : row.request?.status === 'error' ? 'API 出错' : row.request?.status === 'cancelled' ? '已取消' : inFlight === displayed.probes[index].id ? '请求中' : running ? '等待中' : '未发送'}</td>
            <td>{row.estimate.visibleInputTokens ?? '—'}</td><td>{row.usage.totalInputTokens ?? '—'}</td><td>{row.usage.outputTokens ?? '—'}</td>
            <td>{row.difference === undefined ? '—' : row.difference > 0 ? `+${row.difference}` : row.difference}</td>
            <td>{row.fee?.totalMicros !== undefined ? `${row.fee.currency} ${formatMicros(row.fee.totalMicros, displayed.rate?.currencyDecimals)}` : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>
      <p className="status-note">{displayed.estimates[0].caveats[0]}</p>
      {rows.map(({ repeats, request, usage, fee }) => request && <details className="billing-raw" key={repeats}>
        <summary>{repeats}× · {usage.raw === undefined ? request.errorCode ?? '未提供 usage' : '原始 usage'}</summary>
        {usage.raw !== undefined && <pre>{JSON.stringify(usage.raw, null, 2)}</pre>}
        {usage.notes.map(note => <p key={note}>{note}</p>)}
        {fee && <>{fee.lines.map(line => <p key={line.category}>{categoryLabels[line.category]} · {line.tokens} · {fee.currency} {formatMicros(line.amountMicros)}</p>)}
          {fee.unknownCategories.length > 0 && <p>缺少计数或费率：{fee.unknownCategories.map(category => categoryLabels[category]).join('、')}</p>}</>}
      </details>)}
      {run && <p className="billing-amount"><span>三档理论费用</span><strong>{total === undefined ? '不可用' : `${displayed.rate?.currency} ${formatMicros(total, displayed.rate?.currencyDecimals)}`}</strong></p>}
    </section>}
    {run && <ChargeEvidenceForm key={run.id} run={run} currency={displayed?.rate?.currency} theoreticalMicros={total} onSave={charge => saveCharge(run, charge)} />}
    {editing && endpoint && <RateCardEditor initial={card} onClose={() => setEditing(false)} onSave={async draft => {
      const saved = await platform.saveRateCard({ ...draft, id: card?.id ?? endpoint.id });
      setRates(previous => [...previous.filter(item => item.id !== saved.id), saved]);
    }} />}
    {confirming && <div className="modal-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="billing-confirm-title" onKeyDown={event => { if (event.key === 'Escape') setConfirming(undefined); }}>
      <header className="dialog-header"><h2 id="billing-confirm-title">确认计费请求</h2><button className="icon-button" aria-label="关闭" onClick={() => setConfirming(undefined)}><X size={18} /></button></header>
      <div className="preview-grid"><span>目标</span><strong>{confirming.endpoint.name}</strong><span>主机</span><strong>{new URL(confirming.endpoint.baseUrl).host}</strong>
        <span>协议</span><strong>{confirming.endpoint.protocol}</strong><span>请求数</span><strong>3 次</strong><span>输入档</span><strong>4× / 16× / 64×</strong>
        <span>输出上限</span><strong>每次 32 Token</strong><span>预算估算</span><strong>{confirming.quote === undefined ? '不可用' : `${confirming.rate?.currency} ${formatMicros(confirming.quote)}`}</strong></div>
      <footer className="dialog-footer"><button className="button quiet" autoFocus onClick={() => setConfirming(undefined)}>返回</button><button className="button primary" onClick={() => void send(confirming)}>确认发送<ArrowRight size={15} /></button></footer>
    </section></div>}
  </div>;
}
