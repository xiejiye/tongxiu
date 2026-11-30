# play5 Sprint 1（P0：⑤侧栏三区整理 + ③磨评论 + ④观点场盘点）实现与真跑验证

> 服务：127.0.0.1:8000 · 分支 main · 验证脚本：`work/play5_test.py`
> 范围：严格按 `work/play5_plan.md` Sprint 1 —— 只做 P0 三件（三区侧栏 / 磨评论 overlay / 观点场三档诚实降级）；
> Sprint 2（写成回答 answer/frame + 问个好问题 ask/polish）与 Sprint 3 本轮不做，未新增任何提问/四格代码。
> 状态：**实现进行中，本文件随真跑进度更新。**

## 0. 改动清单（计划）

| 文件 | 改动 |
|---|---|
| `server/zhihu_cli.py` | 新增 `search_zhihu()` / `question_answers()` 包装（诚实失败返回，沿用 `_run` 假成功修正） |
| `server/main.py` | `/api/comment/polish`（三人格声线 + 语气自评 + 侮辱词拒 + 无摘要诚实拒）+ `/api/discuss/panel`（三档路由 + 聚类 + 诚实标签 + 10 分钟缓存 + 三人格读法提示） |
| `web/index.html` | 侧栏三区重构（01 此刻 / 02 认知资产 / 03 进阶工具）+ 磨评论 overlay + 观点场 overlay + 速览层两个新入口 |
| `web/persona-text.js` | 三人格「盘点读法提示」+ 评论语气标签（零模型文案） |
| `work/play5_test.py`（新增） | 真跑验证：httpx 直驱 + 单元级三档路由 + Playwright 1440/820/390 三档布局 |

## 1. 真跑验证

（待填：侧栏三档布局 / 磨评论三声线 / 盘点三档降级 / 套件基线）

## 2. 红线复核

（待填）

## 3. 重启规程

（待填）

## 4. 提交

（待填）
## Sprint1 主控收尾补记（2026-11-30 21:10）

- 安全：已销毁 tmp/_p5env.sh（含密钥）及 PEB 中间产物；密钥未入库未打印
- 测试夹具修正：C 档题名由生僻字改为随机串 xkq9v7z2m4p8w3j6（生僻字被搜索真实命中导致假失败）→ **109/109**
- 三档诚实降级复验：A question_answers（CLI 字段实测）→ B search(+相关性闸) → C 随机串题 100% 落 data_mode=empty + 诚实文案（搜索档文案无「评论区」三字断言在）
- 磨评论：三声线互异+特征词、无摘要 need=excerpt、想骂作者 need=neutral（不代发、复制通道只在）
- 侧栏三区：01此刻/02认知资产/03进阶工具；星图+技能树零滚动可见；1440/820/390 三档断言过
- 回写判据 _publish_gate 抽查未动
