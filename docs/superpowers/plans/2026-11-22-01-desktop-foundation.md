# Desktop Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 能在 Windows 工作台保存端点和密钥，经原生传输完成用户确认的一组模拟请求，并查看运行记录。

**Architecture:** `apps/desktop` 提供 React UI 和 Tauri 命令。`packages/schema` 管数据，`packages/core` 管协议和执行流程，`packages/platform` 定义端口和测试实现。Rust 管凭据、本机请求和文件。

**Tech Stack:** npm workspaces、Node 24、TypeScript、Vite、React、Vitest、Tauri 2、Rust、Playwright、Lucide。

**Spec:** [RelayProbe 产品设计规格](../specs/2026-11-21-relayprobe-product-design.md)

## Global Constraints

- 首发应用为 Tauri 2 + React + TypeScript 桌面应用。
- 核心包不得导入 React、Tauri 插件、Node 专属 API 或 DOM。
- 未经用户操作不发送模型请求；不为后台 drift 检查自动消耗额度。
- 默认只允许 HTTPS，显式本地开发地址可使用 HTTP。拒绝自动跟随重定向。
- 安全存储不可用时不以明文文件静默降级。

## Delivery Order

`01 桌面底座 → 02 指纹、03 鹈鹕、04 计费 → 05 桌面验收`。三个模块共享本计划的契约，各自可独立测试。Android 的后续设备验证列在 05。

本机已确认 Node `24.19.0`、npm `12.0.2`，当前 shell 找不到 `cargo` 或 `rustc`。原生阶段开始时先定位现有安装，再按 [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) 检查 Rust MSVC、C++ Build Tools 和 WebView2。浏览器测试使用内存平台，真实桌面验证使用原生平台，两种结果独立记录。

## Task 1 · 工作区和核心契约

**Files:** 修改 `package.json`、`.gitignore`。创建 `.gitattributes`、`package-lock.json`、`tsconfig.base.json`、`vitest.config.ts`、`apps/desktop/{package.json,index.html,vite.config.ts,tsconfig.json}`、`apps/desktop/src/{main.tsx,App.tsx,styles.css}`、`packages/{schema,core,platform}/package.json`、`packages/{schema,core,platform}/tsconfig.json`、`packages/core/vite.config.ts`、`packages/schema/src/{endpoint,run,wire}.ts`、`packages/platform/src/ports.ts`、`packages/core/src/endpoint.ts`、`packages/core/test/endpoint.test.ts`。

- [ ] 将根工作区设为 `["apps/*", "packages/*"]`，创建四个 workspace manifests 并定名为 `@relayprobe/desktop`、`@relayprobe/schema`、`@relayprobe/core`、`@relayprobe/platform`，版本统一从 `0.1.0` 起且使用 semver workspace links。根安装 `typescript vite vitest tsx @types/node`；schema workspace 安装 `zod`；desktop 安装 `react react-dom lucide-react @tauri-apps/api@^2` 和开发依赖 `@vitejs/plugin-react @tauri-apps/cli@^2 @types/react @types/react-dom`。根 `test` 为 `vitest run`；`typecheck` 为 `npm run typecheck --workspaces --if-present`；`build:core` 为 `vite build --config packages/core/vite.config.ts`；`build:web` 为 `npm run build --workspace=@relayprobe/desktop`；`desktop:dev` 和 `desktop:build` 调用 `tauri dev/build`。schema/core/platform 的 `build` 和 `typecheck` 分别定义在 package manifests，TS 使用 workspace no-emit configs。core 依赖 schema/platform，desktop 依赖 schema/core/platform。生成并检入 `package-lock.json`。删除指向不存在 `packages/engine/src/replay.ts` 的悬空 script。`.gitattributes` 对三份 vendor bank 文件设 `-text`；`.gitignore` 排除 `node_modules/`、`dist/`、`build/`、生成 bank 副本、临时数据库和测试输出。
- [ ] 写失败用例。`parseDestination("https://gateway.example/tenant/v1", "chat", false)` 生成 `/tenant/v1/chat/completions`，完整路径保持，根路径补 `/v1`，Anthropic 路径不匹配时抛错，用户信息、查询串、片段及外部 HTTP 均拒绝。显式授权的 loopback HTTP 可用。

```ts
expect(parseDestination("https://gateway.example/tenant/v1", "chat", false))
  .toBe("https://gateway.example/tenant/v1/chat/completions");
expect(() => parseDestination("http://gateway.example", "chat", true)).toThrow();
```

