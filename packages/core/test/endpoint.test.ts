import { expect, test } from 'vitest';
import { parseDestination } from '../src/endpoint';

test.each([
  ['https://gateway.example/tenant/v1', 'chat', false, 'https://gateway.example/tenant/v1/chat/completions'],
  ['https://gateway.example/custom/v1/responses/', 'responses', false, 'https://gateway.example/custom/v1/responses'],
  ['https://gateway.example', 'messages', false, 'https://gateway.example/v1/messages'],
  ['https://gateway.example/', 'messages', false, 'https://gateway.example/v1/messages'],
  ['http://localhost:8123', 'chat', true, 'http://localhost:8123/v1/chat/completions'],
  ['http://127.0.0.1:8123', 'chat', true, 'http://127.0.0.1:8123/v1/chat/completions'],
  ['http://[::1]:8123', 'chat', true, 'http://[::1]:8123/v1/chat/completions'],
] as const)('normalizes %s for %s', (url, protocol, local, destination) => {
  expect(parseDestination(url, protocol, local)).toBe(destination);
});

test.each([
  ['https://gateway.example/v1/chat/completions', 'messages', false],
  ['https://user:secret@gateway.example', 'chat', false],
  ['https://gateway.example/v1?key=secret', 'chat', false],
  ['https://gateway.example/v1?', 'chat', false],
  ['https://gateway.example/#section', 'chat', false],
  ['https://gateway.example/#', 'chat', false],
  ['http://gateway.example', 'chat', true],
  ['http://127.0.0.1', 'chat', false],
  ['http://localhost.gateway.example', 'chat', true],
  ['file:///tmp/example', 'chat', true],
] as const)('rejects %s for %s', (url, protocol, local) => {
  expect(() => parseDestination(url, protocol, local)).toThrow();
});
