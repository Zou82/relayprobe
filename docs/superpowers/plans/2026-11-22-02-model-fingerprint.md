# Model Fingerprint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在共享工作台里对用户显式选择的端点执行固定三挑战模型指纹，展示候选排名、多轮信息和可复现证据。

**Architecture:** `packages/bank` 校验并加载固定上游 bank，`packages/core` 通过上游共享 scorer 生成纯数据证据，桌面 view 订阅通用 RunEvent。用户第二次点击复测才运行第二轮；不满足绑定或校准的结果不输出概率结论。

**Tech Stack:** TypeScript、Vitest、Vite 资源复制、Tauri 2 + React、`vendor/lm-detector/shared` 固定算法。

**Spec:** [RelayProbe 产品设计规格](../specs/2026-11-21-relayprobe-product-design.md)

## Global Constraints

- 复用 `vendor/lm-detector` 指定提交的 shared 算法、挑战套件、共享检测器和参考库，不复制或重写评分算法。
- 首发按三条固定数字挑战执行；运行前显示请求数与预算估算，用户确认后才请求端点。
- 用户可主动发起第二轮复测；不因后台状态或模糊分数自动加发请求。
- 报告包括排名、参考库内概率（仅当上游校准可用且绑定匹配时）、协议回显旁证、实际请求数、挑战版本、bank commit 与 built_at。
- 结论状态为“与标称一致”“与标称不一致”“证据不足”或“多轮结果不稳定”；不宣称密码学认证或绝对身份。
- 若检测结果不满足校准条件，不显示伪精确概率。闭集排序必须明确标识为参考库范围内的比较。

**Dependencies:** 完成 [01 桌面底座](2026-11-22-01-desktop-foundation.md)。验收可用 JSON/SSE fixture；测试不得访问外网或真实 API。

## Task 1 · 固定数据校验与加载

**Files:** 创建 `packages/bank/package.json`、`packages/bank/src/{manifest,load}.ts`、`packages/bank/test/load.test.ts`、`packages/bank/test/fixtures/{valid,corrupt}/`、`scripts/copy-bank.mjs`。修改 `.gitattributes`、`.gitignore`、`apps/desktop/vite.config.ts`。

- [ ] 定义 `loadFingerprintAssets(input)` 输入为 `{ bankBytes: Uint8Array; detectorBytes: Uint8Array; suiteBytes: Uint8Array }`，返回 `{ manifest: { commit: string; builtAt: string; modelCount: number; hashes: Record<string, string> }; bank: Bank; detector: SharedDetector; challenges: Challenge[]; suiteSha256: string }`。`packages/bank` 负责只读文件和数据校验；`packages/core` 通过 bank workspace 使用校验后的类型和数据，不重复解析或手抄算法。
- [ ] 编写加载器失败用例：bank JSON 可解析且 `built_at` 为 `2026-11-19T05:26:09.347356+00:00`，含 75 项；bank 与 detector 的 `supportsSharedDetector` 必须为真；suite 必须唯一含 query-01、query-02、query-03。故意修改一个字节、改变 detector 或缺少 query 时拒绝启动该检查。

```ts
const result = await loadFingerprintAssets(fixture);
expect(result.manifest.commit).toBe("70159b7536a2ceb55c478c8c9472da81d3627e59");
expect(result.challenges.map(item => item.id)).toEqual(["query-01", "query-02", "query-03"]);
```

- [ ] 运行 `npm run test -- packages/bank/test/load.test.ts`，确认缺少实现时失败。
- [ ] 固定 manifest 为 vendor commit `70159b7536a2ceb55c478c8c9472da81d3627e59` 和以下发布文件 SHA-256。通过 `crypto.subtle.digest` 校验原始字节，再 JSON parse、`decodeDetector`、`supportsSharedDetector`。`scripts/copy-bank.mjs` 将三个文件从只读 vendor 源复制到 `apps/desktop/public/bank/`，拒绝缺文件、哈希不符、目标路径逃逸；Vite 仅引用静态资源 URL，不把 16 MB JSON 内联进 JS chunk。`.gitattributes` 对该路径设置 `-text`，`.gitignore` 排除生成的 `apps/desktop/public/bank/`。

| 文件 | SHA-256 |
|---|---|
| `unified_bank.json` | `a3b92e2857dbb5476ceadf6edc36c933c5acf1226ed081a777bb15947ed7da66` |
| `shared_detector.bin` | `a55d4bb275b09b630d9deeeac5a119077869a40dc65132ffff0ab87e58b7c9e9` |
| `enrollment-suite.json` | `fb9eabbf1c36048b94ad0507675bbc8f7d34f5b07a450f4d156cf27e4d6d655a` |

- [ ] 用有效、位翻转、suite 缺 query 和不同 bank 的 fixture 跑测试；确认只有有效集加载。执行 `npm run test -- packages/bank/test/load.test.ts`、`npm run typecheck`、`npm run bank:verify`，提交 `feat: verify and package pinned fingerprint bank`。

## Task 2 · 引擎适配和重复运行证据

**Files:** 创建 `packages/schema/src/fingerprint.ts`、`packages/core/src/fingerprint/{challenge,analyze,verdict}.ts`、`packages/core/test/fingerprint/{analyze,verdict}.test.ts`、`packages/core/test/fixtures/fingerprint/`。修改 `packages/core/src/runner.ts`、`packages/bank/src/load.ts`、`package.json`。

**Interfaces:**

