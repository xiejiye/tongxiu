# 认知修炼系统 · 人格深度优化 P2 实施验证报告

**实施日期**：2026-11-30
**实施范围**：work/persona2_plan.md P2 清单全部 4 项 + P1 §3.2 遗留的同伴脑补收口
**实施者**：Developer Agent
**状态**：实施完成，在线验证进行中（本文件随验证进度更新）

---

## 一、P2 逐项实施清单

### P2.1 锚点触发抽卡（稀有度=层级）✅
- **文件**：`server/main.py` 验证通过分支（+20 行）；`web/index.html`（addCard / restoreFromServer / freeChat 三处小改）
- **改动**：
  - 每验证通过 1 个锚点抽 1 张卡：`SESSION["anchor_draws"]` 记录（topic/layer/rare/rarity/at，最多 30 条），流式追加 `🎴 锚点抽卡：「话题」认知卡 · 稀有度名`。
  - **稀有度=认知层级，不随机**：L1→精修 / L2→罕见 / L3→史诗 / L4→传说（前端 RARITIES 下标 1-4；凡品留给普通卡）。与 badges.py「稀有度由难度自然产生，不靠随机」同一哲学。
  - P1.5 建的对话锚点技能卡带上 `rare` 字段；同话题卡已存在时稀有度只升不降。
  - 前端：`addCard(title, rows, rareIdx)` 优先用服务端稀有度（不再随机）；freeChat 检测到 🎴 → 重建技能卡 + 弹出卡面（showCardOverlay）。
  - **幂等**：抽卡在 pending_anchor 验证通过分支内，弹出后本分支不会再进。

### P2.2 锚点洞察链（多锚点跨篇连线）✅
- **文件**：`server/insight.py`（新增 `anchor_chain_candidates`，+20 行）；`server/main.py`（验证通过分支 +18 行、新增 `_anchor_chain_bg` +22 行）
- **改动**：
  - `insight.anchor_chain_candidates(learned)`：只数 **verified=True** 的锚点，话题非空、非「通用认知」，≥2 个**不同话题**才返回（跨篇，不是同篇重复）。判据保守，宁缺毋滥。
  - 验证通过分支：候选凑齐 → 流式追加 `🔗 「A」和「B」你都站住脚了——这两篇背后可能是同一条结构…`，并 `asyncio.create_task(_anchor_chain_bg(learned))` 后台连线。
  - `_anchor_chain_bg` 复用现成 `engine_insight_chain(backend="free")`，缓存键与 `/api/insight/chain` 的 learned 键**完全一致** → 算好后那边秒开（cached）。与 `_prewarm_chain` 同一后台模式（create_task 拷贝上下文，会话绑定不丢）。
  - **幂等**：`SESSION["anchor_chain_pairs"]` 记录已触发的话题对，每对只触发一次。

### P2.3 人格切换带状态 ✅
- **文件**：`server/main.py`（新增 `_persona_handoff`，+45 行；`/api/chat` 注入链调用）
- **改动**：
  - `/api/chat` 探测当前人格（system 文案），与 `SESSION["last_free_persona"]` 比对；**真的换了人格且有真实认知状态**（learned 非空）时，给新人格 system 注入〈交接〉：他刚从「X」过来、在「话题」上已站到第 N 层（ladder.DEPTH_LAYERS 层名）、复述通过过哪句主张、别让他重复爬已站住的层、别把「层」字说出口。
  - **幂等**：〈交接〉标记检测；探测人格前先剥掉自己注入过的〈交接〉后缀（后缀含上一个人格名字，不剥会在幂等重入时误判当前人格——单测实测踩到并修复）。
  - 无认知状态不注入；同人格不注入；层级语义复用 ladder.py，不另起一套。

### P2.4 度量面板（与 /api/event 埋点合并）✅
- **文件**：`server/main.py`（`_pm_bump` + `_TEMPLATE_LINES` + 各机制触发点计数 + `/api/persona/stats`、`/api/persona/metrics` 两端点，约 +110 行）；`web/index.html`（freeChat/setPersona 两处 track 埋点）
- **改动**：
  - 后端机制计数器 `SESSION["persona_metrics"]`（只累加、不存内容，与 track_event 同边界）：turns / replies / reply_chars / anchors_offered / anchors_verified / verify_fails / promotions / fallback_sir / fallback_buddy / fallback_lover / fallback_cite / template_hits / fabrication_flags / draws / chain_triggers / chain_ready / handoffs。
  - **模板探测**（H2 判据「兜底句原样出现=模板化」）：`_TEMPLATE_LINES` 收录全部兜底句池静态样本（先生轻问句 3 + 四层池 9 + 恋人 3 + 同伴 3）；程序补的或模型自己背出来的，只要原样出现就计一次 template_hits（每轮至多一次）。
  - **脑补探测**：`_ungrounded_memory_claim` —— 回复宣称「我记得你之前说…」且无依据（上文无历史用户消息、会话无 user_facts/stuck_points/rituals 记录、宣称篇名不在他亲口话里；**收藏清单不算依据**，比对前标点归一）→ fabrication_flags +1。只探测计数，不改写已流出文本；预防靠注入规则 + 兜底门控（见 §二）。
  - 前端埋点合并：freeChat 发 `free_chat_send`、setPersona 发 `persona_switch`（走既有 /api/event，只记动作不记内容）。
  - **端点**：`GET /api/persona/stats`（任务建议名）与 `GET /api/persona/metrics`（方案 P2.4 点名）同一数据；try 包裹防崩。返回 counters（机制计数）+ derived（派生率）+ events（前端埋点）+ draws（最近抽卡）。
