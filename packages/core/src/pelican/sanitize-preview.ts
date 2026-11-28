import type { SafeSvgNode, SafeSvgResult } from '@relayprobe/schema/pelican';
import { SaxesParser } from 'saxes';
import { exceedsSvgSizeLimit } from './extract';

export const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';

const nodes = new Set([
  'svg', 'g', 'defs', 'title', 'desc', 'path', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'rect',
  'text', 'tspan', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern',
]);
const attrs = new Set([
  'id', 'viewBox', 'preserveAspectRatio', 'width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2',
  'cx', 'cy', 'fx', 'fy', 'fr', 'r', 'rx', 'ry', 'd', 'points', 'pathLength', 'transform',
  'fill-rule', 'fill-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'opacity', 'clip-rule', 'stop-opacity',
  'gradientUnits', 'gradientTransform', 'spreadMethod', 'offset', 'clipPathUnits',
  'maskUnits', 'maskContentUnits', 'patternUnits', 'patternContentUnits', 'patternTransform',
  'dx', 'dy', 'rotate', 'font-size', 'font-weight', 'font-style', 'text-anchor', 'dominant-baseline',
  'textLength', 'lengthAdjust', 'letter-spacing', 'word-spacing', 'vector-effect',
]);
const localReference = /^url\(#[-a-zA-Z0-9_.:]+\)$/;
const plainPaint = /^(?:[a-zA-Z]+|#[a-fA-F0-9]{3,8}|(?:rgba?|hsla?)\([-0-9.%,/\s+]+\))$/;
const paints = new Set(['fill', 'stroke', 'color', 'stop-color']);
const references = new Set(['clip-path', 'mask']);
const maxDepth = 128;
const maxNodes = 20_000;

function allowsAttribute(name: string, value: string): boolean {
  if (paints.has(name)) return plainPaint.test(value.trim()) || localReference.test(value.trim());
  if (references.has(name)) return value.trim() === 'none' || localReference.test(value.trim());
  return attrs.has(name);
}

type Reason = Extract<SafeSvgResult, { status: 'unavailable' }>['reason'];
class PreviewRejection extends Error {
  constructor(readonly reason: Reason) { super(reason); }
}

export function sanitizeSvgPreview(source: string): SafeSvgResult {
  if (exceedsSvgSizeLimit(source)) return { status: 'unavailable', reason: 'unsupported' };
  try {
    let root: SafeSvgNode | undefined;
    const ancestors: SafeSvgNode[] = [];
    let nodeCount = 0;
    const parser = new SaxesParser({ xmlns: true });
    parser.on('doctype', () => { throw new PreviewRejection('unsupported'); });
    parser.on('processinginstruction', () => { throw new PreviewRejection('unsupported'); });
    parser.on('opentag', tag => {
      const parent = ancestors[ancestors.length - 1];
      if (tag.prefix || (tag.uri && tag.uri !== SVG_NAMESPACE) || !nodes.has(tag.local)
          || (parent ? tag.local === 'svg' : tag.local !== 'svg')
          || ancestors.length >= maxDepth || ++nodeCount > maxNodes) {
        throw new PreviewRejection('unsupported');
      }
      const node: SafeSvgNode = { name: tag.local, attributes: {}, children: [] };
      for (const attribute of Object.values(tag.attributes)) {
        if (attribute.name === 'xmlns' && !parent && attribute.value === SVG_NAMESPACE) continue;
        if (attribute.name === 'xmlns' || attribute.prefix === 'xmlns') throw new PreviewRejection('unsupported');
        if (attribute.prefix || !allowsAttribute(attribute.name, attribute.value)) {
          throw new PreviewRejection('unsafe-attribute');
        }
        node.attributes[attribute.name] = attribute.value;
      }
      if (parent) parent.children.push(node);
      else root = node;
      ancestors.push(node);
    });
    parser.on('closetag', () => { ancestors.pop(); });
    const appendText = (text: string) => {
      ancestors[ancestors.length - 1]?.children.push({ text });
    };
    parser.on('text', appendText);
    parser.on('cdata', appendText);
    parser.write(source).close();
    return root ? { status: 'ready', root } : { status: 'unavailable', reason: 'malformed' };
  } catch (error) {
    return { status: 'unavailable', reason: error instanceof PreviewRejection ? error.reason : 'malformed' };
  }
}
