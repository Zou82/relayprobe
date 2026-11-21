export type SvgExtraction =
  | { status: 'found'; source: string }
  | { status: 'not-found' | 'ambiguous' | 'malformed' | 'too-large'; source?: never };

export type SafeSvgNode = {
  name: string;
  attributes: Record<string, string>;
  children: Array<SafeSvgNode | { text: string }>;
};

export type SafeSvgResult =
  | { status: 'ready'; root: SafeSvgNode }
  | { status: 'unavailable'; reason: 'malformed' | 'unsupported' | 'unsafe-attribute' };
