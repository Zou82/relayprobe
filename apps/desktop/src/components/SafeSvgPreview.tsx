import { useMemo } from 'react';
import type { SafeSvgResult } from '@relayprobe/schema/pelican';
import { buildSvgPreviewSrcdoc } from '../svg/srcdoc';
import '../svg/preview.css';

export function SafeSvgPreview({ result }: { result: SafeSvgResult }) {
  const srcdoc = useMemo(() => result.status === 'ready' ? buildSvgPreviewSrcdoc(result.root) : null, [result]);
  return srcdoc === null
    ? <p className="quiet-empty">预览不可用</p>
    : <iframe className="safe-svg-preview" title="SVG 安全预览" sandbox="" referrerPolicy="no-referrer" srcDoc={srcdoc} />;
}
