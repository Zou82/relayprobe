# vendor/lm-detector · 来源与处置说明

本目录是上游项目 `lm-detector` 的浅克隆（shallow clone），作为本项目**指纹归因引擎的算法与参考库基线**。

## 来源

| 项 | 值 |
|---|---|
| 上游仓库 | https://github.com/Ikaleio/lm-detector |
| 许可 | MIT（仓库根 `LICENSE`；注意根 `package.json` 的 `license` 字段为空，以 LICENSE 文件与 GitHub 元数据为准） |
| 克隆提交 | `70159b7536a2ceb55c478c8c9472da81d3627e59` |
| 提交日期 | 2026-11-19 |
| 提交说明 | `feat(data): add Hy4 and Hy4 Flash from Tencent` |
| 抓取时间 | 2026-11-21 |
| 克隆方式 | `git clone --depth 1`（无历史，仅 HEAD 工作树） |

## 体积处置

上游 HEAD 工作树约 2.1 GB，其中 `data/collections/` 占 **2.0 GB / 12,042 个文件**（逐模型、逐环境、逐 query 的原始入册样本，形如 `data/collections/<model>-<provider>-<protocol>-<effort>-<date>/attempts/query-01/0001.json`）。

引擎运行时不需要原始样本，只有重建库/重训才要，因此用稀疏检出剔除：

```bash
git sparse-checkout init --no-cone
printf '/*\n!data/collections\n' > .git/info/sparse-checkout
git read-tree -mu HEAD
```

剔除后目录 **104 MB**（`.git` 55 MB + 工作树 ~49 MB），`git status` 干净。

需要原始样本时还原：

```bash
git sparse-checkout set --no-cone '/*'
git read-tree -mu HEAD
```

## 保留下来的关键文件

| 文件 | 大小 | 用途 |
|---|---|---|
| `data/unified_bank.json` | 16.2 MB | **参考库本体**：75 个模型 / 16 家厂商 |
| `data/unified_reference.jsonl` | 19 MB | 汇总参考样本（归因与复算用） |
| `data/shared_detector.bin` | 5.2 MB | 共享检测器（训练产物） |
| `data/enrollment-suite.json` | 152 KB | 固定采样挑战套件（入册协议） |
| `data/tokenizer_bank.json` | 84 KB | 分词器库（S4 层现成数据） |
| `shared/` | 285 KB | TS 算法核心：`fingerprint-core.js`、`detection.ts`、`shared-detector.ts`、`tokenizer-posterior.ts`、`reference.ts`、`sample-distribution.ts`、`detector-codec.ts`、`completion-request.ts` |
| `cli/` | 246 KB | `fpd` CLI：`detect` / `sample` / `enroll` / `retrain` / `tokenizer` |
| `sdk/` | 944 KB | TS / Rust / Go / Python 四种 SDK |
| `docs/content/docs/` | — | 原理、数据格式、部署、免责声明源文件 |

## 参考库实测参数（来自 `data/unified_bank.json` 自身）

```
schema            robust-number-fingerprint-bank
built_at          2026-11-19T05:26:09+00:00
method.name       Ordered-block + nuisance-Hellinger
method.range      [1, 355]     alpha 0.5     ordered_block_weight 0.25
parser            longest digit run; alphabetic separators split runs
probability       uniform-prior softmax（per-response z-score 融合后取均值）
models            75
providers         16（Alibaba Anthropic Claude-Platform-on-AWS DeepSeek Google
                  Google-AI-Studio Meta Minimax Moonshot Novita OpenAI Seed
                  Tencent Xiaomi Z.AI xAI）
recommended_queries 3      minimum_valid_numbers 80
校准            1 问 β=3.070 CV=72.8%(n=6973)
                 2 问 β=4.324 CV=83.7%(n=3369)
                 3 问 β=4.891 CV=86.9%(n=1025)
```

模型覆盖样例：`claude-opus-5.5 / sonnet-5.5 / haiku-5.5 / fable-5.x`、`gpt-6-sol/terra/luna/astra`、`gpt-5.4–5.6`、`gemini-3.5–3.8`、`deepseek-v4 / v4.1`、`qwen3.8-*`、`glm-5.2 / 5.3`、`kimi-k3 / k3.1`、`grok-4.5–4.7`、`seed-2.x`、`mimo-v2.x`、`hy4`、`muse-spark`。

## 校验与已知坑

1. **`reference_sha256` 不是自校验**。bank 顶层有 `reference_sha256: 2d9f091d…`，但它与仓内任一文件的实际哈希都不一致（`unified_reference.jsonl` = `ff5a9463…`、`shared_detector.bin` = `a55d4bb2…`、bank 自身 = `a3b92e28…`）。它指向的是构建时的上游参考数据集，不是随包发布的文件。**别拿它当完整性校验**，用 git commit SHA 钉版本。
2. **npm 包与仓库的 bank 字节不同、语义一致**。`lmfpd@0.0.1795066802393` 包内 `data/unified_bank.json` 为 15,122,717 B，仓库 HEAD 为 16,157,158 B，但两者 `built_at` 相同、都是 75 模型 / 16 厂商。以仓库为准。
3. **仓库根 `package.json` 无 `license` 字段**，MIT 依据是 `LICENSE` 文件本身。
4. 上游用 Bun 跑（`package.json` scripts 全是 `bun run …`），Node ≥22 亦可，但 `cli/` 里有 `.tsx`（ink TUI），嵌入我们引擎时只取 `shared/` 与 `data/`，不要连着 TUI 一起打。

## 本地补丁

除稀疏检出外，`shared/shared-detector.ts` 支持在一次评分中复用同一样本的特征和参考距离，避免留一稳定性检查重复计算。评分公式、参考数据和校准保持不变。升级上游时重新应用并验证该补丁。
