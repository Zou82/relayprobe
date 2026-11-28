import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Activity, ArrowRight, Check, Clock3, Fingerprint, FlaskConical, History, Plus, Radio, Settings2, ShieldCheck, Trash2, X } from 'lucide-react';
import { createUuid } from '@relayprobe/platform/uuid';
import type { Check as CheckType, Endpoint, EndpointDraft, RunRecord } from '@relayprobe/schema';
import { checkLabels, runProbes, statusLabels } from '@relayprobe/core';
import { desktopPlatform } from './platform/desktop';
import { FingerprintView } from './views/FingerprintView';
import { PelicanView } from './views/PelicanView';
import { BillingView } from './views/BillingView';
import { ReportsView } from './views/ReportsView';
import { SettingsView } from './views/SettingsView';

type View = 'workbench' | 'fingerprint' | 'pelican' | 'billing' | 'reports' | 'settings';
type NavigationItem = { id: View; label: string; icon: typeof Activity };
const navigation: NavigationItem[] = [
  { id: 'workbench', label: '工作台', icon: Activity },
  { id: 'fingerprint', label: '模型指纹', icon: Fingerprint },
  { id: 'pelican', label: '鹈鹕对照', icon: FlaskConical },
  { id: 'billing', label: '计费核验', icon: Radio },
  { id: 'reports', label: '报告', icon: History },
  { id: 'settings', label: '设置', icon: Settings2 },
];
const draftDefaults = (): EndpointDraft => ({
  name: '', baseUrl: '', model: '', protocol: 'chat', allowLocalHttp: false, timeoutMs: 60_000,
  tokenizer: 'unsupported', maxFingerprintConcurrency: 3,
});

