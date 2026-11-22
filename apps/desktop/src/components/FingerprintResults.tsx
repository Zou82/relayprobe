import type { RunRecord } from '@relayprobe/schema';
import type { FingerprintEvidence } from '@relayprobe/schema/fingerprint';

const verdictLabels: Record<FingerprintEvidence['verdict'], string> = {
  consistent: '与标称一致', inconsistent: '与标称不一致', insufficient: '证据不足', unstable: '多轮结果不稳定',
};
const decisionLabels: Record<FingerprintEvidence['round']['analysis']['decision'], string> = {
  scored: '完整样本', partial: '部分样本', 'not-model': '序列特征不符', unscorable: '有效数字不足',
};
export const fingerprintStatusLabels: Record<RunRecord['status'], string> = {
  running: '请求中', completed: '已完成', partial: '部分完成', failed: '失败', cancelled: '已取消',
};

export function FingerprintResults({ run, evidence }: { run: RunRecord; evidence: FingerprintEvidence }) {
  const { round } = evidence;
  const calibrated = round.probabilityStatus === 'reference-calibrated' && round.probability !== undefined;
  const claimedRank = round.analysis.ranking.findIndex(item => item.model === evidence.claimedModel);
  const verdict = evidence.verdict === 'unstable' ? verdictLabels.unstable
    : calibrated ? verdictLabels[evidence.verdict]
      : round.analysis.ranking.length ? '自动核验不可用' : '证据不足';
  return <section className="section-block fingerprint-section" aria-label={`第 ${evidence.roundIndex} 轮结果`}>
    <header className="section-title">
      <div><h2>第 {evidence.roundIndex} 轮结果</h2><span className="section-count">{fingerprintStatusLabels[run.status]}</span></div>
      <strong className={`fingerprint-verdict ${calibrated ? '' : 'unverified'}`}>
        {verdict}
      </strong>
    </header>
    {!calibrated && round.analysis.ranking.length > 0 && <p className="fingerprint-calibration-note">仅显示参考库内候选排名</p>}
    <div className="fingerprint-results">
      <div>
        <h3>参考库内候选 · Top 5</h3>
        {round.analysis.ranking.length ? <ol className="fingerprint-ranking">
          {round.analysis.ranking.slice(0, 5).map(item => <li key={item.model}>
            <span title={item.model}>{item.displayName}</span><small>{item.score.toFixed(3)}</small>
          </li>)}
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
          {round.analysis.scoreMargin !== undefined && <><dt>榜首分差</dt><dd>{round.analysis.scoreMargin.toFixed(4)} <span className="status-note">同次运行原始分</span></dd></>}
          {round.analysis.stability && <><dt>留一稳定性</dt><dd>{round.analysis.stability.topModelRetained} / {round.analysis.stability.recomputations} 次 <span className="status-note">描述性稳定性</span></dd></>}
          {calibrated && <><dt>库内闭集概率</dt><dd>{(100 * round.probability!).toFixed(1)}% <span className="status-note">已校准</span></dd></>}
        </dl>
      </div>
    </div>
    <details className="fingerprint-metadata">
      <summary>挑战与参考库版本</summary>
      <dl className="fingerprint-details">
        <dt>挑战套件</dt><dd>{evidence.suiteSha256}</dd>
        <dt>Bank commit</dt><dd>{evidence.bankCommit}</dd>
        <dt>构建时间</dt><dd>{evidence.bankBuiltAt}</dd>
        <dt>参考模型</dt><dd>{evidence.bankModelCount}</dd>
        <dt>评分器</dt><dd>{evidence.detectorSchema}</dd>
      </dl>
    </details>
  </section>;
}