- [ ] 运行 `npm run test -- packages/core/test/endpoint.test.ts`，确认因缺少 `parseDestination` 而失败。
- [ ] 实现 `parseDestination(baseUrl: string, protocol: Protocol, allowLocalHttp: boolean): string`；精确拒绝包含 username/password、query、fragment 的 URL，仅允许 HTTPS 或明确打开选项的 loopback HTTP。测试覆盖 URL path prefix、完整 API path、协议与 path 不匹配、裸 host、`localhost`、IPv4 loopback、IPv6 loopback 和公有域名 HTTP。
- [ ] 再次运行 `npm run test -- packages/core/test/endpoint.test.ts`，预期全部 PASS；运行 `npm run typecheck` 和 `npm run build:core`。

```ts
type Protocol = "chat" | "responses" | "messages";
type Check = "fingerprint" | "pelican" | "billing";
type RunStatus = "running" | "partial" | "completed" | "failed" | "cancelled";
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Endpoint = {
  id: string; name: string; baseUrl: string; protocol: Protocol; model: string;
  credentialRef: string; allowLocalHttp: boolean; timeoutMs: number; rateCardId?: string;
  tokenizer: "o200k_base" | "cl100k_base" | "r50k_base" | "unsupported";
};
type EndpointDraft = Omit<Endpoint, "id" | "credentialRef"> & { id?: string };
type TargetSnapshot = {
  endpointId: string; name: string; host: string; protocol: Protocol; model: string;
  timeoutMs: number; rateCardSnapshot?: Json;
};
type Probe = {
  id: string; endpoint: Endpoint; prompt: string; stream: boolean;
  maxOutputTokens: number; temperature?: number;
};
type Completion = {
  text: string; usage?: Json; responseModel?: string; requestId?: string;
  finish: "complete" | "limited" | "unknown";
};
type WireRequest = {
  requestId: string; profileId: string; protocol: Protocol; url: string;
  timeoutMs: number; body: Json;
};
type WireResponse = {
  status: number; mediaType: string; requestId?: string; bodyText: string;
};
interface Platform {
  request(request: WireRequest, signal: AbortSignal, onProgress?: (receivedBytes: number) => void): Promise<WireResponse>;
  cancelRequest(requestId: string): Promise<void>;
  sealEvidence(profileId: string, value: Json): Promise<Json>;
  saveEndpoint(endpoint: EndpointDraft, newKey?: string): Promise<Endpoint>;
  listEndpoints(): Promise<Endpoint[]>;
  deleteEndpoint(id: string): Promise<void>;
  removeCredential(endpointId: string): Promise<void>;
  saveRun(run: RunRecord): Promise<void>;
  listRuns(): Promise<RunRecord[]>;
  clearRuns(): Promise<void>;
  exportFile(name: string, contents: string): Promise<"saved" | "cancelled">;
}
```

`RunRecord` 定义为 `schemaVersion: 1`、`id: string`、`check: Check`、`status: RunStatus`、`startedAt: string`、`finishedAt?: string`、`timeZone: string`、`targets: TargetSnapshot[]`、`version: string`、`parameters: Json`、`estimatedRequests: number`、`actualRequests: number`、`requests: RequestResult[]`、`evidence?: Json`。`RequestResult` 含 `id`、`endpointId`、起止时间、`elapsedMs`、`status: "success" | "error" | "cancelled"`、可选 `httpStatus`、`errorCode` 和 `completion`。`RunEvent` 以 `kind` 判别 `run-started`、`request-started`、`request-progress`（只含接收字节数）、`request-settled`、`run-finished`，附 `runId`、单调递增 `sequence` 和对应条目。URL 规则先匹配已知完整路径，非根目录当作前缀，bare host 补 `/v1`。将 loopback 白名单约束为规范化的 `localhost`、`127.0.0.1`、`[::1]`。

```ts
type RequestResult = {
  id: string; endpointId: string; startedAt: string; finishedAt: string;
  elapsedMs: number; status: "success" | "error" | "cancelled";
  httpStatus?: number; errorCode?: string; completion?: Completion;
};
type RunRecord = {
  schemaVersion: 1; id: string; check: Check; status: RunStatus;
  startedAt: string; finishedAt?: string; timeZone: string;
  targets: TargetSnapshot[]; version: string; parameters: Json;
  estimatedRequests: number; actualRequests: number;
  requests: RequestResult[]; evidence?: Json;
};
type RunEvent =
  | { kind: "run-started"; runId: string; sequence: number; estimatedRequests: number }
  | { kind: "request-started"; runId: string; sequence: number; requestId: string }
  | { kind: "request-progress"; runId: string; sequence: number; requestId: string; receivedBytes: number }
  | { kind: "request-settled"; runId: string; sequence: number; request: RequestResult }
  | { kind: "run-finished"; runId: string; sequence: number; status: RunStatus };
```