function EndpointForm({ initial, onClose, onSave }: {
  initial?: Endpoint;
  onClose: () => void;
  onSave: (draft: EndpointDraft, key: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<EndpointDraft>(initial ?? draftDefaults());
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const update = <K extends keyof EndpointDraft>(field: K, value: EndpointDraft[K]) => setDraft(previous => ({ ...previous, [field]: value }));
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try { await onSave(draft, key); setKey(''); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '保存失败'); }
    finally { setSaving(false); }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="dialog endpoint-dialog" role="dialog" aria-modal="true" aria-labelledby="endpoint-title" onSubmit={save}>
      <header className="dialog-header">
        <h2 id="endpoint-title">{initial ? '编辑端点' : '添加端点'}</h2>
        <button className="icon-button" type="button" aria-label="关闭" onClick={onClose}><X size={18} /></button>
      </header>
      <label className="field">名称<input required aria-label="名称" autoFocus maxLength={80} value={draft.name} onChange={event => update('name', event.target.value)} /></label>
      <label className="field">Base URL<input required aria-label="Base URL" type="url" placeholder="https://gateway.example/v1" value={draft.baseUrl} onChange={event => update('baseUrl', event.target.value)} /></label>
      <fieldset className="protocol-field">
        <legend>协议</legend>
        <label><input type="radio" name="protocol" value="chat" checked={draft.protocol === 'chat'} onChange={() => update('protocol', 'chat')} />Chat Completions</label>
        <label><input type="radio" name="protocol" value="responses" checked={draft.protocol === 'responses'} onChange={() => update('protocol', 'responses')} />Responses</label>
        <label><input type="radio" name="protocol" value="messages" checked={draft.protocol === 'messages'} onChange={() => update('protocol', 'messages')} />Messages</label>
      </fieldset>
      <label className="field">标称模型<input required aria-label="标称模型" value={draft.model} maxLength={200} onChange={event => update('model', event.target.value)} /></label>
      <label className="field">API Key<input aria-label="API Key" type="password" autoComplete="new-password" placeholder={initial ? '留空以保留现有密钥' : ''} value={key} onChange={event => setKey(event.target.value)} required={!initial} /></label>
      <label className="check-control"><input type="checkbox" checked={draft.allowLocalHttp} onChange={event => update('allowLocalHttp', event.target.checked)} />允许本机环回 HTTP</label>
      <label className="field compact-field">超时（秒）<input aria-label="超时（秒）" type="number" min="1" max="600" value={Math.floor(draft.timeoutMs / 1000)} onChange={event => update('timeoutMs', Number(event.target.value) * 1000)} /></label>
      <label className="field compact-field">指纹并发数<input aria-label="指纹并发数" type="number" min="1" max="10" step="1"
        value={draft.maxFingerprintConcurrency ?? 3}
        onChange={event => update('maxFingerprintConcurrency', Number(event.target.value))} /></label>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-footer"><button type="button" className="button quiet" onClick={onClose}>取消</button><button type="submit" className="button primary" disabled={saving}>{saving ? '保存中' : '保存端点'}<ArrowRight size={15} /></button></footer>
    </form>
  </div>;
}

function PreviewDialog({ endpoint, onClose, onConfirm }: {
  endpoint: Endpoint; onClose: () => void; onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function confirm() {
    setBusy(true);
    setError('');
    try { await onConfirm(); onClose(); } catch (reason) { setError(reason instanceof Error ? reason.message : '请求失败'); }
    finally { setBusy(false); }
  }
  return <div className="modal-backdrop">
    <section className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title" aria-label="确认请求">
      <header className="dialog-header"><h2 id="confirm-title">确认请求</h2><button className="icon-button" type="button" aria-label="关闭" onClick={onClose}><X size={18} /></button></header>
      <div className="preview-grid"><span>端点</span><strong>{endpoint.name}</strong><span>主机</span><strong>{new URL(endpoint.baseUrl).host}</strong><span>协议</span><strong>{endpoint.protocol}</strong><span>请求数</span><strong>1</strong></div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <footer className="dialog-footer"><button type="button" className="button quiet" onClick={onClose}>返回</button><button type="button" className="button primary" disabled={busy} onClick={() => void confirm()}>{busy ? '请求中' : '确认发送'}<ArrowRight size={15} /></button></footer>
    </section>
  </div>;
}

export function App() {
  const [view, setView] = useState<View>('workbench');
  const [visited, setVisited] = useState<Partial<Record<View, true>>>({});
  const [endpoints, setEndpoints] = useState<Endpoint[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [editing, setEditing] = useState<Endpoint | null | false>(false);
  const [confirming, setConfirming] = useState<Endpoint | null>(null);
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(true);
  const [running, setRunning] = useState<string | null>(null);
  const [fingerprintRunning, setFingerprintRunning] = useState(false);
  const [retainBodies, setRetainBodies] = useState(() => localStorage.getItem('relayprobe-retain-bodies') === 'true');

  async function refresh() {
    const [profiles, history] = await Promise.all([desktopPlatform.listEndpoints(), desktopPlatform.listRuns()]);
    setEndpoints(profiles);
    setRuns(history);
    setConnected(true);
  }
  useEffect(() => {
    void refresh().catch(reason => {
      setConnected(false);
      setError(reason instanceof Error ? reason.message : '桌面桥接不可用');
    });
  }, []);

  const sortedRuns = useMemo(() => [...runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [runs]);
  const checkedCount = (check: CheckType) => sortedRuns.filter(run => run.check === check).length;

  function navigate(next: View) {
    setVisited(previous => previous[next] ? previous : { ...previous, [next]: true });
    setView(next);
  }

  async function saveEndpoint(draft: EndpointDraft, key: string) {
    await desktopPlatform.saveEndpoint(draft, key || undefined);
    await refresh();
  }
  async function runConnection(endpoint: Endpoint) {
    setRunning(endpoint.id);
    setError('');
    const probe = {
      id: createUuid(), endpoint, prompt: 'Reply with the number 1.', stream: false, maxOutputTokens: 16,
    };
    try {
      const run = await runProbes({
        id: createUuid(), check: 'connection', probes: [probe], version: 'connection-v1',
        parameters: { purpose: 'connection' }, retainBodies: false, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }, desktopPlatform, new AbortController().signal, () => {});
      await refresh();
      setError(run.status === 'completed' ? '' : '请求未完成');
    } finally { setRunning(null); }
  }
  async function removeEndpoint(endpoint: Endpoint) {
    if (!window.confirm(`删除端点「${endpoint.name}」及其凭据？`)) return;
    try { await desktopPlatform.deleteEndpoint(endpoint.id); await refresh(); setError(''); }
    catch { setError('无法删除端点，请重试'); }
  }

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand-lockup"><span className="brand-symbol"><ShieldCheck size={19} /></span><span className="brand-name">RelayProbe</span><span className="brand-build">LOCAL</span></div>
      <nav aria-label="主导航" className="main-nav">{navigation.map(item => {
        const Icon = item.icon;
        const busy = item.id === 'fingerprint' && fingerprintRunning;
        return <button key={item.id} className={`nav-item ${view === item.id ? 'active' : ''}`} aria-current={view === item.id ? 'page' : undefined}
          aria-label={busy ? `${item.label}，运行中` : undefined} title={busy ? '指纹检查运行中' : undefined} onClick={() => navigate(item.id)}>
          <Icon size={17} className={busy ? 'nav-working' : undefined} /><span>{item.label}</span>
          {item.id !== 'workbench' && item.id !== 'reports' && <span className="nav-indicator" />}
        </button>;
      })}</nav>
      <div className="sidebar-footer"><span className={`status-dot ${connected ? 'online' : 'offline'}`} /><span>{connected ? '本机存储' : '桌面端不可用'}</span></div>
    </aside>
    <main className="main-pane">
      <header className="topbar">
        <div className="breadcrumb"><span>RelayProbe</span><span className="breadcrumb-slash">/</span><strong>{navigation.find(item => item.id === view)?.label}</strong></div>
        <div className="topbar-meta"><span className="environment-indicator"><span className={`status-dot ${connected ? 'online' : 'offline'}`} />{connected ? '本地运行' : '未连接'}</span></div>
      </header>
      {visited.fingerprint && <div hidden={view !== 'fingerprint'}><FingerprintView endpoints={endpoints} platform={desktopPlatform}
        defaultRetainBodies={retainBodies} onRunComplete={refresh} onRunningChange={setFingerprintRunning} /></div>}
      {visited.pelican && <div hidden={view !== 'pelican'}><PelicanView endpoints={endpoints} platform={desktopPlatform}
        defaultRetainBodies={retainBodies} onRunFinished={refresh} /></div>}
      {visited.billing && <div hidden={view !== 'billing'}><BillingView endpoints={endpoints} platform={desktopPlatform} onRunsChanged={refresh} /></div>}
      {view === 'reports' ? <ReportsView runs={sortedRuns} platform={desktopPlatform} onClear={async () => { await desktopPlatform.clearRuns(); await refresh(); }} />
      : view === 'settings' ? <SettingsView endpoints={endpoints} platform={desktopPlatform} retainBodies={retainBodies} onRetainBodies={value => {
        localStorage.setItem('relayprobe-retain-bodies', String(value));
        setRetainBodies(value);
      }} />
      : view === 'workbench' && <div className="workbench">
        <section className="page-heading"><div><p className="eyebrow">RELAY GATEWAY REVIEW</p><h1>工作台</h1></div><button className="button primary add-target" onClick={() => setEditing(null)} disabled={!connected}><Plus size={16} />添加端点</button></section>
        {error && <p className="inline-error" role="status">{error}</p>}
        <section className="section-block">
          <header className="section-title"><div><h2>活动端点</h2><span className="section-count">{endpoints.length.toString().padStart(2, '0')}</span></div><button className="button subtle" onClick={() => setEditing(null)} disabled={!connected}><Plus size={15} />端点</button></header>
          <div className="endpoint-table">
            {endpoints.length === 0 ? <div className="empty-row"><span className="empty-rule" /><p>{connected ? '尚无端点' : '桌面运行时不可用'}</p><button className="text-action" onClick={() => setEditing(null)} disabled={!connected}>创建端点<ArrowRight size={14} /></button></div> : endpoints.map(endpoint => <article className="endpoint-row" key={endpoint.id}>
              <div className="endpoint-main"><span className="endpoint-glyph"><Radio size={17} /></span><div className="endpoint-identity"><strong>{endpoint.name}</strong><span className="endpoint-url">{endpoint.baseUrl}</span></div></div>
              <div className="endpoint-meta"><span className="model-label">{endpoint.model}</span><span className="protocol-label">{endpoint.protocol}</span></div>
              <div className="endpoint-actions"><button className="icon-button test-action" title="模拟连接" aria-label="模拟连接" disabled={running === endpoint.id} onClick={() => setConfirming(endpoint)}><ArrowRight size={16} /></button><button className="icon-button" title="编辑端点" aria-label="编辑端点" onClick={() => setEditing(endpoint)}><Settings2 size={16} /></button><button className="icon-button danger-action" title="删除端点" aria-label="删除端点" onClick={() => void removeEndpoint(endpoint)}><Trash2 size={16} /></button></div>
            </article>)}
          </div>
        </section>
        <section className="section-block recent-block">
          <header className="section-title"><div><h2>最近运行</h2><span className="section-count">{sortedRuns.length.toString().padStart(2, '0')}</span></div><button className="text-action" onClick={() => navigate('reports')}>全部记录<ArrowRight size={14} /></button></header>
          {sortedRuns.length === 0 ? <div className="quiet-empty"><Clock3 size={16} /><span>暂无运行记录</span></div> : sortedRuns.slice(0, 6).map(run => <div className="history-row" key={run.id}>
            <span className={`run-status ${run.status}`}><Check size={14} /></span><span className="history-kind">{checkLabels[run.check]}</span><span className="history-target">{run.targets[0]?.name ?? '本地'}</span><span className="history-timing">{new Date(run.startedAt).toLocaleString()}</span><span className="history-result">{statusLabels[run.status]}</span>
          </div>)}
        </section>
        <section className="module-strip" aria-label="核验模块">
          <button className="module-state" onClick={() => navigate('fingerprint')}><span><Fingerprint size={16} />模型指纹</span><strong>{fingerprintRunning ? '运行中' : checkedCount('fingerprint') ? `${checkedCount('fingerprint')} 次运行` : '等待运行'}</strong></button>
          <button className="module-state" onClick={() => navigate('pelican')}><span><FlaskConical size={16} />鹈鹕对照</span><strong>{checkedCount('pelican') ? `${checkedCount('pelican')} 次运行` : '等待运行'}</strong></button>
          <button className="module-state" onClick={() => navigate('billing')}><span><Radio size={16} />计费核验</span><strong>{checkedCount('billing') ? `${checkedCount('billing')} 次运行` : '等待运行'}</strong></button>
        </section>
      </div>}
    </main>
    {editing !== false && <EndpointForm key={editing?.id ?? 'new'} initial={editing ?? undefined} onClose={() => setEditing(false)} onSave={saveEndpoint} />}
    {confirming && <PreviewDialog endpoint={confirming} onClose={() => setConfirming(null)} onConfirm={() => runConnection(confirming)} />}
  </div>;
}
