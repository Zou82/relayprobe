import { expect, test } from 'vitest';
import { extractSvg } from '../../src/pelican/extract';

const basicSvg = `<svg><path d='M0 0'/></svg>`;

test.each([
  basicSvg,
  `\`\`\`svg\n${basicSvg}\n\`\`\``,
  `Here is the SVG:\n${basicSvg}\nEnd of output.`,
  `<svg><g></svg>\n${basicSvg}`,
  `<svg><title>literal <![CDATA[</svg>]]></title><svg /></svg>`,
  `<svg data-label="text > text" />`,
  `<svg />`,
])('extracts a single well-formed root from %s', (text) => {
  const source = text.startsWith('<svg>') && !text.includes('\n') || text.startsWith('<svg ')
    ? text : basicSvg;
  expect(extractSvg(text)).toEqual({ status: 'found', source });
});

test('preserves an XML prolog associated with an SVG so preview policy can evaluate it', () => {
  const source = `<?xml version="1.0"?>\n<?xml-stylesheet href="example.css"?>\n<!DOCTYPE svg>\n${basicSvg}`;
  expect(extractSvg(`Result:\n${source}\nEnd.`)).toEqual({ status: 'found', source });
});

test.each([
  ['', 'not-found'],
  ['Plain text and <svg-namespace />', 'not-found'],
  ['<!-- <svg /> -->', 'not-found'],
  ['<svg><path d="M0 0"/>', 'malformed'],
  ['<svg><path></svg>', 'malformed'],
  ['<svg a="a" a="b"/>', 'malformed'],
  ['<svg bad="&bogus;"/>', 'malformed'],
  [`${basicSvg} and <svg />`, 'ambiguous'],
  [`<svg><desc>${'\u00e9'.repeat(1024 * 1024)}</desc></svg>`, 'too-large'],
] as const)('classifies extraction for fixture %# as %s', (source, status) => {
  expect(extractSvg(source)).toEqual({ status });
});
