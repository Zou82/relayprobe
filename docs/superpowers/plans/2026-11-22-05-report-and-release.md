# Reports And Desktop Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将三个模块收束到可筛选的本地历史、可控报告导出和可验证的 Windows 首发桌面包。

**Architecture:** 所有模块写入同一版本化 RunRecord 和审计边界；报告只从 schema 投影生成，平台层执行 SQLite 事务和文件对话框。最终使用 mock server 和屏幕尺寸矩阵验收，不添加云账号、遥测、余额自动抓取或 Android 发布。

**Tech Stack:** TypeScript、Zod、Vitest、React、Playwright、Tauri 2、Rust、SQLite、MSI。

**Spec:** [RelayProbe 产品设计规格](../specs/2026-11-21-relayprobe-product-design.md)

## Global Constraints

- 首发无云端账户、云同步、遥测或代理服务；数据默认只写入本机应用目录。
- JSON 与人类可读报告不含凭据；用户可选择是否将模型响应内容和 Pelican SVG 纳入报告。
- 本地运行数据库与导出报告不包含 API key；应用提供清除端点、清除历史和删除安全凭据入口。
- 核心包不得导入 React、Tauri 插件、Node 专属 API 或 DOM。
- Android 作为后续客户端，不列入首发发布验收；首发领域包必须通过无桌面 API 的独立测试与打包检查，为 Android 适配保留明确边界。

**Dependencies:** 完成计划 `01` 至 `04`。每个阶段须通过各自验收门后进入最终回归。

## Task 1 · 统一报告投影和导出

**Files:** 创建 `packages/core/src/report/{json,markdown,redact}.ts`、`packages/core/test/report/{json,markdown,redact}.test.ts`、`packages/core/test/fixtures/report/`。

- [ ] 用所有模块的聚合 fixture 建失败测试：JSON round-trip 保留 schema version、时区、运行状态、端点快照、模块证据、usage、费率版本、实扣来源和不确定项。Markdown 有清晰的模块区段，不省略“参考库内比较”、未知 usage 和“实扣未核验”。
- [ ] 构造每种可能的敏感字段和 sentinel `report-secret-relayprobe`，测试 redaction 覆盖 `apiKey`、authorization、token、password、原始 URL query/userinfo、密钥引用、错误消息、配置嵌套以及原始模型回复。默认导出不含请求 body/SVG；只在用户分别勾选时纳入对应模型内容。
- [ ] 执行 `npm run test -- packages/core/test/report` 确认失败。
- [ ] 使用 `RunRecord` Zod parser 对数据库读出和导出前数据验证；报告字段用 explicit allowlist 构建，禁止泛化 `JSON.stringify(endpoint)`。`redactReport(run, options)` 返回纯新对象，不修改历史；JSON 格式 UTF-8、单个根对象、明确版本。Markdown escape `<`, `>`, code fence 和换行，避免报告数据成为可执行标记。平台 `exportFile` 先让用户选择保存位置；取消不创建文件。
- [ ] 执行报告三种 fixture、每种敏感 sentinel 和禁存正文测试，提交 `feat: create redacted json and markdown reports`。

## Task 2 · 历史、删除和设置

**Files:** 创建 `apps/desktop/src/views/{ReportsView,SettingsView}.tsx`、`apps/desktop/src/components/ReportDetail.tsx`、`apps/desktop/test/history.spec.tsx`、`apps/desktop/src/storage/migrations.ts`、`apps/desktop/test/storage/migrations.test.ts`。修改 `packages/schema/src/run.ts`、`apps/desktop/src-tauri/src/store.rs`、`apps/desktop/src/App.tsx`。

- [ ] 建 SQLite migration 用例：v1 profile/run 可读，第二次迁移保持 ID 不变；失败 rollback；报告版本未知时保留原记录且 UI 报错，不覆盖不支持数据。
- [ ] 测试列表按时间倒序、按模块/状态过滤、按端点名搜索、打开部分完成报告、取消导出和恢复数据失败的显式错误。
- [ ] 实现 schema 版本升级 transaction。报告页用行式列表，显示模块、时间、目标 host、模型名、状态和结论摘要；详情按 `RequestResult` 展开。不把 response body 混进摘要。设置页提供历史清除、端点删除、密钥删除、响应正文保留默认关闭与减少动态效果。删除端点按单 transaction 清除 SQLite profile 后删除 keyring credential；如果 keyring 删除失败，显示可重试并保持 profile 删除为“待完成”，不静默遗留可访问的 key。删除历史清空对应 run rows，不触碰 endpoint 资料。导出允许用户选择报告格式、响应文本和 SVG 各自的保留状态。
- [ ] 跑迁移测试、历史 E2E、`npm run test`、`npm run typecheck`，提交 `feat: add local report history and data controls`。

