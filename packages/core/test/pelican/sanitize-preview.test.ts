import { expect, test } from 'vitest';
import { sanitizeSvgPreview } from '../../src/pelican/sanitize-preview';

test('parses supported SVG using only namespace-safe attributes, nodes and decoded text', () => {
  expect(sanitizeSvgPreview(
    '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">'
    + '<desc>A &amp; B</desc><circle cx="5" cy="5" r="4" fill="#abcdef" /></svg>',
  )).toEqual({
    status: 'ready',
    root: {
      name: 'svg',
      attributes: { viewBox: '0 0 10 10' },
      children: [
        { name: 'desc', attributes: {}, children: [{ text: 'A & B' }] },
        { name: 'circle', attributes: { cx: '5', cy: '5', r: '4', fill: '#abcdef' }, children: [] },
      ],
    },
  });
});

test('permits explicit same-document references in admitted presentation attributes', () => {
  expect(sanitizeSvgPreview('<svg><path fill="url(#paint)" clip-path="url(#crop)" /></svg>'))
    .toMatchObject({ status: 'ready' });
});

test('sanitizes SVG text when Array.prototype.at is unavailable', () => {
  const originalAt = Array.prototype.at;
  Object.defineProperty(Array.prototype, 'at', { configurable: true, value: undefined });
  try {
    expect(sanitizeSvgPreview('<svg><text>relay</text></svg>')).toMatchObject({
      status: 'ready',
      root: { children: [{ name: 'text', children: [{ text: 'relay' }] }] },
    });
  } finally {
    Object.defineProperty(Array.prototype, 'at', { configurable: true, value: originalAt });
  }
});

test.each([
  ['<svg><script>fixture</script></svg>', 'unsupported'],
  ['<svg><foreignObject><p>fixture</p></foreignObject><path/></svg>', 'unsupported'],
  ['<svg><a href="javascript:void(0)"><path/></a></svg>', 'unsupported'],
  ['<svg><image href="https://example.invalid/image.png"/></svg>', 'unsupported'],
  ['<svg><style>@import "https://example.invalid/styles.css";</style></svg>', 'unsupported'],
  ['<svg><svg><path/></svg></svg>', 'unsupported'],
  ['<s:svg xmlns:s="http://www.w3.org/2000/svg"/>', 'unsupported'],
  ['<svg xmlns="https://example.invalid/ns"/>', 'unsupported'],
  ['<svg><g xmlns=""/></svg>', 'unsupported'],
  ['<?xml-stylesheet href="style.css"?><svg/>', 'unsupported'],
  ['<!DOCTYPE svg [<!ENTITY fixture "text">]><svg><desc>&fixture;</desc></svg>', 'unsupported'],
  ['<svg onload="fixture"/>', 'unsafe-attribute'],
  ['<svg><circle onerror="fixture"/></svg>', 'unsafe-attribute'],
  ['<svg href="https://example.invalid/image.png"/>', 'unsafe-attribute'],
  ['<svg><path fill="url(https://example.invalid/paint)"/></svg>', 'unsafe-attribute'],
  ['<svg><path fill="u&#114;l(https://example.invalid/paint)"/></svg>', 'unsafe-attribute'],
  ['<svg><path style="fill: red"/></svg>', 'unsafe-attribute'],
  ['<svg><path xml:base="https://example.invalid/"/></svg>', 'unsafe-attribute'],
  ['<svg><path></svg>', 'malformed'],
  ['<svg><path/>', 'malformed'],
  [`<svg>${'<g>'.repeat(300)}${'</g>'.repeat(300)}</svg>`, 'unsupported'],
] as const)('rejects the entire preview for fixture %#', (source, reason) => {
  expect(sanitizeSvgPreview(source)).toEqual({ status: 'unavailable', reason });
});
