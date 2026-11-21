import type { Endpoint, Protocol } from './endpoint';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Probe = {
  id: string;
  endpoint: Endpoint;
  prompt: string;
  stream: boolean;
  maxOutputTokens: number;
  temperature?: number;
};
export type Completion = {
  text: string;
  usage?: Json;
  responseModel?: string;
  requestId?: string;
  finish: 'complete' | 'limited' | 'unknown';
};
export type WireRequest = {
  requestId: string;
  profileId: string;
  protocol: Protocol;
  url: string;
  timeoutMs: number;
  body: Json;
};
export type WireResponse = {
  status: number;
  mediaType: string;
  requestId?: string;
  bodyText: string;
};
