import type { Completion, Json, Probe, Protocol, WireRequest, WireResponse } from '@relayprobe/schema';
import { parseDestination } from './endpoint';
import { readSseData } from './sse';

export function encodeProbe(probe: Probe): WireRequest {
  const { endpoint, id, prompt, stream, maxOutputTokens, temperature } = probe;
  const messages = [{ role: 'user', content: prompt }];
  const body: Json = { model: endpoint.model, stream };
  if (temperature !== undefined) body.temperature = temperature;
  switch (endpoint.protocol) {
    case 'chat':
      Object.assign(body, { messages, max_completion_tokens: maxOutputTokens });
      if (stream) body.stream_options = { include_usage: true };
      break;
    case 'responses':
      Object.assign(body, { input: messages, max_output_tokens: maxOutputTokens, store: false });
      break;
    case 'messages':
      Object.assign(body, { messages, max_tokens: maxOutputTokens });
      break;
  }
  return {
    requestId: id, profileId: endpoint.id, protocol: endpoint.protocol,
    url: parseDestination(endpoint.baseUrl, endpoint.protocol, endpoint.allowLocalHttp),
    timeoutMs: endpoint.timeoutMs, body,
  };
}

type JsonObject = Record<string, Json>;
const obj = (value: Json | undefined): JsonObject =>
  value != null && typeof value === 'object' && !Array.isArray(value) ? value : {};
const list = (value: Json | undefined): Json[] => Array.isArray(value) ? value : [];
const text = (value: Json | undefined): string => typeof value === 'string' ? value : '';

function parseObject(source: string): JsonObject {
  try {
    const value: Json = JSON.parse(source);
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return value;
  } catch {
    throw new Error('invalid_response');
  }
}

function finish(reason: Json | undefined): Completion['finish'] {
  if (reason === 'length' || reason === 'max_tokens' || reason === 'incomplete') return 'limited';
  if (reason === 'stop' || reason === 'end_turn' || reason === 'stop_sequence' || reason === 'completed') return 'complete';
  return 'unknown';
}

function visibleBlocks(value: Json | undefined, type: string): string {
  return list(value).map(obj).filter(block => block.type === type).map(block => text(block.text)).join('');
}

function updateMetadata(completion: Completion, payload: JsonObject) {
  const model = text(payload.model);
  if (model) completion.responseModel = model;
  if (payload.usage != null) completion.usage = { ...obj(completion.usage), ...obj(payload.usage) };
}

function decodeJson(protocol: Protocol, payload: JsonObject, completion: Completion) {
  if (payload.error || payload.status === 'failed' || payload.type === 'error') throw new Error('upstream_error');
  updateMetadata(completion, payload);
  switch (protocol) {
    case 'chat': {
      if (!Array.isArray(payload.choices)) throw new Error('invalid_response');
      const choice = obj(payload.choices[0]);
      completion.text = text(obj(choice.message).content);
      completion.finish = finish(choice.finish_reason);
      break;
    }
    case 'responses':
      if (!Array.isArray(payload.output)) throw new Error('invalid_response');
      completion.text = payload.output.map(obj).filter(item => item.type === 'message')
        .map(item => visibleBlocks(item.content, 'output_text')).join('');
      completion.finish = finish(payload.status);
      break;
    case 'messages':
      if (!Array.isArray(payload.content)) throw new Error('invalid_response');
      completion.text = visibleBlocks(payload.content, 'text');
      completion.finish = finish(payload.stop_reason);
      break;
  }
}

function decodeStream(protocol: Protocol, body: string, completion: Completion) {
  for (const data of readSseData(body)) {
    if (data === '[DONE]' && protocol === 'chat') return;
    const event = parseObject(data);
    if (event.error || event.type === 'error' || event.type === 'response.failed') throw new Error('upstream_error');
    if (protocol === 'chat') {
      updateMetadata(completion, event);
      const choice = obj(list(event.choices)[0]);
      completion.text += text(obj(choice.delta).content);
      if (choice.finish_reason) completion.finish = finish(choice.finish_reason);
    } else if (protocol === 'messages') {
      if (event.type === 'message_start') updateMetadata(completion, obj(event.message));
      if (event.type === 'content_block_start') {
        const block = obj(event.content_block);
        if (block.type === 'text') completion.text += text(block.text);
      }
      if (event.type === 'content_block_delta') {
        const delta = obj(event.delta);
        if (delta.type === 'text_delta') completion.text += text(delta.text);
      }
      if (event.type === 'message_delta') {
        updateMetadata(completion, event);
        completion.finish = finish(obj(event.delta).stop_reason);
      }
      if (event.type === 'message_stop') return;
    } else {
      if (event.type === 'response.output_text.delta') completion.text += text(event.delta);
      if (event.type === 'response.completed' || event.type === 'response.incomplete') {
        const payload = obj(event.response);
        const streamedText = completion.text;
        decodeJson('responses', payload, completion);
        completion.text ||= streamedText;
        return;
      }
    }
  }
  throw new Error('incomplete_stream');
}

export async function decodeCompletion(protocol: Protocol, response: WireResponse): Promise<Completion> {
  const completion: Completion = { text: '', finish: 'unknown' };
  if (response.status < 200 || response.status >= 300) throw new Error('http_error');
  if (response.requestId && /^[a-z0-9_.:-]{1,128}$/i.test(response.requestId)) completion.requestId = response.requestId;
  if (response.mediaType.split(';')[0].trim().toLowerCase() === 'text/event-stream') {
    decodeStream(protocol, response.bodyText, completion);
  } else {
    decodeJson(protocol, parseObject(response.bodyText), completion);
  }
  return completion;
}
