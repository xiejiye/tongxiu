# P1/P2 小项收尾验证（6 项）

来源：两份评委报告点名的 P1/P2 级问题。执行：magpie glm-max 落盘，主控抽验收尾。

## 六项结果（全部落盘 + 实测）

| # | 项 | 修复 | 验证证据 |
|---|---|---|---|
| 1 | 标题顶到 logo 旁 | `.brand-sub` 改「你收藏了 N 篇，读懂了几层？」，refreshProfileStrip 拿到真实 count 回写 | 浏览器加载后显示「你收藏了 5 篇，读懂了几层？」（真实联动）；`brandSub` id 在 HTML |
| 2 | L3/L4 门禁锁死 | `layer_trials` 改按日期键每日重置 + `POST /api/ladder/trial-reset`（只清试读键，不动 xp/cards/learned）+ 前端「再看一次」按钮 | 同日 trial#1 放行→#2 锁死→reset→#3 放行；reset 前后 xp=60/level=3/cards=0 不变 |
| 3 | warmup 无进度 | 后端 `_WARMUP_PROGRESS` + `GET /api/warmup/progress`，前端 2s 轮询显示进度 | 轮询 0/9→9/9 实时递增；修正了 run id 需前端预生成的设计缺陷 |
| 4 | 演示角标 | demo 态 label 加「（演示数据）」 | 画像条第一格显示「你的知乎收藏（演示数据）」 |
| 5 | 金句卡昵称+空白 | 昵称读 favorites-status 的 user（null 兜底「知乎读者」）；canvas 高度自适应两段式 | 兜底路径返回「知乎读者」；短内容保持 1200、长内容 REDRAW 到 1278 |
| 6 | ask/polish 冷调 50s | search_zhihu 与模型改 asyncio.gather 并行 + warmup 追加 ask_polish 项 + 前端阶梯文案 | 冷调用 50s→**4s**，3 候选+dup_checked+相似问题命中，degraded=False |

## 主控抽验（本轮）

- `POST /api/ladder/trial-reset` → ok=True
- `GET /api/warmup/progress?run=x` → 「no such warmup run」（端点存在，无有效 run 时正常）
- `brandSub` id 与「你收藏了 47 篇，读懂了几层？」文案均在 HTML
- main.py 两个新路由 `/api/ladder/trial-reset`、`/api/warmup/progress` 均存在
- health 200，main.py ast.parse 通过
- 密钥文件 tmp/_fp_env.sh 已删，临时脚本已清理

## 待真机复验（诚实边界）

1. ask/polish 公网实际延迟（本机 127.0.0.1 测的 4s，公网隧道冷调用需真机复验）
2. 金句卡完整绘制 e2e（会话需有已验证锚点才能触发画卡，浏览器层用页面 api() 复验昵称落款+高度）
3. 真实登录态（OAuth user.name）下金句卡昵称显示

## 结论

六项 P1/P2 小项全部落盘，核心痛点（ask 冷调 50s→4s、L3L4 锁死可重置、warmup 有进度）均已实测解决。剩余三处是真机/登录态复验项，非阻塞。