同一运行的 `runId` 固定，`sequence` 从 1 递增。
- [ ] 运行目标测试、`npm run typecheck` 和 `npm run build:core`，核对 ESM 产物没有 Node、React 或 Tauri 运行时引用。
- [ ] 提交 `feat: define relayprobe workspace and platform contracts`。

## Task 2 · 协议和可取消运行

**Files:** 创建 `packages/core/src/{protocol,sse,runner,report}.ts`、`packages/core/test/{protocol,runner,report}.test.ts`、`packages/core/test/fixtures/`、`packages/platform/src/memory.ts`。

**Interfaces:** `encodeProbe(probe: Probe): WireRequest`、`decodeCompletion(protocol: Protocol, response: WireResponse): Promise<Completion>`、`runProbes(input: RunInput, platform: Platform, signal: AbortSignal, onEvent: (event: RunEvent) => void): Promise<RunRecord>`、`projectReport(run: RunRecord, bodyPolicy: { responseText: boolean; svg: boolean }): RunRecord`。`RunInput` 含 `id, check, probes, version, parameters, retainBodies, timeZone`，类型分别为 `string, Check, Probe[], string, Json, boolean, string`。请求响应体先在原生侧限长、脱敏，再以 `bodyText` 交给协议解码器；解码后的 `Completion` 也先调用 `sealEvidence(profileId, completion)`，脱敏结果才可发给 UI、存储或报告。持久化按 `retainBodies` 投影，功能模块在证据完成后覆写同一 ID。

`Platform.request` 在收到 `AbortSignal` 后必须调用 `cancelRequest(requestId)`，请求成功、失败或取消后移除 listener。Tauri Channel 只转译单调递增的已读字节数，不传 raw chunks。

- [ ] 写三协议 JSON/SSE fixture，覆盖 UTF-8 和 CRLF 跨块、Anthropic 开始与结束 usage 合并、Chat 末尾 usage、Responses 完成或输出受限状态、非法 JSON、缺少终止帧、取消和无正文保存。检查 native 已按 profile secret 替换 raw body，且 completion text 或嵌套值中的密钥由 `sealEvidence` 脱敏。断言取消时只记录已经派发、成功结果仍在、`request-progress` 不包含模型内容。

```ts
expect(encodeProbe(probe).body).toMatchObject({
  model: probe.endpoint.model, input: [{ role: "user", content: "test" }], store: false,
});
expect(projectReport(run, { responseText: false, svg: false }).requests[0].completion?.text).toBe("");
```

- [ ] 分别运行 `npm run test -- packages/core/test/protocol.test.ts`、`npm run test -- packages/core/test/runner.test.ts`、`npm run test -- packages/core/test/report.test.ts`，确认断言失败。
- [ ] Chat 使用 `messages`、`max_completion_tokens`，流式加 `stream_options.include_usage`。Responses 使用 `input`、`max_output_tokens`、`store: false`。Messages 使用 `messages`、`max_tokens`。原生按 UTF-8 读取 SSE 到 `2 MiB` 上限；Rust 只向 UI 发送字节进度，完整正文在 native bridge 中跨块密钥脱敏后作为一次 `bodyText` 返回。协议 decoder 按行归并 `data:`，保留可见回答和 usage，忽略思考文本。全请求时限覆盖读流，终止/取消立即释放连接。执行器顺序派发，计数定义为已交给平台的请求，不自动重试。取消时停止派发；全失败为 `failed`，混合结果 `partial`，用户取消优先。HTTP 状态、异常类别和 request ID 经白名单处理。每个解码后的 completion、错误信息和 evidence 再通过 `sealEvidence(profileId, value)`，脱敏之后才能发给 UI、存储或报告。报告投影通过构造字段复制并递归去掉模块里的原始文本和 SVG。`projectReport(run, { responseText, svg })` 可分别允许模型原文与 Pelican SVG，不允许任一正文时以空字符串和不含原文的 SVG metadata 投影。
- [ ] 执行 `npm run test` 和 `npm run typecheck`，提交 `feat: normalize protocol responses and record cancellable runs`。

## Task 3 · 原生传输与凭据

