# RelayProbe

模型指纹归因引擎：给定一个 OpenAI / Anthropic 兼容端点的
`base_url + api_key + model`，通过可复现的输出分布、分词器差分和能力侧信号，
判断实际后端最一致的模型家族与版本，并返回置信度和证据链。

## 当前状态

项目处于方案落地前的初始化阶段。产品方案、信号设计、融合算法、验收线和里程碑见
[模型指纹归因引擎-方案.md](./模型指纹归因引擎-方案.md)。

算法和参考库基线已按方案固定在
[vendor/lm-detector](./vendor/lm-detector)，来源、许可、提交号、数据体积和校验注意事项见
[vendor/VENDOR.md](./vendor/VENDOR.md)。

## 计划中的结构

```text
apps/desktop/          Tauri 2 + React 桌面壳
packages/engine/       协议适配、采集、特征、融合、拒识和报告
packages/bank/         参考库加载与校验
packages/schema/       证据与报告类型
vendor/lm-detector/    上游算法与参考库基线
```

## 开发原则

- 结果是封闭参考库中的归因排序，不把“最像”表述成绝对身份认证。
- 每次判断回带参考库提交号、构建时间和实际请求数，保证可复现。
- API key 只由引擎进程处理；报告只记录必要的主机信息。
- 上游算法与数据按固定提交使用，适配代码放在 `packages/` 中。

## 许可证

本项目使用 MIT 许可证。`vendor/lm-detector` 保留其上游 MIT 许可证和版权声明。
