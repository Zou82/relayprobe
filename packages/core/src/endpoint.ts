import type { Protocol } from '@relayprobe/schema';

export const protocolPaths: Record<Protocol, string> = {
  chat: '/chat/completions',
  responses: '/responses',
  messages: '/messages',
};

export function parseDestination(baseUrl: string, protocol: Protocol, allowLocalHttp: boolean): string {
  const input = baseUrl.trim();
  if (!/^https?:\/\/[^/\\]/i.test(input) || /[\s\\?#]/u.test(input) || /^https?:\/\/[^/]*@/i.test(input)) {
    throw new Error('invalid_destination');
  }
  const url = new URL(input);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && allowLocalHttp && loopback)) {
    throw new Error('invalid_destination');
  }
  const path = url.pathname.replace(/\/+$/, '');
  const suffix = protocolPaths[protocol];
  const matched = Object.values(protocolPaths).find(candidate => path.endsWith(candidate));
  if (matched && matched !== suffix) throw new Error('protocol_mismatch');
  url.pathname = matched ? path : `${(path && path !== '/' ? path : '/v1')}${suffix}`;
  return url.href;
}
