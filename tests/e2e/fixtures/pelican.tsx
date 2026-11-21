import { createRoot } from 'react-dom/client';
import type { WireRequest } from '@relayprobe/schema';
import { sanitizeSvgPreview } from '@relayprobe/core/pelican/sanitize-preview';
import { createMemoryPlatform } from '@relayprobe/platform/memory';
import { SafeSvgPreview } from '../../../apps/desktop/src/components/SafeSvgPreview';
import { PelicanView } from '../../../apps/desktop/src/views/PelicanView';

export async function mountPelican(text: string, previewOnly: boolean) {
  const requests: WireRequest[] = [];
  const exports: Array<{ name: string; contents: string }> = [];
  const platform = createMemoryPlatform(async (request, signal) => {
    requests.push(request);
    const host = new URL(request.url).hostname;
    if (host === 'slow.fixture.invalid') await new Promise<void>(resolve => {
      signal.addEventListener('abort', () => resolve(), { once: true });
    });
    if (host === 'error.fixture.invalid') return { status: 502, mediaType: 'application/json', bodyText: '{}' };
    return { status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
      choices: [{ message: { content: text }, finish_reason: 'stop' }],
    }) };
  });
  const endpoints = await Promise.all(['primary', 'error', 'slow'].map(name => platform.saveEndpoint({
    id: name, name, baseUrl: `https://${name}.fixture.invalid/v1`, protocol: 'chat',
    model: 'fixture-model', allowLocalHttp: false, timeoutMs: 3000, tokenizer: 'unsupported',
  }, 'fixture-key')));
  platform.exportFile = async (name, contents) => {
    exports.push({ name, contents });
    return 'saved';
  };
  Object.assign(window, { pelicanFixture: { requests, exports, runs: () => platform.listRuns() } });
  const target = document.createElement('div');
  document.getElementById('root')?.setAttribute('hidden', '');
  document.body.append(target);
  createRoot(target).render(previewOnly
    ? <SafeSvgPreview result={sanitizeSvgPreview(text)} />
    : <PelicanView endpoints={endpoints} platform={platform} />);
}
