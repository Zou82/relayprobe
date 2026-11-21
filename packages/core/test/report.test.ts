import { expect, test } from 'vitest';
import { exportReport, projectReport } from '../src/report';
import type { RunRecord } from '@relayprobe/schema';

test('projects SVG source and response text independently and keeps metadata', () => {
  const run: RunRecord = {
    schemaVersion: 1, id: 'r', check: 'pelican', status: 'completed', startedAt: '2026-11-22T00:00:00Z',
    timeZone: 'UTC', version: 'v1', parameters: {}, targets: [], actualRequests: 1, estimatedRequests: 1,
    requests: [{ id: 'p', endpointId: 'e', startedAt: '', finishedAt: '', elapsedMs: 20, status: 'success',
      completion: { finish: 'complete', text: '<svg/>', usage: { output_tokens: 4 } } }],
    evidence: { results: [{ rawText: 'model response', svg: { source: '<svg/>', status: 'extracted' }, previewSvg: '<svg/>' }] },
  };
  const projected = projectReport(run, { responseText: false, svg: false });
  expect(projected.evidence).toEqual({ results: [{ svg: { status: 'extracted' } }] });
  expect(projected.requests[0].completion).toEqual({ finish: 'complete', text: '', usage: { output_tokens: 4 } });
  const svgOnly = projectReport(run, { responseText: false, svg: true });
  expect(svgOnly.evidence).toEqual({ results: [{ svg: { source: '<svg/>', status: 'extracted' }, previewSvg: '<svg/>' }] });
  expect(run.requests[0].completion?.text).toBe('<svg/>');
});

test('exports billing evidence and escapes model text in Markdown by default', () => {
  const run: RunRecord = {
    schemaVersion: 1, id: 'r', check: 'billing', status: 'partial', startedAt: '2026-11-22T00:00:00Z',
    timeZone: 'UTC', version: 'billing-v1', parameters: { apiKey: 'key-sentinel' }, actualRequests: 1, estimatedRequests: 3,
    targets: [{ endpointId: 'e', name: '<script>name</script>', host: 'example.com', protocol: 'chat', model: 'm', timeoutMs: 1000 }],
    requests: [{ id: 'p', endpointId: 'e', startedAt: '', finishedAt: '', elapsedMs: 20, status: 'success',
      completion: { finish: 'complete', text: 'body-sentinel' } }],
    evidence: { billing: { charge: { source: 'csv', status: 'cannot-attribute' } } },
  };
  const options = { responseText: false, svg: false };
  const json = exportReport(run, 'json', options);
  expect(JSON.parse(json).evidence.billing.charge.source).toBe('csv');
  expect(json).not.toMatch(/key-sentinel|body-sentinel/);
  const markdown = exportReport(run, 'md', options);
  expect(markdown).toContain('扣款无法归因');
  expect(markdown).not.toMatch(/<script>|key-sentinel|body-sentinel/);
});
