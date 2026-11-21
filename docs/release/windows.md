# Windows 构建

构建需要 Windows x64、Node.js 24、Rust MSVC、Visual Studio C++ Build Tools 和 WebView2。Tauri 构建 MSI 时使用 WiX，还需要启用系统的 VBScript 组件。

```powershell
npm ci
npx playwright install chromium
npm run verify:core-boundaries
npm run typecheck
npm test
npm run test:e2e
npm run build:core
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
npm run desktop:build
```

安装包位于 `apps/desktop/src-tauri/target/release/bundle/msi/`。本地构建生成未签名的 MSI。

## 本机验收

```powershell
node scripts/windows-smoke.mjs
Get-FileHash apps/desktop/src-tauri/target/release/bundle/msi/*.msi -Algorithm SHA256
```

验收脚本启动发行版程序和本机模拟 API，覆盖确认前零请求、模型指纹、鹈鹕安全预览、计费用量与历史详情。脚本运行结束时删除临时端点和凭据，运行摘要保留在本地历史。脚本也接受从 MSI 提取的 `relayprobe.exe` 路径作为参数。

通过报告页清除运行记录，在设置页删除凭据，或在工作台同时删除端点档案和凭据。历史和端点数据位于 `%APPDATA%\com.relayprobe.desktop\relayprobe.sqlite`，API 凭据位于 Windows 凭据管理器。

## 本地构建记录

`0.1.0` x64，2026 年 11 月 22 日。通过 97 项 Vitest 测试、11 项 Playwright 浏览器测试、4 项 Rust 原生测试。MSI 解包后，WebView2 原生界面通过本机模拟 API 验收，共发送 7 次环回请求。安装升级和卸载流程待在独立 Windows 环境中验证。

`RelayProbe_0.1.0_x64_en-US.msi` SHA-256：`F6A972E662CB003681158246D68A96EE78D749C75C0BB39355D36E9D0649CC9B`。
