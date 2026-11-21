# Token And Billing Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将服务端 usage、本地可见输入估算、用户费率复算和实际消费证据分层呈现，不把差异伪装成“偷量”结论。

**Architecture:** `packages/core/billing` 纯函数归一化 usage、估算输入 token、精确复算和归属消费证据；`Platform.request` 运行少量渐增输入请求；UI 的四个证据区彼此独立，原始 usage 可以缺失。

**Tech Stack:** TypeScript、Vitest、`gpt-tokenizer`、PapaParse、React、Tauri 2 + SQLite、平台 HTTP 端口。

**Spec:** [RelayProbe 产品设计规格](../specs/2026-11-21-relayprobe-product-design.md)

## Global Constraints

- 所有层分别展示，不能把“服务端 usage”冒充“实际扣款”。
- 服务端用量、本地估算、理论金额和实扣对账分别展示，不能把 API usage 或本地估算冒充为实际扣款。
- 未知费率或未知 token 类别不得以零费率处理。
- 存在并发请求或其他消费无法排除时标记为“扣款无法归因”，不得将余额变化归给本次测试。
- 没有可归属的余额或消费证据时明确标注“实扣未核验”。
- 不自动声称账单“偷费”；报告只做差异陈述和证据归因。
- 用户发起成本较高任务前，显示请求计划；对长输出挑战和高频请求提供明确的取消能力。

**Dependencies:** 完成 [01 桌面底座](2026-11-22-01-desktop-foundation.md)。使用 mock protocol fixtures，不自动访问计费后台，也不读取未经用户主动选择的余额服务。

## Task 1 · Usage 归一化与估算

**Files:** 创建 `packages/schema/src/billing.ts`、`packages/core/src/billing/{usage,estimate}.ts`、`packages/core/test/billing/{usage,estimate}.test.ts`、`packages/core/test/fixtures/usage/`、`apps/desktop/src/platform/tokenizer-assets.ts`。修改 `package.json`、`apps/desktop/vite.config.ts`。

**Interfaces:**

```ts
type UsageBreakdown = {
  protocol: Protocol; raw: Json;
  totalInputTokens?: number; uncachedInputTokens?: number; cachedReadInputTokens?: number;
  cacheWriteInputTokens?: number; cacheWrite5mTokens?: number; cacheWrite1hTokens?: number;
  outputTokens?: number; reasoningOutputTokens?: number;
  unknownFields: string[]; notes: string[];
};
type EstimateResult = {
  tokenizer: "o200k_base" | "cl100k_base" | "r50k_base" | "unsupported";
  visibleInputTokens?: number; scope: "visible-request-only"; caveats: string[];
};
function normalizeUsage(protocol: Protocol, raw: Json): UsageBreakdown;
function estimateVisibleInput(probe: Probe, tokenizer: EstimateResult["tokenizer"]): EstimateResult;
```

- [ ] 先写三协议 usage fixture。Chat 与 Responses 中 `prompt_tokens`/`input_tokens` 保存为 `totalInputTokens`；若报告 `cached_tokens`，它是 total 的子集，只有校验子项计数不大于 total 后才能派生 `uncachedInputTokens = totalInputTokens - cachedReadInputTokens`。Anthropic 的 `input_tokens` 对应 uncached，cache read 与 cache creation 分列并合并 total；保留可用的 5m/1h cache-write 子项。未提供可安全拆分的缓存细分时，只保留 total 和 raw 字段，不能伪造类别。`output_tokens` 包含 reasoning 子类，后者不能重复计价。缺字段保留为 `undefined`，不造零；负数、浮点、字符串计数及子项超过总量均视为无效。

```ts
expect(normalizeUsage("messages", {
  input_tokens: 11, cache_read_input_tokens: 7, output_tokens: 3,
})).toMatchObject({
  totalInputTokens: 18, uncachedInputTokens: 11, cachedReadInputTokens: 7, outputTokens: 3,
});
expect(normalizeUsage("chat", { prompt_tokens: "11" }).totalInputTokens).toBeUndefined();
```

