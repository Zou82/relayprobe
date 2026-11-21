import { useState, type FormEvent } from 'react';
import { Calculator, Save } from 'lucide-react';
import { noChargeEvidence, reconcileBalance, reconcileCharges } from '@relayprobe/core/billing/charges';
import { decimalToMicros, formatMicros } from '@relayprobe/core/billing/price';
import type { RunRecord } from '@relayprobe/schema';
import type { ChargeEvidence, ChargeRecord } from '@relayprobe/schema/billing';
import { MAX_CHARGE_CSV_BYTES, parseChargeCsv } from '../billing/csv-import';

export const chargeLabels = { matched: '已匹配实扣证据', 'not-verified': '实扣未核验', 'cannot-attribute': '扣款无法归因' };

export function ChargeEvidenceForm({ run, currency, theoreticalMicros, onSave }: {
  run: RunRecord; currency?: string; theoreticalMicros?: string; onSave: (evidence: ChargeEvidence) => Promise<void>;
}) {
  const [mode, setMode] = useState<'csv' | 'balance'>('csv');
  const [isolated, setIsolated] = useState(false);
  const [records, setRecords] = useState<ChargeRecord[]>([]);
  const [balance, setBalance] = useState<ChargeEvidence>(noChargeEvidence);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const evidence = mode === 'csv' ? reconcileCharges(run, records, isolated, currency) : balance;
  const change = theoreticalMicros !== undefined && evidence.amountMicros !== undefined && currency === evidence.currency
    ? String(BigInt(evidence.amountMicros) - BigInt(theoreticalMicros)) : undefined;

  async function loadCsv(file?: File) {
    setSaved(false);
    setError('');
    setRecords([]);
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > MAX_CHARGE_CSV_BYTES) throw new Error('CSV 超过 5 MiB');
      setRecords(parseChargeCsv(await file.text()));
    } catch (reason) { setError(reason instanceof Error ? reason.message : '无法读取 CSV'); }
    finally { setBusy(false); }
  }

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaved(false);
    setError('');
    setBalance(noChargeEvidence());
    const data = new FormData(event.currentTarget);
    const get = (key: string) => String(data.get(key) ?? '');
    try {
      const decimals = Number(get('precision'));
      const code = get('currency').trim().toUpperCase();
      setBalance(reconcileBalance(run,
        { at: new Date(get('beforeTime')).toISOString(), balanceMicros: decimalToMicros(get('before'), decimals), currency: code, decimals },
        { at: new Date(get('afterTime')).toISOString(), balanceMicros: decimalToMicros(get('after'), decimals), currency: code, decimals },
        isolated, currency));
    } catch { setError('余额金额、精度或时间无效'); }
  }

  async function save() {
    setError('');
    setBusy(true);
    try { await onSave(evidence); setSaved(true); }
    catch { setError('无法保存实扣证据'); }
    finally { setBusy(false); }
  }

  return <section className="section-block charge-evidence">
    <header className="section-title"><h2>实扣对账</h2><span role="status" className="status-note">{chargeLabels[evidence.status]}</span></header>
    <div className="billing-actions" role="group" aria-label="证据来源">
      <button className="button quiet" aria-pressed={mode === 'csv'} onClick={() => { setMode('csv'); setError(''); setSaved(false); }}>消费流水</button>
      <button className="button quiet" aria-pressed={mode === 'balance'} onClick={() => { setMode('balance'); setError(''); setSaved(false); }}>余额快照</button>
    </div>
    <label className="check-control"><input type="checkbox" checked={isolated} onChange={event => {
      setIsolated(event.target.checked); setBalance(noChargeEvidence()); setSaved(false);
    }} />确认该时间窗内没有其他消费、请求或余额变动</label>
    {mode === 'csv' ? <label className="field">消费流水 CSV<input type="file" accept=".csv,text/csv" disabled={busy} aria-describedby="csv-columns" onChange={event => {
      const file = event.target.files?.[0]; event.target.value = ''; void loadCsv(file);
    }} /><small id="csv-columns" className="status-note">timestamp, amount, currency, request_id / batch_id</small></label>
      : <form onSubmit={calculate} onChange={() => { setBalance(noChargeEvidence()); setSaved(false); }}>
        <div className="billing-fields">
          <label className="field">币种<input name="currency" maxLength={3} defaultValue={currency ?? 'USD'} required /></label>
          <label className="field">余额小数位<input name="precision" type="number" min="0" max="6" defaultValue={2} required /></label>
          <label className="field">测试前余额<input name="before" inputMode="decimal" required /></label>
          <label className="field">测试前时间（本地）<input name="beforeTime" type="datetime-local" step="1" required /></label>
          <label className="field">测试后余额<input name="after" inputMode="decimal" required /></label>
          <label className="field">测试后时间（本地）<input name="afterTime" type="datetime-local" step="1" required /></label>
        </div>
        <button className="button quiet" type="submit"><Calculator size={15} />计算余额差</button>
      </form>}
    {evidence.amountMicros !== undefined && <p className="billing-amount"><strong>{evidence.currency} {formatMicros(evidence.amountMicros)}</strong>
      {change !== undefined && <span>实扣 − 理论 {evidence.currency} {formatMicros(change)}</span>}</p>}
    {evidence.notes.map(note => <p className="status-note" key={note}>{note}</p>)}
    {error && <p className="form-error" role="alert">{error}</p>}
    {evidence.source !== 'none' && <div className="billing-actions"><button className="button quiet" disabled={busy || saved} onClick={() => void save()}><Save size={15} />{saved ? '已保存' : '保存对账摘要'}</button></div>}
  </section>;
}