- **验收口径**（对应方案 C3.2 / H1 / H2，写进端点 docstring）：
  | 指标 | 计算 | 目标 |
  |------|------|------|
  | 信息密度 info_density | anchors_offered / turns × 10 | ≥2 |
  | 验证成功率 verify_rate | anchors_verified / (verified+fails) | ≥0.7 |
  | 推进率 promotion_rate | promotions / anchors_verified | ≥0.2 |
  | 模板感率 template_rate | template_hits / replies | ≤0.2 |
  | 脑补数 fabrication_flags | 无依据记忆宣称次数 | =0 |
  | 字数探测 avg_reply_chars | reply_chars / replies | 观测值（E2.1 短但不限死） |

### P2 衔接 · 同伴脑补收口（P1 §3.2 遗留）✅
- **文件**：`server/main.py`（`_inject_fav_manifest` 追加一句、恋人兜底门控、`_ungrounded_memory_claim` 探测）
- **根因**：模型把【收藏清单】脑补成用户说过的话（「我记得你之前说想读那篇《…》」——用户没说过）；恋人兜底池第一句「我记得你当时也这么说过」在无卡点记录时本身就是程序脑补。
- **改动**：
  1. 收藏清单注入块追加规则（原有篇名校验铁律一字不动）：「清单只说明他收藏过这些篇，不代表他说过想读、读过或喜欢哪篇——不许把清单里的篇名说成『你之前说/你上次说/我记得你说』；只有【上文】里他亲口说过的才算他说过。」
  2. 恋人兜底池第一句**门控**：仅当 `stuck_points` 真有他亲口说的卡点时才进候选池；句池文案不改，只门控候选资格。
  3. 服务端脑补探测计数（见 P2.4），收口效果可量化验收。

### 护栏确认（红线全部未动）
- `_auto_sync_once` / demo 保护 / `fav_source` 三态：未改一行。
- `_TRACK_GUARD` 赛道落点、`_IRON` AI 腔判据、`_remember_facts` 反编造、reffav 注入规则：未改。
- `_inject_fav_manifest` 的「只能引用清单篇名」铁律原文保留，只**追加**反脑补一句。
- P0 锚点机制（提取/验证/每 5 轮触发）、P1 全部机制（分层问题池/卡点记忆/升层/建卡）：未改，只在 P2 要求的衔接点扩展（验证通过分支追加抽卡/洞察链；兜底池门控）。
- 三个既有套件判据一行未改。

---

## 二、机制定点验证

### 2.1 离线单测（work/p2_unit_test.py）：23/23 通过
覆盖：
- P2.2 跨话题候选判据（单话题不触发 / 两话题触发 / 未验证不算 / 通用认知排除 / 去重 / 空列表）6 项
- 脑补探测（单轮+清单篇名=脑补 / 无宣称不报 / 篇名在亲口话里=有据 / 篇名在卡点记录里=有据（标点归一）/ 无篇名+单轮无记录=脑补 / 有历史不报）6 项
- P2.3 交接（首次记录 / 无状态不注入 / 切换注入含层名与复述记录 / 幂等 / 幂等不重复计数 / 同人格不注入 / 再切恋人也带状态）7 项
- P2.4 计数累加 / 探测样本覆盖先生四层池 / 探测样本含恋人与同伴兜底 3 项
- 另：P2.1 稀有度映射由在线验证 §2.2 覆盖（rare 字段与 🎴 文案）

```
P2 机制单测：23/23 通过
```

**单测抓出并修复的两个真 bug**：
1. `_persona_handoff` 注入的后缀含上一个人格名字（「先生」），幂等重入时人格探测误判 → 污染 last_free_persona。修复：探测前剥掉〈交接〉后缀。
2. 脑补探测篇名接地比对未做标点归一（用户卡点记录「…破局」vs 标题「…破局?」）→ 有据误判为脑补。修复：比对前归一（同 insight.queue_add 的 norm）。

### 2.2 在线机制验证（work/p2_live_test.py，真实服务）
（待跑完填入：A 收口 / B 抽卡 / C 洞察链 / D 交接 / E 度量数字增长）

---

## 三、套件结果
（待跑完填入：persona_stress 9/9、persona_diff 7/7、free_chat 6/6、PX_ROUNDS=40）

---

## 四、改动文件与 Git 提交
（待提交后填入）

| 文件 | 改动 |
|------|------|
| server/main.py | P2.1 抽卡 + P2.2 触发/后台链 + P2.3 交接 + P2.4 计数/探测/端点 + 脑补收口 |
| server/insight.py | P2.2 anchor_chain_candidates |
| web/index.html | P2.1 稀有度渲染/弹卡 + P2.4 两处埋点 |
| work/p2_unit_test.py / p2_live_test.py | 新增验证脚本 |
| work/personaP2_verify.md | 本报告 |
## 附：官方收尾实测（2026-11-30 15:35，由主控补完）

- 重启后 health 200，`_sys_marker_guard` 已在运行中生效
- p2_live_test.py（在线版）：A收口=True B抽卡=True C洞察链=True D交接=True E度量=True
  （turns 17 · verify_rate 1.0 · promotion_rate 0.333 · template_rate 0.0 · info_density 1.76 · handoffs 1 · chain_ready 1）
- 套件回归：persona_stress 9/9 · persona_diff 7/7 · free_chat 6/6
- PX_ROUNDS=40 压测：120 轮 2 条问题（全部 M 判据级；基线 8 → 2）
- 脚手架已清理（tmp/p2_dbg.py / extract_inline.py / inline_check_0.js），证据 tmp/p2_live.json 保留
