import { useState } from 'react';
import { KeyRound, Trash2 } from 'lucide-react';
import type { Platform } from '@relayprobe/platform';
import type { Endpoint } from '@relayprobe/schema';
import { DeleteConfirm } from '../components/DeleteConfirm';

export function SettingsView({ endpoints, platform, retainBodies, onRetainBodies }: {
  endpoints: Endpoint[]; platform: Platform; retainBodies: boolean; onRetainBodies: (value: boolean) => void;
}) {
  const [message, setMessage] = useState('');
  const [deleting, setDeleting] = useState<Endpoint | null>(null);

  return <div className="secondary-view">
    <section className="page-heading"><h1>设置</h1></section>
    <section className="section-block settings-content">
      <div className="setting-row"><span>默认保存响应正文</span><label className="switch-control"><input type="checkbox" aria-label="默认保存响应正文" checked={retainBodies} onChange={event => onRetainBodies(event.target.checked)} /><span /></label></div>
    </section>
    <section className="section-block">
      <header className="section-title"><h2>端点凭据</h2></header>
      {endpoints.length ? endpoints.map(endpoint => <div key={endpoint.id} className="setting-row credential-row">
        <span><KeyRound size={15} />{endpoint.name}</span>
        <button className="button quiet" onClick={() => { setMessage(''); setDeleting(endpoint); }}><Trash2 size={14} />删除凭据</button>
      </div>) : <div className="quiet-empty">尚无端点</div>}
      {message && <p className="status-note" role="status">{message}</p>}
    </section>
    {deleting && <DeleteConfirm title="删除凭据" message={`删除「${deleting.name}」的 API 凭据？`} onClose={() => setDeleting(null)} onDelete={async () => {
      await platform.removeCredential(deleting.id);
      setMessage(`已删除「${deleting.name}」的凭据`);
    }} />}
  </div>;
}
