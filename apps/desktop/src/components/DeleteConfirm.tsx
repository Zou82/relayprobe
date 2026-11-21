import { useId, useState } from 'react';
import { Trash2, X } from 'lucide-react';

export function DeleteConfirm({ title, message, onClose, onDelete }: {
  title: string;
  message: string;
  onClose: () => void;
  onDelete: () => Promise<void>;
}) {
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function confirm() {
    setBusy(true);
    setFailed(false);
    try {
      await onDelete();
      onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop">
    <section className="dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}
      onKeyDown={event => { if (event.key === 'Escape' && !busy) onClose(); }}>
      <header className="dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-button" aria-label="关闭" disabled={busy} onClick={onClose}><X size={18} /></button>
      </header>
      <p className="delete-confirm-message">{message}</p>
      {failed && <p className="form-error" role="alert">删除失败，请重试</p>}
      <footer className="dialog-footer">
        <button className="button quiet" autoFocus disabled={busy} onClick={onClose}>取消</button>
        <button className="button primary" disabled={busy} onClick={() => void confirm()}><Trash2 size={15} />确认删除</button>
      </footer>
    </section>
  </div>;
}
