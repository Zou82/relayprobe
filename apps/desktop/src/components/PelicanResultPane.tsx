import { useId, useMemo, useState } from 'react';
import { CodeXml, Download, Eye, FileText } from 'lucide-react';
import type { Endpoint, RequestResult } from '@relayprobe/schema';
import type { Platform } from '@relayprobe/platform';
import { extractSvg } from '@relayprobe/core/pelican/extract';
import { sanitizeSvgPreview } from '@relayprobe/core/pelican/sanitize-preview';
import { downloadPelicanSource } from '../utils/download-text';
import { SafeSvgPreview } from './SafeSvgPreview';

export type PelicanPaneState = 'queued' | 'running' | 'cancelled' | RequestResult;

const extractionLabels = {
  found: '已提取 SVG', 'not-found': '未发现 SVG', ambiguous: '有多个 SVG 区块',
  malformed: 'SVG 无法解析', 'too-large': '响应超出提取上限',
};

function requestLabel(state: PelicanPaneState): string {
  if (state === 'queued') return '等待请求';
  if (state === 'running') return '请求中';
  if (state === 'cancelled' || state.status === 'cancelled') return '已取消';
  return state.status === 'success' ? 'API 已响应' : 'API 请求出错';
}

export function PelicanResultPane({ endpoint, state, platform }: { endpoint: Endpoint; state: PelicanPaneState; platform: Platform }) {
  const titleId = useId();
  const [mode, setMode] = useState<'preview' | 'source' | 'raw'>();
  const [exportState, setExportState] = useState<'idle' | 'saving' | 'error'>('idle');
  const request = typeof state === 'string' ? undefined : state;
  const raw = request?.completion?.text;
  const extraction = useMemo(() => raw === undefined ? undefined : extractSvg(raw), [raw]);
  const source = extraction?.source;
  const preview = useMemo(() => source === undefined ? undefined : sanitizeSvgPreview(source), [source]);
  const displayedMode = mode ?? (source === undefined ? 'raw' : 'preview');
  const usage = request?.completion?.usage;

  async function download() {
    if (source === undefined) return;
    setExportState('saving');
    try {
      await downloadPelicanSource(platform, source);
      setExportState('idle');
    } catch {
      setExportState('error');
    }
  }

  return <article className="pelican-result" aria-labelledby={titleId}>
    <header className="pelican-result-heading">
      <div><h3 id={titleId}>{endpoint.name}</h3><span className="model-label">{endpoint.model}</span></div>
      <span className="protocol-label">{endpoint.protocol}</span>
    </header>
    <dl className="pelican-facts">
      <dt>API</dt><dd>{requestLabel(state)}{request?.httpStatus ? ` · HTTP ${request.httpStatus}` : ''}{request?.errorCode ? ` · ${request.errorCode}` : ''}</dd>
      {request && <><dt>耗时</dt><dd>{request.elapsedMs.toLocaleString()} ms</dd></>}
      {extraction && <><dt>提取</dt><dd>{extractionLabels[extraction.status]}</dd></>}
      {preview && <><dt>预览</dt><dd>{preview.status === 'ready' ? '可打开' : '不可用'}</dd></>}
      {request?.completion && <><dt>Token</dt><dd>{usage != null
        ? <details><summary>服务端用量</summary><pre>{JSON.stringify(usage, null, 2)}</pre></details>
        : '未提供用量'}</dd></>}
    </dl>
    {raw !== undefined && <>
      <div className="pelican-result-controls" role="group" aria-label="响应视图">
        {source !== undefined && <>
          <button className="button quiet" aria-pressed={displayedMode === 'preview'} title="预览" aria-label="预览" onClick={() => setMode('preview')}><Eye size={15} /></button>
          <button className="button quiet" aria-pressed={displayedMode === 'source'} title="SVG 源码" aria-label="SVG 源码" onClick={() => setMode('source')}><CodeXml size={15} /></button>
        </>}
        <button className="button quiet" aria-pressed={displayedMode === 'raw'} title="原始返回" aria-label="原始返回" onClick={() => setMode('raw')}><FileText size={15} /></button>
        {source !== undefined && <button className="icon-button pelican-download" title="下载源码" aria-label="下载源码" disabled={exportState === 'saving'} onClick={() => void download()}><Download size={16} /></button>}
      </div>
      {exportState === 'error' && <p className="form-error pelican-export-error" role="alert">无法保存源码</p>}
      <div className="pelican-output">
        {displayedMode === 'preview' && preview
          ? <SafeSvgPreview result={preview} />
          : <pre tabIndex={0} aria-label={displayedMode === 'source' ? 'SVG 源码' : '原始返回'}>{(displayedMode === 'source' ? source : raw) || '（空文本）'}</pre>}
      </div>
    </>}
  </article>;
}
