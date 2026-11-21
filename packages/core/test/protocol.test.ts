import { expect, test } from 'vitest';
import { decodeCompletion, encodeProbe } from '../src/protocol';
import type { Endpoint, Protocol } from '@relayprobe/schema';

const endpoint: Endpoint = {
  id: 'target', name: 'Fixture', model: 'test-model', baseUrl: 'https://relay.example/v1',
  protocol: 'chat', credentialRef: 'vault:target', allowLocalHttp: false, timeoutMs: 5000,
  tokenizer: 'unsupported',
};

test.each([
  ['chat', '/chat/completions', { messages: [{ role: 'user', content: 'test' }], max_completion_tokens: 64, stream_options: { include_usage: true } }],
  ['responses', '/responses', { input: [{ role: 'user', content: 'test' }], max_output_tokens: 64, store: false }],
  ['messages', '/messages', { messages: [{ role: 'user', content: 'test' }], max_tokens: 64 }],
] as const)('encodes %s', (protocol, path, fields) => {
  const wire = encodeProbe({ id: 'p', endpoint: { ...endpoint, protocol }, prompt: 'test', maxOutputTokens: 64, stream: true });
  expect(wire.url).toBe(`https://relay.example/v1${path}`);
  expect(wire.body).toEqual({ model: 'test-model', stream: true, ...fields });
});

const response = (body: unknown) => ({ status: 200, mediaType: 'application/json', bodyText: JSON.stringify(body) });

test.each([
  ['chat', { choices: [{ message: { content: '你好', reasoning_content: 'hidden' }, finish_reason: 'length' }] }],
  ['responses', { status: 'incomplete', output: [{ type: 'reasoning', summary: [{ text: 'hidden' }] }, { type: 'message', content: [{ type: 'output_text', text: '你好' }] }] }],
  ['messages', { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: 'hidden' }, { type: 'text', text: '你好' }] }],
] as const)('decodes visible %s JSON', async (protocol, body) => {
  await expect(decodeCompletion(protocol, response({ ...body, model: 'reported', usage: { sample: 10 } })))
    .resolves.toMatchObject({ text: '你好', finish: 'limited', responseModel: 'reported', usage: { sample: 10 } });
});

function stream(protocol: Protocol, ...events: unknown[]) {
  return decodeCompletion(protocol, {
    status: 200, mediaType: 'text/event-stream; charset=utf-8',
    bodyText: events.map(event => `data: ${event === '[DONE]' ? event : JSON.stringify(event)}\r\n\r\n`).join(''),
  });
}

test('collects chat usage from a frame with no choices', async () => {
  await expect(stream('chat', { model: 'm', choices: [{ delta: { content: '你' } }] },
    { choices: [{ delta: { content: '好' }, finish_reason: 'stop' }] },
    { choices: [], usage: { total_tokens: 5 } }, '[DONE]'))
    .resolves.toMatchObject({ text: '你好', finish: 'complete', usage: { total_tokens: 5 } });
});

test('merges Messages input and output usage', async () => {
  await expect(stream('messages', { type: 'message_start', message: { model: 'm', usage: { input_tokens: 12, output_tokens: 0 } } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hidden' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '你好' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }, { type: 'message_stop' }))
    .resolves.toMatchObject({ text: '你好', finish: 'complete', usage: { input_tokens: 12, output_tokens: 5 } });
});

test('uses Responses terminal usage and incomplete status', async () => {
  await expect(stream('responses', { type: 'response.output_text.delta', delta: '你好' },
    { type: 'response.incomplete', response: { status: 'incomplete', output: [], usage: { output_tokens: 4 } } }))
    .resolves.toMatchObject({ text: '你好', finish: 'limited', usage: { output_tokens: 4 } });
});

test('rejects malformed JSON and incomplete SSE independently', async () => {
  await expect(decodeCompletion('chat', { ...response(null), bodyText: '{' })).rejects.toThrow('invalid_response');
  await expect(stream('chat', { choices: [{ delta: { content: 'partial' } }] })).rejects.toThrow('incomplete_stream');
});
