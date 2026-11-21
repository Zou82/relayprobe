import type { Json, RunRecord } from '@relayprobe/schema';

export type BodyPolicy = { responseText: boolean; svg: boolean };
const secrets = /^(?:authorization|proxy-authorization|api[-_]?key|x-api-key|credentialref|password|secret|cookie|set-cookie|(?:access[-_]?)?token|url|baseurl|headers)$/i;
const responseFields = /^(?:text|rawText|responseText|bodyText|rawResponse|prompt|content)$/i;
const svgFields = /^(?:previewSvg|rawSvg|sanitizedSvg|svgSource)$/i;

function projectValue(value: Json, policy: BodyPolicy, svgObject = false): Json {
  if (Array.isArray(value)) return value.map(item => projectValue(item, policy));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value)
    .filter(([key, item]) =>
      !secrets.test(key) &&
      (policy.responseText || !responseFields.test(key)) &&
      (policy.svg || (!svgFields.test(key) && !(svgObject && key === 'source') && !(key === 'svg' && typeof item === 'string'))),
    )
    .map(([key, item]) => [key, projectValue(item, policy, key === 'svg')]));
}

export const checkLabels = { connection: '连接', fingerprint: '模型指纹', pelican: '鹈鹕对照', billing: '计费核验' } as const;
export const statusLabels = { running: '进行中', completed: '已完成', partial: '部分完成', failed: 'API 失败', cancelled: '已取消' } as const;

export function reportSummary(run: RunRecord): string | undefined {
  const evidence = record(run.evidence);
  if (run.check === 'fingerprint') {
    const labels: Record<string, string> = { consistent: '与标称一致', inconsistent: '与标称不一致', insufficient: '证据不足', unstable: '多轮结果不稳定' };
    return `${labels[String(evidence?.verdict)] ?? '证据不足'}（参考库内比较）`;
  }
  if (run.check === 'billing') {
    const status = record(record(evidence?.billing)?.charge)?.status;
    return status === 'matched' ? '已匹配实扣证据' : status === 'cannot-attribute' ? '扣款无法归因' : '实扣未核验';
  }
}

function record(value: Json | undefined): Record<string, Json> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

function escapeText(value: string): string {
  return value.replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!)
    .replace(/[\\`*_{}\[\]()#!|~]/g, '\\$&').replace(/[\r\n]+/g, ' ');
}

function jsonBlock(value: unknown): string {
  const json = JSON.stringify(value, null, 2);
  const longest = Math.max(2, ...(json.match(/`{3,}/g) ?? []).map(match => match.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}json\n${json}\n${fence}`;
}

export function exportReport(run: RunRecord, format: 'json' | 'md', policy: BodyPolicy): string {
  if (run.schemaVersion !== 1) throw new Error('unsupported_report');
  const safe = projectReport(run, policy);
  if (format === 'json') return `${JSON.stringify(safe, null, 2)}\n`;
  const summary = reportSummary(safe);
  const lines = [
    `# RelayProbe · ${checkLabels[safe.check]}`, '',
    `- 运行 ID：${escapeText(safe.id)}`, `- 状态：${statusLabels[safe.status]}`, `- 开始：${escapeText(safe.startedAt)} (${escapeText(safe.timeZone)})`,
    `- 请求：${safe.actualRequests} / ${safe.estimatedRequests}`, `- 版本：${escapeText(safe.version)}`,
  ];
  if (summary) lines.push(`- 摘要：${summary}`);
  lines.push('', '## 目标');
  for (const target of safe.targets) {
    lines.push(`- ${escapeText(target.name)} · ${escapeText(target.host)} · ${target.protocol} · ${escapeText(target.model)}`);
    if (target.rateCardSnapshot) lines.push('', jsonBlock(target.rateCardSnapshot));
  }
  lines.push('', '## 请求明细', '', jsonBlock(safe.requests));
  if (safe.evidence) lines.push('', '## 模块证据', '', jsonBlock(safe.evidence));
  return `${lines.join('\n')}\n`;
}

export function projectReport(run: RunRecord, policy: BodyPolicy): RunRecord {
  return {
    schemaVersion: 1, id: run.id, check: run.check, status: run.status, startedAt: run.startedAt,
    finishedAt: run.finishedAt, timeZone: run.timeZone, version: run.version,
    parameters: projectValue(run.parameters, policy),
    targets: run.targets.map(target => ({
      endpointId: target.endpointId, name: target.name, host: target.host, protocol: target.protocol,
      model: target.model, timeoutMs: target.timeoutMs,
      rateCardSnapshot: target.rateCardSnapshot === undefined ? undefined : projectValue(target.rateCardSnapshot, policy),
    })),
    estimatedRequests: run.estimatedRequests, actualRequests: run.actualRequests,
    evidence: run.evidence === undefined ? undefined : projectValue(run.evidence, policy),
    requests: run.requests.map(request => {
      const completion = request.completion;
      return {
        id: request.id, endpointId: request.endpointId, startedAt: request.startedAt, finishedAt: request.finishedAt,
        elapsedMs: request.elapsedMs, status: request.status, httpStatus: request.httpStatus, errorCode: request.errorCode,
        completion: completion && {
          finish: completion.finish, requestId: completion.requestId, responseModel: completion.responseModel,
          text: policy.responseText && (policy.svg || !/<\s*svg\b/i.test(completion.text)) ? completion.text : '',
          usage: completion.usage === undefined ? undefined : projectValue(completion.usage, policy),
        },
      };
    }),
  };
}