- [ ] 执行 `npm run test -- packages/core/test/billing/usage.test.ts` 和 `estimate.test.ts`，确认失败。
- [ ] 使用 `gpt-tokenizer` 的 JS encoding API 实现显式选择的 `o200k_base`、`cl100k_base` 和 `r50k_base`。端点档案默认 `unsupported`；不得仅凭 model 名猜 tokenizer。对 wire request 中可见的 user prompt 计数并在结果中标注“可见输入估算”；不模拟未知 provider system prompt、隐藏模板或消息封装。无法表示本地 tokenizer 时不估算。使用 lockfile 固定解析版本。将 `vendor/lm-detector/data/tokenizer_bank.json` 通过 Vite 静态资源别名访问，供 tokenizer 家族旁证；不得将之当作文本 tokenizer 或服务端 usage 的替代。
- [ ] fixture 覆盖供应商用量字段、cached token 子项、reasoning 子项、未知字段、tokenizer 长文本与中日韩文本、无 tokenizer 及未见系统提示说明。跑定向测试、`npm run test`、`npm run typecheck`，提交 `feat: normalize api usage and estimate visible tokens`。

## Task 2 · 费率快照和整数复算

**Files:** 创建 `packages/core/src/billing/{rate-card,money,price}.ts`、`packages/core/test/billing/{rate-card,price}.test.ts`。修改 `packages/platform/src/ports.ts`、`apps/desktop/src-tauri/src/store.rs`。

**Interfaces:**

```ts
type RateCategory =
  | "totalInput" | "uncachedInput" | "cachedReadInput"
  | "cacheWrite5m" | "cacheWrite1h" | "cacheWriteOther"
  | "output" | "reasoningOutput";
type RateLine = {
  priceMicrosPerUnit: string; unitTokens: number; multiplierBps: number;
  rounding: "floor" | "nearest" | "ceil"; minimumMicros?: string;
};
type RateCard = {
  id: string; version: number; currency: string; currencyDecimals: number;
  lines: Partial<Record<RateCategory, RateLine>>;
  cachedFallback: "uncached-rate" | "unknown";
  reasoningFallback: "output-rate" | "unknown";
};
type FeeLine = { category: RateCategory; tokens: number; amountMicros: string };
type FeeBreakdown = {
  currency: string; complete: boolean; lines: FeeLine[];
  totalMicros?: string; unknownCategories: RateCategory[];
};
function priceUsage(usage: UsageBreakdown, card: RateCard): FeeBreakdown;
```

- [ ] 写失败用例：每个类别可按任意 token 单位复算；倍率 basis points 支持 10,000 等于 1x；floor/nearest/ceil 行为明确；最低费只应用于对应有效费行。总输入能被完整拆分时，在 uncached、cached-read 和各 cache-write 类别间互斥计价；否则只应用 `totalInput` rate。推理费率只替代已知 reasoning 子类，不在 output 总量上重复计价；`reasoningFallback` 明确规定无推理价时是按 output 价或视为未知。
- [ ] 执行 `npm run test -- packages/core/test/billing/price.test.ts`，确认失败。
- [ ] 所有输入费率、类别、单位、倍率、币种在 Zod schema 校验：`currency` 为三位大写代码，`currencyDecimals` 在 0..6，`priceMicrosPerUnit`/`minimumMicros` 为非负整数文本，`unitTokens` 为正整数，`multiplierBps` 在 0..100000。每行未舍入金额为 `tokens * priceMicrosPerUnit * multiplierBps / (unitTokens * 10000)`；按 floor/nearest/ceil 规则舍入为整数后才应用该行 minimum。计费中间值用 `BigInt`，存储的微币金额为十进制整数 `string`，任何 unknown category、unknown fallback、无 rate 或 invalid currency 令总价不完整并令 `totalMicros` 缺省，不能按 0 处理。`RateCard.version` 每次保存增加；RunRecord 保存不可变完整费率快照。向 `Platform` 增加 `saveRateCard(card): Promise<RateCard>`、`listRateCards(): Promise<RateCard[]>`、`deleteRateCard(id): Promise<void>`；SQLite 保存 versioned rate JSON，每次编辑创建新版本，旧版本只读用于 RunRecord。
- [ ] 测试大计数精度、0 token、越界费率、无费率、缺 fallback、币种不匹配。执行 billing 单测和 typecheck，提交 `feat: calculate theoretical fees from versioned rates`。

## Task 3 · 固定长度请求和扣费归因

