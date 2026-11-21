import { useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint } from '@relayprobe/schema';

export function SettingsView({ endpoints, platform, retainBodies, onRetainBodies }: {
  endpoints: Endpoint[]; platform: Platform; retainBodies: boolean; onRetainBodies: (value: boolean) => void;
}) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function remove(endpoint: Endpoint) {
    if (!window.confirm(`删除「${endpoint.name}」的 API 凭据？`)) return;
    setBusy(true);
    try { await platform.removeCredential(endpoint.id); setMessage(`已删除「${endpoint.name}」的凭据`); setError(false); }
    catch { setMessage('凭据删除失败，请重试'); setError(true); }
    finally { setBusy(false); }
  }

  return <div className="secondary-view">
    <section className="page-heading"><h1>设置</h1></section>
    <section className="section-block settings-content">
      <div className="setting-row"><span>默认保存响应正文</span><label className="switch-control"><input type="checkbox" aria-label="默认保存响应正文" checked={retainBodies} onChange={event => onRetainBodies(event.target.checked)} /><span /></label></div>
    </section>
    <section className="section-block">
      <header className="section-title"><h2>端点凭据</h2></header>
      {endpoints.length ? endpoints.map(endpoint => <div key={endpoint.id} className="setting-row credential-row">
        <span><KeyRound size={15} />{endpoint.name}</span>
        <button className="button quiet" disabled={busy} onClick={() => void remove(endpoint)}><Trash2 size={14} />删除凭据</button>
      </div>) : <div className="quiet-empty">尚无端点</div>}
      {message && <p className={error ? 'form-error' : 'status-note'} role={error ? 'alert' : 'status'}>{message}</p>}
    </section>
  </div>;
}