**Files:** 创建 `apps/desktop/src/platform/desktop.ts`、`apps/desktop/src-tauri/{Cargo.toml,Cargo.lock,build.rs,tauri.conf.json}`、`apps/desktop/src-tauri/capabilities/default.json`、`apps/desktop/src-tauri/src/{lib,main,transport,vault,store,export}.rs`、`apps/desktop/src-tauri/tests/mock_transport.rs`。

- [ ] 使用 loopback mock 编写原生失败用例。测试重定向的目标端收到零请求、3 种协议的鉴权头、延迟头和停滞正文触发超时、取消关闭流、分段 SSE 正文回显密钥经原生跨块过滤后不会到达 renderer/历史。用替身凭据库断言不可用时端点保存报错；在 Windows 单独试写、重读、删除随机测试条目。
- [ ] 执行 `cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml`，在 Rust 环境已就绪时确认红灯。
- [ ] `send_probe` 按 profile ID 从原生存储读端点，由原生端重新从已保存的 base URL 和 protocol 构造目标地址；只接受 renderer URL 与构造地址完全相同的请求，并校验 body 的 `model` 与已保存 profile 一致，然后才读取凭据。更新 origin 时强制重新输入密钥。使用 Tauri 2、`reqwest`、`serde`、`rusqlite`、Rust `keyring` crate、Tauri dialog plugin 和 tokio；Cargo.toml 约束兼容主版本，提交 Cargo.lock，CI 使用 `cargo test --locked`。`reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).no_proxy()` 建直连客户端，以 request ID 绑定取消任务，Tauri Channel 在请求期间只发送已读字节数；完整响应读入 2 MiB 限长缓冲后，原生跨块 UTF-8 过滤器先移除 profile secret，再作为最终 command response 返回。Windows keyring 实际测试 Credential Manager 后端；Tauri commands 无读取密钥接口。`seal_evidence(profileId, value)` 对 JSON 字段和值递归替换 profile secret 并返回封存副本，禁止将未脱敏的解码正文交给 renderer。持久化、导出采用有限字段投影并再次封存，拒绝读取失败时不降级。SQLite 放应用目录，用事务保存端点、rate card 与历史；凭据保存与端点配置失败时撤回新条目，删除失败允许重试。文件写入只通过原生保存对话框。权限仅覆盖主窗口所需命令和本机资源。
- [ ] 运行原生测试、`npm run typecheck`。检查测试临时目录与 spy 输出均不包含 `test-secret-relayprobe`。提交 `feat: add native request bridge and Windows secure storage`。

## Task 4 · 可操作的工作台

**Files:** 创建 `apps/desktop/src/platform/browser-fixtures.ts`、`apps/desktop/src/views/{Workbench,EndpointEditor,History,Settings}.tsx`、`tests/e2e/workbench.spec.ts`、`playwright.config.ts`。修改根 `package.json` 加 `dev`、`test:e2e`、`build:web`、`desktop:dev`、`desktop:build`。

- [ ] 使用 `npm install --save-dev @playwright/test` 安装 Playwright。写浏览器测试，从空工作台创建目标、切换三种协议、保存、打开历史。测试 fixture 模式下移入工作台不会执行请求，明确点击确认才发出模拟请求；普通网站启动保持真实平台不可用的可见状态。
- [ ] 执行 `npm run test:e2e -- tests/e2e/workbench.spec.ts` 确认红灯。
- [ ] 建导航、端点管理和共享确认对话框，采用 `showRunPreview({ check, targets, requests, estimatedCost: { currency, amountMicros, complete } | null })`。首屏展示活动端点、最近运行和模块状态。桌面侧栏在窄屏收进导航栏；状态和运行结果用密集行布局，图标操作含辅助名称，与按钮尺寸固定的 Lucide 图标配合。动作之外的文字限于字段名、状态、证据边界和错误，不创建描述功能的说明卡或营销段落。短动画按 `prefers-reduced-motion` 移除。测试版的模拟请求只通过显式 Vite 测试入口启用，发布原生版注入 desktop adapter。
- [ ] 执行 `npm run test:e2e -- tests/e2e/workbench.spec.ts`、`npm run build:web`。在 Windows 使用 loopback fixture 做原生端点保存和取消检查，提交 `feat: build endpoint workbench and execution controls`。

**Phase gate:** `npm run test`、`npm run typecheck`、`npm run build:core`、`npm run build:web`、Playwright 和 Windows 原生测试都记录各自结果。创建端点与模拟请求流程可以独立验收，真实计费 API 留给用户主动执行。