```ts
type FingerprintAssets = { bank: Uint8Array; detector: Uint8Array; suite: Uint8Array };
type FingerprintRound = {
  topModel?: string; probability?: number; probabilityStatus: "reference-calibrated" | "unavailable";
  usedQueries: number; requestResults: RequestResult[]; analysis: FingerprintAnalysis;
};
type FingerprintAnalysis = {
  decision: "scored" | "partial" | "not-model" | "unscorable";
  ranking: Array<{ model: string; displayName: string; family: string; score: number; probability?: number }>;
  diagnostics: Array<{ parsedNumbers: number; minimumNumbers: number; accepted: boolean }>;
  sequence?: { modelLike: boolean; autocorrelation: number; smallStepShare: number };
};
type FingerprintEvidence = {
  comparisonGroupId: string; roundIndex: 1 | 2; claimedModel: string;
  round: FingerprintRound; priorTopModel?: string;
  verdict: "consistent" | "inconsistent" | "insufficient" | "unstable";
  queriesUsed: number; challengeIds: string[]; suiteSha256: string;
  bankCommit: string; bankBuiltAt: string; bankModelCount: number; detectorSchema: string;
};
function runFingerprintRound(input: {
  runId: string; comparisonGroupId: string; roundIndex: 1 | 2; endpoint: Endpoint;
  priorRound?: FingerprintRound; retainBodies: boolean;
}, platform: Platform, assets: FingerprintAssets, signal: AbortSignal,
   onEvent: (event: RunEvent) => void): Promise<{ run: RunRecord; evidence: FingerprintEvidence }>;
```

每个 `runFingerprintRound` 恰发 3 个请求；第二轮需要 `priorRound`，且只能由界面的新一轮用户确认触发，不在首轮 runner 内排队。

- [ ] 从 `unified_reference.jsonl` 第一条包含 query-01、02、03 的同模型批次提取三个输出。创建 `scripts/generate-fingerprint-golden.mjs` 用固定 assets 和 vendor `analyzeSharedOutputs` 一次生成 top-5、分数与 calibration status golden JSON；手动确认 commit 字段后将 fixture 检入测试。fixture 记录 bank commit，不能复用 `sdk/conformance/analyze.json` 的旧 built_at。测试 wrapper 与 golden、无效数最低门槛、bank/detector 不匹配时拒绝、无 calibration 时 `probability` 缺省、每轮实际 query 计数为 3。
- [ ] 分别运行 `npm run test -- packages/core/test/fingerprint/analyze.test.ts` 和 `npm run test -- packages/core/test/fingerprint/verdict.test.ts`，记录红灯。
- [ ] 仅调用 vendor `parseNumbers`、`analyzeSharedOutputs`、`supportsSharedDetector`。不能调用 CLI，也不能 import vendor `detect-run.ts`（它带 `node:util`）。固定一轮用 suite 的 query-01、query-02、query-03。只有 `decision` 可评分、top-1 有绑定校准值且概率不低于 vendor UI 中的 `NORMAL_CONFIDENCE_THRESHOLD = 0.75`（`vendor/lm-detector/web/src/lib/result-confidence.ts`）时才判断：top-1 是标称模型显示“与标称一致”，不匹配则显示“与标称不一致”；校准缺失、probability 不够或 `not_model`/`unscorable` 显示“证据不足”。该概率只能称参考库内闭集概率。第二轮需要 prior round，且当前 top-1 与先前不同显示“多轮结果不稳定”；每次 3 个请求分别预览、分别确认。显示 response `model` 旁证，但不参与排名。保存三个原始文本仅限用户开启 `retainBodies`，同时经平台脱敏。
- [ ] 执行两组 scorer parity fixture、无概率 bank、bank 不匹配、单轮和两轮用例；验证调用第二轮前暂停在 preview，只有明确确认才新增 3 个请求。执行两个定向 Vitest、`npm run test`、`npm run typecheck`，提交 `feat: run reproducible model fingerprint rounds`。

## Task 3 · 指纹工作流视图

**Files:** 创建 `apps/desktop/src/views/FingerprintView.tsx`、`apps/desktop/src/components/FingerprintResults.tsx`、`tests/e2e/fingerprint.spec.ts`。修改 `apps/desktop/src/App.tsx`、`apps/desktop/src/styles.css`。

- [ ] Playwright 编写空状态、复核配置、取消、失败部分结果、成功单轮、用户确认第二轮以及两轮冲突的行为测试。stub `Platform.request`，断言初次打开模块不发请求。
- [ ] 执行 `npm run test:e2e -- tests/e2e/fingerprint.spec.ts` 确认红灯。
- [ ] 实现挑战选项和固定请求数摘要；用户点击开始后展示目标 host、协议、模型名、预计 3 请求和可用价格卡下的成本估算。没有 price card/tokenizer 时标成未知而非 `$0`。展示三条逐请求状态、耗时、收到整数计数、部分完成与取消；完成后分栏显示结论、top-5、校准条件、样本诊断和 bank 元数据。指标的视觉层级不把概率画成总体真实性百分比。
- [ ] 运行 E2E 与窄窗视口截图核验，检查长模型名和错误文本不重叠。执行 `npm run test`、`npm run typecheck`、`npm run build:web`，提交 `feat: add fingerprint run and evidence view`。

**Acceptance Gate:** 断网时加载固定 bank；三个离线协议 fixture 得出固定排名；bank 文件字节篡改被拒绝；真实端点仅在用户确认后被请求；报告有实际 request count、challenge version、commit 和 `built_at`。
