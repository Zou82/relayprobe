import { useState } from 'react';
import { ArrowLeft, ArrowRight, Download, FileText, Search, Trash2, X } from 'lucide-react';
import { checkLabels, exportReport, projectReport, reportSummary, statusLabels } from '@relayprobe/core';
import type { Platform } from '@relayprobe/platform';
import type { Check, RunRecord, RunStatus } from '@relayprobe/schema';
import './reports.css';

export function ReportsView({ runs, platform, onClear }: {
  runs: RunRecord[]; platform: Platform; onClear: () => Promise<void>;
}) {
  const [check, setCheck] = useState<Check | ''>('');
  const [status, setStatus] = useState<RunStatus | ''>('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [format, setFormat] = useState<'json' | 'md'>('json');
  const [responseText, setResponseText] = useState(false);
  const [svg, setSvg] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const needle = query.trim().toLowerCase();
  const selected = runs.find(run => run.id === selectedId);
  const visible = runs.filter(run => (!check || check === run.check) && (!status || status === run.status) &&
    (!needle || run.targets.some(target => [target.name, target.host, target.model].some(value => value.toLowerCase().includes(needle)))));

  async function download(run: RunRecord) {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const result = await platform.exportFile(`relayprobe-${run.id}.${format}`, exportReport(run, format, { responseText, svg }));
      if (result === 'saved') setFeedback('报告已导出');
    } catch { setError('无法导出报告'); }
    finally { setBusy(false); }
  }

  async function clear() {
    setBusy(true);
    setError('');
    try { await onClear(); setSelectedId(''); setConfirmClear(false); }
    catch { setError('无法清除历史'); }
    finally { setBusy(false); }
  }

  return <div className="secondary-view reports-view">
    <section className="page-heading"><h1>报告</h1><button className="button quiet" disabled={!runs.length || busy} onClick={() => setConfirmClear(true)}><Trash2 size={15} />清除历史</button></section>
    {error && !confirmClear && <p className="form-error" role="alert">{error}</p>}
    {selected ? <section className="section-block">
      <button className="text-action report-back" onClick={() => { setSelectedId(''); setFeedback(''); }}><ArrowLeft size={15} />返回列表</button>
      <header className="section-title"><h2>运行详情</h2><span className="status-note">{statusLabels[selected.status]}</span></header>
      <dl className="report-meta">
        <dt>模块</dt><dd>{checkLabels[selected.check]}</dd>
        <dt>开始</dt><dd>{new Date(selected.startedAt).toLocaleString()} · {selected.timeZone}</dd>
        <dt>请求</dt><dd>{selected.actualRequests} / {selected.estimatedRequests}</dd>
        <dt>版本</dt><dd>{selected.version}</dd>
      </dl>
      {reportSummary(selected) && <p className="report-summary">{reportSummary(selected)}</p>}
      <ul className="report-targets">{selected.targets.map(target => <li key={target.endpointId}>
        <strong>{target.name}</strong><span>{target.host} · {target.protocol} · {target.model}</span>
        {target.rateCardSnapshot && <details><summary>费率快照</summary><pre>{JSON.stringify(target.rateCardSnapshot, null, 2)}</pre></details>}
      </li>)}</ul>
      {selected.requests.map((request, index) => <details className="report-request" key={request.id}>
        <summary>请求 {index + 1} · {request.status === 'success' ? '已响应' : request.status === 'error' ? 'API 出错' : '已取消'} · {request.elapsedMs} ms</summary>
        <pre>{JSON.stringify(projectReport({ ...selected, requests: [request] }, { responseText, svg }).requests[0], null, 2)}</pre>
      </details>)}
      {selected.evidence && <details className="report-request"><summary>模块证据</summary><pre>{JSON.stringify(projectReport(selected, { responseText, svg }).evidence, null, 2)}</pre></details>}
      <div className="report-export">
        <label className="field">导出格式<select value={format} onChange={event => setFormat(event.target.value as 'json' | 'md')}><option value="json">JSON</option><option value="md">Markdown</option></select></label>
        <label className="check-control"><input type="checkbox" checked={responseText} onChange={event => setResponseText(event.target.checked)} />包含已保存正文</label>
        {selected.check === 'pelican' && <label className="check-control"><input type="checkbox" checked={svg} onChange={event => setSvg(event.target.checked)} />包含已保存 SVG</label>}
        <button className="button primary" disabled={busy} onClick={() => void download(selected)}><Download size={15} />导出报告</button>
        {feedback && <span className="status-note" role="status">{feedback}</span>}
      </div>
    </section> : <>
      <div className="report-filters">
        <label className="field">模块<select value={check} onChange={event => setCheck(event.target.value as Check | '')}>
          <option value="">全部模块</option>{Object.entries(checkLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="field">状态<select value={status} onChange={event => setStatus(event.target.value as RunStatus | '')}>
          <option value="">全部状态</option>{Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className="field report-search">搜索端点<span><Search size={15} /><input type="search" value={query} onChange={event => setQuery(event.target.value)} /></span></label>
      </div>
      <section className="section-block history-view-list">{visible.length ? visible.map(run => <button type="button" className="history-detail report-row" key={run.id} onClick={() => {
        setSelectedId(run.id); setResponseText(false); setSvg(false); setError('');
      }}>
        <div><strong>{run.targets.map(target => target.name).join(' / ') || '本地'}</strong><span>{checkLabels[run.check]} · {new Date(run.startedAt).toLocaleString()}</span></div>
        <span className="history-result">{statusLabels[run.status]}</span><ArrowRight size={15} />
      </button>) : <div className="quiet-empty"><FileText size={17} />{runs.length ? '无匹配记录' : '暂无运行记录'}</div>}</section>
    </>}
    {confirmClear && <div className="modal-backdrop"><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="clear-title">
      <header className="dialog-header"><h2 id="clear-title">清除 {runs.length} 条运行记录？</h2><button className="icon-button" aria-label="关闭" disabled={busy} onClick={() => setConfirmClear(false)}><X size={16} /></button></header>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-footer"><button className="button quiet" autoFocus disabled={busy} onClick={() => setConfirmClear(false)}>返回</button><button className="button primary" disabled={busy} onClick={() => void clear()}>确认清除</button></footer>
    </section></div>}
  </div>;
}