## Task 3 · 跨模块桌面集成回归

**Files:** 创建 `apps/desktop/test/mock-api/{server.ts,fixtures.ts}`、`tests/e2e/end-to-end.spec.ts`、`scripts/check-core-boundaries.mjs`。修改 `package.json`、`apps/desktop/src/App.tsx`、`apps/desktop/src/styles.css`、`apps/desktop/src-tauri/capabilities/default.json`。

- [ ] 本机 mock server 逐协议覆盖正常 JSON、SSE、usage、invalid JSON、HTTP error、3xx、超时和取消。Playwright 跑一条完整流程：新建 profile，执行指纹；用户主动开 SVG 双端对照；编辑 rate card 并跑三档用量；检查 history 与报告；删 history；删 endpoint 和 key。断言页面只对 mock 主机产生网络请求。
- [ ] 检查边界脚本用 TypeScript AST 解析 `packages/core`, `packages/schema`, `packages/bank` 的 imports；禁止 `react`、`@tauri-apps/*`、`tauri-plugin`、`node:*`、`window/document/DOMParser` 运行时标识；type-only imports 也不允许 Tauri UI。
- [ ] 执行 `npm run verify:core-boundaries`、`npm run test:e2e -- tests/e2e/end-to-end.spec.ts`，修复至失败归零。
- [ ] 针对 app icon、system reduced-motion、窄视口 navigation、键盘操作和长错误文字做桌面/360px Playwright 截图断言。测试报告含模型评分时仍明确是 bank 内排序，Pelican 无内容优劣标签，billing 未归因不显示总金额。禁用无实际用户请求的导航预取和自动运行。
- [ ] 执行 `npm run test`、`npm run typecheck`、`npm run build:core`、`npm run build:web`、`npm run test:e2e`，提交 `test: cover integrated offline workflows and platform boundaries`。

## Task 4 · Windows 首发包与权限复核

**Files:** 创建 `.github/workflows/windows.yml`、`docs/release/windows.md`、`apps/desktop/src-tauri/icons/`。修改 `apps/desktop/src-tauri/tauri.conf.json`、`apps/desktop/src-tauri/capabilities/default.json`、`.gitignore`。

- [ ] 在 Windows runner 安装 Node 24、锁文件 npm workspace、Rust MSVC stable、C++ Build Tools 和 WebView2 prerequisite。构建先执行 JS 断言，再执行 `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`，最后 `npm run desktop:build` 生成 MSI。固定 npm lock 和 Rust Cargo.lock，不在 CI 使用 `latest` 拉浮动主依赖。
- [ ] 检查 MSI 首装/覆盖安装/卸载流程；首次打开无 profile 时空工作台可用；profile 删除和卸载说明解释 SQLite 与系统 credential store 分别如何清除。CI 构建只用于 artifact，不自动发布 GitHub release。
- [ ] 静态扫描 `.msi` 外的源代码、logs、JSON fixture、测试失败输出，确认无真实 secret；command capability 最小化且无远程域；应用 window 禁止任意外链导航；网络只从 native bridge 发出并拒绝 redirect。清空测试账户、runtime logs、输出缓存后再做最终 `git status`/diff 人工核对。
- [ ] 以空测试 Windows 环境完成安装、创建密钥 profile、发送到 loopback mock、取消请求、导出不含 secret 的 JSON/Markdown、清空历史与 key 后卸载。留存版本号、目标架构、测试日期和 artifact SHA-256。通过后提交 `build: package and verify Windows desktop release`。

## Task 5 · Android 适配可行性

**Files:** 仅在独立 Android feasibility 分支创建 `docs/adr/android-platform-port.md` 和 `apps/desktop/src-tauri/tauri.android.conf.json` 的 prototype 配置；不生成 Android release workflow。

- [ ] 在 API-free core 保持全测试通过前，不复制领域算法到 Android。
- [ ] 用 Android 真机和模拟器测试 KeyStore credential API、WebView TLS 信任、应用挂起/恢复时的 abort 生命周期、流式响应、内部数据路径、文件导出和加载 16 MB reference bank 的内存上限。
- [ ] 按同样的 `Platform` port 跑至少一个 API 端点 fixture。若安全存储或网络后台生命周期不满足要求，记录 blocker 和变更边界，不增加静默明文存储。
- [ ] 提交 ADR 与 prototype 结果后停止，Android 正式开发另起经批准的计划。

**Release Gate:** Windows 原生 package 和 mock-server workflows 都由用户显式执行；报告、密钥生命周期、删除、响应正文默认不保留和减少动态效果均经过 E2E；没有未验证的 Android 兼容性承诺。
