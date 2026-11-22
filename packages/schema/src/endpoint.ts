export type Protocol = 'chat' | 'responses' | 'messages';
export type Tokenizer = 'o200k_base' | 'cl100k_base' | 'r50k_base' | 'unsupported';
export type Endpoint = {
  id: string;
  name: string;
  baseUrl: string;
  protocol: Protocol;
  model: string;
  credentialRef: string;
  allowLocalHttp: boolean;
  timeoutMs: number;
  rateCardId?: string;
  tokenizer: Tokenizer;
  maxFingerprintConcurrency?: number;
};
export type EndpointDraft = Omit<Endpoint, 'id' | 'credentialRef'> & { id?: string };
