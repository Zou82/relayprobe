import type { SvgExtraction } from '@relayprobe/schema/pelican';
import { SaxesParser } from 'saxes';

const SVG_SIZE_LIMIT = 2 * 1024 * 1024;
const svgTag = /^<(\/?)(?:[^\s:<>/]+:)?svg(?=[\s/>]|$)/;

export function exceedsSvgSizeLimit(text: string): boolean {
  return text.length > SVG_SIZE_LIMIT || new TextEncoder().encode(text).byteLength > SVG_SIZE_LIMIT;
}

function isWellFormedSvg(source: string): boolean {
  try {
    let rootName: string | undefined;
    const parser = new SaxesParser({ xmlns: true });
    parser.on('opentag', tag => { rootName ??= tag.local; });
    parser.write(source).close();
    return rootName === 'svg';
  } catch {
    return false;
  }
}

export function extractSvg(text: string): SvgExtraction {
  if (exceedsSvgSizeLimit(text)) return { status: 'too-large' };

  // Locate candidate ranges in prose; saxes decides whether each range is XML.
  const markup = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<\?[\s\S]*?(?:\?>|$)|<!DOCTYPE(?:[^>'"[]|"[^"]*"|'[^']*'|\[(?:[^\]"']|"[^"]*"|'[^']*')*\])*>|<(?:[^<>"']|"[^"]*"|'[^']*')*>|</g;
  let depth = 0;
  let end = 0;
  let start = 0;
  let prolog: number | undefined;
  let attempted = false;
  let found: string | undefined;
  for (const match of text.matchAll(markup)) {
    const [token] = match;
    const index = match.index;
    if (text.slice(end, index).trim()) prolog = undefined;
    end = index + token.length;

    if (!depth && /^(?:<\?|<!DOCTYPE|<!--)/.test(token)) {
      prolog ??= index;
      continue;
    }
    const tag = svgTag.exec(token === '<' ? text.slice(index, index + 128) : token);
    if (!tag) {
      prolog = undefined;
      continue;
    }

    if (!tag[1]) {
      attempted = true;
      if (depth === 0) start = prolog ?? index;
      depth++;
      if (token.endsWith('/>')) depth--;
    } else if (depth > 0) {
      depth--;
    } else {
      continue;
    }

    prolog = undefined;
    if (!depth) {
      const source = text.slice(start, end);
      if (isWellFormedSvg(source)) {
        if (found !== undefined) return { status: 'ambiguous' };
        found = source;
      }
    }
  }
  if (found !== undefined) return { status: 'found', source: found };
  return { status: attempted ? 'malformed' : 'not-found' };
}
