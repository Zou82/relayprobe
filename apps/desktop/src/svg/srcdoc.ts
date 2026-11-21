import { SVG_NAMESPACE } from '@relayprobe/core/pelican/sanitize-preview';
import type { SafeSvgNode } from '@relayprobe/schema/pelican';

const csp = "default-src 'none'; img-src 'none'; media-src 'none'; font-src 'none'; style-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function renderNode(xml: XMLDocument, node: SafeSvgNode): Element {
  const element = xml.createElementNS(SVG_NAMESPACE, node.name);
  for (const [name, value] of Object.entries(node.attributes)) element.setAttribute(name, value);
  for (const child of node.children) {
    element.appendChild('text' in child ? xml.createTextNode(child.text) : renderNode(xml, child));
  }
  return element;
}

export function buildSvgPreviewSrcdoc(root: SafeSvgNode): string {
  const xml = document.implementation.createDocument(null, null);
  const svg = renderNode(xml, root);
  if (svg.hasAttribute('viewBox')) {
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
  }
  const serialized = new XMLSerializer().serializeToString(svg);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"></head><body>${serialized}</body></html>`;
}
