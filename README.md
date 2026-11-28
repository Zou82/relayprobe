# RelayProbe

RelayProbe 是一个在 Windows 和 Android 本机运行的 API 中转站核验工作台。支持 Chat Completions、Responses 和 Messages 兼容端点。

- **模型指纹**支持选择 1–50 条固定挑战，默认三条；按端点并发上限请求并生成一份候选排名。只有原默认三题且全部有效时提供已校准的闭集概率与声明核验，其他配置仅排名、不自动核验。可以手动发起第二轮复测。
- **鹈鹕对照**向选中的端点发送经典“鹈鹕骑自行车”SVG 题，可并排查看两个端点的安全预览与源码，由用户自行比较作品。
- **计费核验**通过三档输入查看服务端 usage、本地可见输入估算、费率复算和余额或 CSV 对账证据。
- **报告**按模块、状态或端点筛选运行，支持 JSON 和 Markdown 导出。默认只保留元数据和结构化证据。

## 本地运行

在 Windows 上准备 Node.js 24、Rust MSVC、C++ Build Tools 和 WebView2。

```powershell
npm ci
npm run desktop:dev
```

安装包构建和原生验收步骤见 [Windows 构建说明](docs/release/windows.md) 和 [Android 构建说明](docs/release/android.md)。产品设计见 [RelayProbe 产品规格](docs/superpowers/specs/2026-11-21-relayprobe-product-design.md)。参考库来源与许可证见 [Vendor 说明](vendor/VENDOR.md)。

本项目及 vendored 上游代码均使用 MIT 许可证。
