import { createMemoryPlatform } from '@relayprobe/platform/memory';

export const browserPlatform = createMemoryPlatform(async (request, signal, progress) => {
  const model = request.body && typeof request.body === 'object' && !Array.isArray(request.body) && typeof request.body.model === 'string'
    ? request.body.model : '';
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, 220);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new Error('cancelled'));
    }, { once: true });
  });
  progress?.(64);
  return request.protocol === 'messages'
    ? { status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
      model, stop_reason: 'end_turn', content: [{ type: 'text', text: 'Fixture response' }],
      usage: { input_tokens: 18, output_tokens: 6 },
    }) }
    : request.protocol === 'responses'
      ? { status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
        model, status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Fixture response' }] }],
        usage: { input_tokens: 18, output_tokens: 6 },
      }) }
      : { status: 200, mediaType: 'application/json', bodyText: JSON.stringify({
        model, choices: [{ message: { content: 'Fixture response' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 18, completion_tokens: 6 },
      }) };
});
