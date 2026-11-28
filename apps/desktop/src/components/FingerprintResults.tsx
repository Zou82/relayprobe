import type { RunRecord } from '@relayprobe/schema';
import type { FingerprintEvidence } from '@relayprobe/schema/fingerprint';

const verdictLabels: Record<FingerprintEvidence['verdict'], string> = {
  consistent: '与标称一致', inconsistent: '与标称不一致', insufficient: '证据不足', unstable: '多轮结果不稳定',
};
const decisionLabels: Record<FingerprintEvidence['round']['analysis']['decision'], string> = {
  scored: '完整样本', partial: '部分样本', 'not-model': '序列特征不符', unscorable: '有效数字不足',
};
function formatPercentage(share: number) {
  const percent = share * 100;
  if (percent < 0.1) return '<0.1%';
  if (percent > 99.9) return '>99.9%';
  return `${percent.toFixed(1)}%`;
}

export const fingerprintStatusLabels: Record<RunRecord['status'], string> = {
  running: '请求中', completed: '已完成', partial: '部分完成', failed: '失败', cancelled: '已取消',
};

export function FingerprintResults({ run, evidence }: { run: RunRecord; evidence: FingerprintEvidence }) {
  const { round } = evidence;
  const [top, ...others] = round.analysis.ranking;
  const calibrated = round.probabilityStatus === 'reference-calibrated' && round.probability !== undefined;
  const share = (row: NonNullable<typeof top>) => calibrated ? row.probability : row.relativeMatch;
  const topShare = top ? share(top) : undefined;
  const claimedRank = round.analysis.ranking.findIndex(item => item.model === evidence.claimedModel);
  const verdict = evidence.verdict === 'unstable' ? verdictLabels.unstable
    : calibrated ? verdictLabels[evidence.verdict]
      : top ? undefined : decisionLabels[round.analysis.decision];
  return <section className="section-block fingerprint-section" aria-label={`第 ${evidence.roundIndex} 轮结果`}>
    <header className="section-title">
      <div><h2>第 {evidence.roundIndex} 轮结果</h2><span className="section-count">{fingerprintStatusLabels[run.status]}</span></div>
      {verdict && <strong className={`fingerprint-verdict ${evidence.verdict === 'consistent' ? '' : 'unverified'}`}>{verdict}</strong>}
    </header>
    {top && <div className="fingerprint-leader" role="group" aria-label="首位候选">
      <div className="fingerprint-leader-model">
        <span>首位候选</span>
        <h3 title={top.model}>{top.displayName}</h3>
      </div>
      {topShare !== undefined && <div className="fingerprint-leader-share">
        <strong>{formatPercentage(topShare)}</strong>
        <span>{calibrated ? '参考库内概率' : '相对匹配度 · 未校准'}</span>
      </div>}
    </div>}
    <div className="fingerprint-results">
      <div>
        <h3>其他候选</h3>
        {others.length ? <ol className="fingerprint-ranking" role="list" aria-label="其他候选" start={2}>
          {others.slice(0, 4).map((item, index) => {
            const value = share(item);
            return <li key={item.model}>
              <small className="fingerprint-rank">{String(index + 2).padStart(2, '0')}</small>
              <div className="fingerprint-candidate">
                <span title={item.model}>{item.displayName}</span>
                {value !== undefined && <div className="fingerprint-share-track" aria-hidden="true">
                  <div style={{ width: `${value * 100}%` }} />
                </div>}
              </div>
              <small>{value === undefined ? '—' : formatPercentage(value)}</small>
            </li>;
          })}
        </ol> : <p className="status-note">无候选排名</p>}
      </div>
      <div>
        <h3>样本证据</h3>
        <dl className="fingerprint-details">
          <dt>标称模型</dt><dd>{evidence.claimedModel}</dd>
          {evidence.priorTopModel && <><dt>首轮候选</dt><dd>{evidence.priorTopModel}</dd></>}
          <dt>有效样本</dt><dd>{round.usedQueries} / {evidence.challengeIds.length} · {decisionLabels[round.analysis.decision]}</dd>
          <dt>实际请求</dt><dd>{run.actualRequests}</dd>
          <dt>标称模型名次</dt><dd>{claimedRank < 0 ? '未进入候选' : `第 ${claimedRank + 1} 名 / ${round.analysis.ranking.length}`}</dd>
          {round.analysis.stability && <><dt>留一稳定性</dt><dd>{round.analysis.stability.topModelRetained} / {round.analysis.stability.recomputations} 次 <span className="status-note">描述性稳定性</span></dd></>}
        </dl>
      </div>
    </div>
    <details className="fingerprint-metadata">
      <summary>挑战与参考库版本</summary>
      <dl className="fingerprint-details">
        {round.analysis.scoreMargin !== undefined && <><dt>榜首分差</dt><dd>{round.analysis.scoreMargin.toFixed(4)} <span className="status-note">同次运行原始分</span></dd></>}
        <dt>挑战套件</dt><dd>{evidence.suiteSha256}</dd>
        <dt>Bank commit</dt><dd>{evidence.bankCommit}</dd>
        <dt>构建时间</dt><dd>{evidence.bankBuiltAt}</dd>
        <dt>参考模型</dt><dd>{evidence.bankModelCount}</dd>
        <dt>评分器</dt><dd>{evidence.detectorSchema}</dd>
      </dl>
    </details>
  </section>;
}
