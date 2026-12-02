# magpie 模型池分派策略（2026-12-02 实测定版）

来源：实测 127.0.0.1:3425/v1/models（142 模型）+ 逐组 chat 实测延迟。

## 全部 11 路由组实测（✅ 全可用）

| 路由组 | 延迟 | reasoning | 背后 | 定位 |
|---|---|---|---|---|
| `group/ds-pro` | 3.0s | ✅ | deepseek-v4-pro（1M ctx） | **最强·总司令** |
| `group/glm-max` | 2.8s | ✅ | GLM 最强档（1M ctx） | 强·复杂执行 |
| `group/qwen` | 3.2s | ✅ | 千问（含 deepseek-v4-pro） | 强·复杂执行 |
| `group/kimi` | 2.6s | ✅ | Kimi K3 | 中·备用 |
| `group/doubao` | 2.3s | ✅ | 豆包 Seed | 中·备用 |
| `group/minimax` | 2.5s | ✅ | MiniMax-M3 | 中·备用 |
| `group/ds-flash` | 2.6s | ✅ | deepseek flash | 快·单点执行 |
| `group/all-free` | **1.9s** | ✅ | 智谱 GLM（额度最大 300万/天） | **最快·批量头号** |
| `group/step` | 1.7s | ✅ | 阶跃 Step | 快·单点执行 |
| `group/fast` | 2.2s | ✅ | workbuddy-ai | 快·单点执行 |
| `group/kanshan` | 4.0s | ❌ | 小浣熊（无 reasoning） | 慢·最后备用 |

## 分派规则（每次派 Task 按此选 model）

1. **最难最复杂**（架构决策、方案设计、终审、跨模块重构）→ `group/ds-pro`
2. **复杂执行**（多层代码改动、棘手 bug 修复）→ `group/glm-max`（优先）或 `group/qwen`
3. **快速执行**（单点修改、测试脚本、批量接线）→ `group/all-free`（最快）或 `group/ds-flash` / `group/step`
4. **批量评审/归纳**（读日志、打分、分类、几百轮对话扫描）→ `group/all-free`（额度最大）
5. **备用池** → kimi / doubao / minimax / kanshan

## 关键坑（踩过，必守）

- **reasoning 模型 max_tokens 必须 ≥ 1024**：group/fast、group/step、glm-max、ds-pro 等都是推理模型，
  max_tokens 给 16 会 content=null（思考吃满 token，正文没开始）。混元同款坑。
- **限流**：WorkBuddy 每号 8 req/min、2 并发（有真实封号先例）。批量任务串行 + 间隔 ≥1s，别并发打爆。
- **Alma 默认模型 = group/all-free**（最快最省，日常默认）。
- 用 httpx 调 3425 时 `trust_env=False`（本机挂了 Clash 代理，走了会 ProxyError）。

## provider id

magpie 的 Alma provider id = `mwht3oqix9yi2506sq9`。
Task 模型参数格式：`mwht3oqix9yi2506sq9:group/ds-pro` 等。
