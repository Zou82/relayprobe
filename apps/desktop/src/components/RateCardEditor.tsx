import { useState, type FormEvent } from 'react';
import { Save, X } from 'lucide-react';
import { createUuid } from '@relayprobe/platform/uuid';
import { decimalToMicros, formatMicros, rateCardSchema } from '@relayprobe/core/billing/price';
import { rateCategories, type RateCard, type RateCategory } from '@relayprobe/schema/billing';

export const categoryLabels: Record<RateCategory, string> = {
  totalInput: '总输入', uncachedInput: '未缓存输入', cachedReadInput: '缓存读取',
  cacheWrite5m: '缓存写入 5 分钟', cacheWrite1h: '缓存写入 1 小时', cacheWriteOther: '其他缓存写入',
  output: '输出', reasoningOutput: '推理输出',
};

export function RateCardEditor({ initial, onClose, onSave }: {
  initial?: RateCard; onClose: () => void; onSave: (card: RateCard) => Promise<void>;
}) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const value = (name: string) => String(form.get(name) ?? '').trim();
    setSaving(true);
    setError('');
    try {
      const lines: RateCard['lines'] = {};
      for (const category of rateCategories) {
        const amount = value(`${category}-amount`);
        if (!amount) continue;
        const minimum = value(`${category}-min`);
        lines[category] = {
          priceMicrosPerUnit: decimalToMicros(amount), unitTokens: Number(value(`${category}-unit`)),
          multiplierBps: Number(value(`${category}-multiplier`)),
          rounding: value(`${category}-rounding`) as NonNullable<RateCard['lines'][RateCategory]>['rounding'],
          minimumMicros: minimum ? decimalToMicros(minimum) : undefined,
        };
      }
      const rate = rateCardSchema.parse({ id: initial?.id ?? createUuid(), version: initial?.version ?? 1,
        currency: value('currency').toUpperCase(), currencyDecimals: Number(value('decimals')), lines,
        cachedFallback: value('cachedFallback'), reasoningFallback: value('reasoningFallback') });
      await onSave(rate);
      onClose();
    } catch {
      setError('无法保存费率，请检查币种、单价、单位和倍率。');
    } finally { setSaving(false); }
  }

  return <div className="modal-backdrop">
    <form className="dialog billing-rate-dialog" role="dialog" aria-modal="true" aria-labelledby="rate-title" onSubmit={submit}>
      <header className="dialog-header"><h2 id="rate-title">编辑费率</h2><button type="button" className="icon-button" aria-label="关闭" disabled={saving} onClick={onClose}><X size={18} /></button></header>
      <div className="billing-fields">
        <label className="field">币种<input name="currency" defaultValue={initial?.currency ?? 'USD'} required maxLength={3} autoFocus /></label>
        <label className="field">金额显示精度<input name="decimals" type="number" min="0" max="6" defaultValue={initial?.currencyDecimals ?? 2} required /></label>
      </div>
      <div className="billing-table-scroll" role="region" aria-label="费率类别" tabIndex={0}>
        <table className="billing-table rate-table"><thead><tr><th>类别</th><th>单价</th><th>每单位 Token</th><th>倍率（基点）</th><th>舍入</th><th>最低费用</th></tr></thead><tbody>
          {rateCategories.map(category => {
            const rate = initial?.lines[category];
            const label = categoryLabels[category];
            return <tr key={category}>
              <th scope="row">{label}</th>
              <td><input aria-label={`${label}单价`} name={`${category}-amount`} inputMode="decimal" maxLength={31} placeholder="未知" defaultValue={rate && formatMicros(rate.priceMicrosPerUnit, 0)} /></td>
              <td><input aria-label={`${label}计费单位`} name={`${category}-unit`} type="number" min="1" step="1" defaultValue={rate?.unitTokens ?? 1000000} /></td>
              <td><input aria-label={`${label}倍率`} name={`${category}-multiplier`} type="number" min="0" max="100000" defaultValue={rate?.multiplierBps ?? 10000} /></td>
              <td><select aria-label={`${label}舍入`} name={`${category}-rounding`} defaultValue={rate?.rounding ?? 'nearest'}><option value="nearest">最近</option><option value="floor">向下</option><option value="ceil">向上</option></select></td>
              <td><input aria-label={`${label}最低费用`} name={`${category}-min`} inputMode="decimal" maxLength={31} defaultValue={rate?.minimumMicros && formatMicros(rate.minimumMicros, 0)} /></td>
            </tr>;
          })}
        </tbody></table>
      </div>
      <div className="billing-fields billing-fallbacks">
        <label className="field">缺少缓存读取费率<select name="cachedFallback" defaultValue={initial?.cachedFallback ?? 'unknown'}><option value="unknown">不可用</option><option value="uncached-rate">使用未缓存输入费率</option></select></label>
        <label className="field">缺少推理输出费率<select name="reasoningFallback" defaultValue={initial?.reasoningFallback ?? 'unknown'}><option value="unknown">不可用</option><option value="output-rate">并入输出费率</option></select></label>
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      <footer className="dialog-footer"><button type="button" className="button quiet" disabled={saving} onClick={onClose}>返回</button><button type="submit" className="button primary" disabled={saving}><Save size={15} />保存费率</button></footer>
    </form>
  </div>;
}