**Files:** 创建 `packages/core/src/billing/{probe-sequence,charge-evidence}.ts`、`packages/core/test/billing/{probe-sequence,charge-evidence}.test.ts`、`apps/desktop/src/billing/csv-import.ts`、`apps/desktop/test/billing/csv-import.test.ts`。

- [ ] 定义扣费输入和结果。`ChargeRecord` 为 `{ timestamp: string; amountMicros: string; currency: string; requestId?: string; batchId?: string; sourceLabel: string }`；`BalanceSnapshot` 为 `{ at: string; balanceMicros: string; currency: string; decimals: number }`；`ChargeEvidence` 为 `{ status: "matched" | "not-verified" | "cannot-attribute"; source: "balance" | "csv" | "none"; amountMicros?: string; currency?: string; matchedRequestIds: string[]; notes: string[] }`。`reconcileCharges(run, records, explicitlyConfirmedNoOtherActivity)` 只在时间窗、币种和唯一 request/batch 或用户确认的唯一窗口条件成立时返回 `matched`；仅余额输入时以 before-after 计算金额并要求用户确认没有其他活动。金额保存为整数微币文本。
- [ ] 使用同一句中性文本分别重复 4、16、64 次，生成三档固定提示词。测试三档只改变重复次数，统一关闭流式并设置输出上限 32，省略部分模型不支持的 temperature。选定 tokenizer 后，按实际发送的文本计数。未选或不支持 tokenizer 时仍可执行三档并查看 API usage，输入估算和 token 差值显示“不可用”。
- [ ] 使用可复现的三条静态 usage 样例测试 `reported - estimated` 正负差、不完整 estimate 和隐藏提示 caveat；费用测试不把任何差异标记为欺诈。
- [ ] 实际扣费输入分为两类：用户填写相同币种、余额精度、测试前/后时间及金额的余额快照，并显式确认区间无其他活动；或导入用户选择的 CSV 列 `timestamp, request_id|batch_id, amount, currency`。PapaParse 仅用 header mapping 导入，按 ISO timestamp 和 decimal parse，忽略未知列，拒绝缺字段、非法币种/金额、重复 request ID 和超过 5 MiB 的文件。无 request/batch ID 的流水只在唯一测试窗口且用户确认无并发/其他消费时可关联；否则标记“扣款无法归因”。任何无证据状态均显示“实扣未核验”。CSV 原行、文件名和余额证据只按用户保存设置入库。
- [ ] 执行三个定向 Vitest 文件；余额有后台消费、币种不同、不可精确关联、唯一 batch 精确关联和重复流水都各自断言状态。通过后提交 `feat: record controlled usage and charge evidence`。

## Task 4 · 计费核验工作流

**Files:** 创建 `apps/desktop/src/views/BillingView.tsx`、`apps/desktop/src/components/{UsageTable,RateCardEditor,ChargeEvidenceForm}.tsx`、`tests/e2e/billing.spec.ts`。修改 `apps/desktop/src/App.tsx`。

- [ ] Playwright 检查首次进入不发请求、显式 tokenizer 选择、三个请求估价、费率编辑/保存、服务端计数缺失、CSV 错误与成功导入、余额无并发确认、无法归属提醒、部分运行后取消。
- [ ] 执行 `npm run test:e2e -- tests/e2e/billing.spec.ts` 确认失败。
- [ ] 显示四个独立区域：API usage 原始值与归一字段；本地可见内容估算与 caveats；费率版本复算及缺失费率状态；人工/CSV 实扣证据及归属状态。不同 request tier 一行显示本地计数、服务端计数、token 差值、理论费率费用和 usage 来源。unknown 以空值/“不可用”显示而非 0。两次或多次请求的费用通过确认窗口单独预估并累计，用户必须确认后才发起。UI 不生成“被多收/偷 token”汇总分。
- [ ] 使用窄宽度、不同币种和很大金额 fixture 运行 E2E，核对数字格式和表格横向滚动。执行 `npm run test`、`npm run test:e2e`、`npm run typecheck`，提交 `feat: add layered usage and billing audit view`。

**Acceptance Gate:** API 原始 usage、可见输入 estimate、配置费率和实际 charge evidence 分开查看、保存和导出；未知数据和无法归因被明确展示，零值只代表实际零计数；任何差异都不自动升级为供应商过错结论。
