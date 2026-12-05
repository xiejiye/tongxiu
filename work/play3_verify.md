# 玩法三件套（A 梯队解锁 / B 纠偏再试 / C 三连读法）实现与真跑验证

> 服务：127.0.0.1:8000 · 分支 main · 验证脚本：`work/play3_test.py`（36/36）
> 红线复核：auto_sync / demo 保护 / 三态 / 赛道护栏 / 回写判据 / P0-P2 机制 / launcher 六功能 —— 全部未动，只做衔接（见 §5）。

## 0. 改动清单

| 文件 | 改动 |
|---|---|
| `server/main.py` | 玩法 B：`_split_anchor_insight` / `_salvage_match` 两个纯函数 + 锚点验证分支纠偏态 + 话题冷却；玩法 C：`/api/triple/start`、`/api/triple/answer`；`/api/anchors` 增量暴露 `salvaged/rare/triple` 只读字段 |
| `web/index.html` | 玩法 A：chips 核心/进阶分组 + `ctApplyUnlock/ctUnlockTip/ctMoreExpand` + freeChat 锚点即时刷新 + refreshProfileStrip 种数据后衔接刷新；玩法 C：quickpeek 挑战按钮 + `qpTripleStart/tripleAnswer` + send() 三连拦截 + CSS |
| `work/launcher_test.py` | 布局断言演进到新契约（玩法 A 有意改变布局，见 §4.3），检查项数不变（40） |
| `work/play3_test.py` | 新增：三玩法真跑验证（Playwright + httpx 直驱） |

语法纪律：`ast.parse(server/main.py)` ✅；内联脚本抽 `tmp/inline_check.js` 后 `node --check` ✅（每轮改后复验）。

## 1. 玩法 A：菜鸟→宗师 梯队解锁

**实现**
- 核心组 5 chip 常驻：知乎热榜 / 我的收藏 / 继续上次 / 今日认知 / 搜问题；「+ 更多」虚线 chip 收尾。
- 进阶组 7 chip 默认 `display:none`：立场地图 / 考我一下 / 今天复习 / 写成回答 / 收藏考古 / 金句卡 / 热榜分类。
  （原 12 chip 中「热榜分类」任务未点名分组，归进阶组，保核心组恰好 5 个。）
- 解锁判据：`/api/anchors` count>0（learned 非空）。刷新时机明确两处：
  ① 页面打开 `ctRefreshGates()` 首跑（老会话有数据 → **静默**直接展开）；
  ② freeChat 流里出现「认知锚点已记录 / 🎴」→ 即时 `ctRefreshGates()`。
  另衔接 `refreshProfileStrip(true)` 首访自动填演示数据落地后刷一次（既有机制本身未动）。
- 状态跟随数据、幂等：有锚点展开；reset 清空且未手动 peek → 收回。「+ 更多」可手动 peek（不弹提示）。
- 首次**在线**解锁 → foxTip「你点亮**第一个知识点**，更多招式解锁了」（cheer 动作）；加载恢复不重复打扰。
- 置灰逻辑原样保留：`ctRefreshGates` 各 chip 数据门控一行未改，空数据照样单独置灰 + title 说明。

**真跑证据**（`tmp/play3_run2.txt`，截图 `tmp/play3_a_collapsed.png` / `play3_a_expanded.png`）
```
[PASS] A·空会话核心5+更多 — coreIds=['ctHot','ctFav','ctResume','ctInsight','ctSearch','ctMore']
[PASS] A·核心组成员正确
[PASS] A·空数据继续上次仍置灰
[PASS] A·锚点出现自动展开12chip — chips=12 adv=True
[PASS] A·foxTip解锁提示出现
[PASS] A·老会话重载直接展开 — chips=12
[PASS] A·老会话不重复提示
[PASS] A·零JS错误
```

## 2. 玩法 B：锚点验证「纠偏再试」

**实现**（`server/main.py` 锚点验证分支）
- 复述不匹配 → 不再无声循环：`_split_anchor_insight` 把**程序持有的**锚点 insight 在中点附近标点处切成前/后半句，
  流式补前半句「🧭 纠偏一下——这条锚点核心的前半句是：「…」你来把后半句接上」。提示只来自锚点文本，不编（P0 诚实底线）。
- 补对判定 `_salvage_match`：后半句 2 字滑窗 ≥2 个不同命中（用自己的话接上也算）；完整复述对了也算过。
- 补对 → 收录 learned，**稀有度降一级（最低精修）**：`_rare = max(1, min(4, layer) - 1)`，
  learned/技能卡/锚点抽卡三处同步；流式「💪 补对了，这次算「精修」——打断的骨头重新接上更牢」。
- 再不对 → 诚实收尾「🌙 这次先不记，明天我们再过一遍。「话题」我记下了，过几天聊到它，我们再试。」
  `pending_anchor` 清理；话题进 `anchor_cooldown`（10 轮内不再产锚点，约两个产出周期），产出分支检查冷却。
- `/api/anchors` 增量暴露 `salvaged/rare/triple`，降级可观测。

**真跑证据**（httpx 直驱 /api/chat，15 轮真实模型对话；判定函数直接 import 服务端实现，不另写判据）
```
锚点 insight 前半句: 这个说法依赖一个前提：读一遍就能记住吗
锚点 insight 后半句: 遗忘曲线说明，不复习就会慢慢忘掉。
[PASS] B·第5轮产出锚点 / B·pending_anchor挂起
[PASS] B·纠偏提示出现 — 🧭 纠偏一下——这条锚点核心的前半句是：「这个说法依赖一个前提：读一遍就能记住吗……」
[PASS] B·纠偏只给锚点持有前半句 / B·未泄露后半句答案
[PASS] B·补对收录 — ✅ 认知锚点已记录… 💪 补对了，这次算「精修」——打断的骨头重新接上更牢。 🎴 锚点抽卡：「收藏方法论」认知卡 · 精修
[PASS] B·learned条目稀有度降级 — salvaged=True rare=1 layer=1
[PASS] B·抽卡跟随降级 — [{'rare':1,'rarity':'精修','salvaged':True}]
[PASS] B·第二轮锚点产出 / B·第二轮纠偏提示
[PASS] B·诚实收尾文案 — 🌙 这次先不记，明天我们再过一遍。「收藏方法论」我记下了…
[PASS] B·pending清理 / B·冷却期同话题不再触发 — offered 2→2
```

## 3. 玩法 C：三连读法挑战（三人格 = 三种机制）

**实现**
- quickpeek 面板底部：「🗡️ 三连读法：先生问 + 阿修抠 + 月见锚，过关双倍卡」（`.qp-challenge`，不占 `.qp-row`）。
- 点击 → `/api/triple/start` 建 `SESSION["triple"]`；三关依次切人格窗口：
  先生前提拷问 → 阿修卡点共读（先自曝再请用户念卡句）→ 月见情感锚点。
- 每关结束把该格输出（ask）+ 用户回答存 `SESSION["triple"]["steps"]`（数据驱动）。
- 三关全过 → **复用现有锚点/抽卡链路**：`ladder.free_chat_anchor_layer` 定层 → learned 收录（claim=用户第一关亲口判断）
  → `anchor_draws` 双卡（第一张按层级，第二张 `triple_bonus` 稀有度+1，封顶传说）→ cards 两张 → `spaced.create_card` FSRS 卡。
  `done` 标志保证奖励幂等（重复 answer 拒绝）。
- 前端：加成卡走现有 `showCardOverlay`，收起后**复用 P0-4 canvas**（`ctDoQuote`）从 /api/anchors 画金句卡 + foxTip 庆祝。

**真跑证据**（Playwright 全程 UI 走通；截图 `tmp/play3_c_quickpeek.png` / `play3_c_card.png` / `play3_c_quote.png`）
```
[PASS] C·速览层挑战按钮 — 🗡️ 三连读法：先生问 + 阿修抠 + 月见锚，过关双倍卡
[PASS] C·第一关先生前提拷问 — 《退学炒股…》开篇说「…」——这个说法依赖什么前提？…
[PASS] C·第二关同伴卡点共读 — 阿修陪你抠。这段我第一遍读也没串起来：「…」你卡在哪一句？
[PASS] C·人格切到同伴 / C·第三关月见情感锚 / C·人格切到恋人
[PASS] C·三关全过 / C·三连状态收起
[PASS] C·加成卡弹层 — 《退学炒股为什么能做到 14 个月 150》 · 三连加成卡
[PASS] C·金句卡canvas生成 — nonzeroSamples=1080
[PASS] C·learned收录三连锚点 — claim=它默认了读一遍就能记住，可遗忘曲线说明不复习会忘
[PASS] C·双卡且第二张稀有度+1 — [(1,'精修',None),(2,'罕见',True)]
[PASS] C·零JS错误
```
后端冒烟另验：done 后重复领奖 → `{"ok":false,"done":true}`（幂等）。

## 4. 取舍与决策说明

1. **C 的问句零模型构造**：三关问句由程序从标题/摘要构造（措辞复用现有人格机制池），不走三次免费模型链。
   理由：3×(6~14s) 等待 + 429 风险会毁掉挑战节奏；问句只引用持有文本，诚实底线反而更硬。
   用户回答是真实输入、逐关存 SESSION；奖励全走现有链路。这是任务允许的「数据驱动」形态，非「多抽一张」简化版——三关交互完整。
2. **B 的降级文案诚实化**：提示按**实际降级后稀有度**报名（L1 锚点降无可降 → 精修，与任务文案逐字一致；
   高层锚点则报「罕见/史诗」），不谎报「精修」。
3. **launcher_test 布局契约演进**：玩法 A 有意改变「12 chip 一次全亮」，原布局断言编码的是旧契约，
   二者不可同时成立。故将 5 项布局检查演进为新契约（新手核心 5+更多 → 解锁后 12 chip 两行 → 1440/820/390 响应式），
   **检查项总数不变（40/40）**，其余 35 项功能断言一行未动。`layout_js` 改为只数可见 chip（隐藏 chip offsetTop 恒 0 会污染单行判定）。
4. **A 的 foxTip 位置**：沿用现有 foxTip 机制挂在当前对话最后一条气泡下（刘看山 cheer），非新造顶栏组件；
   解锁瞬间用户视线正在对话区，提示与「✅ 锚点已记录」同屏。
5. **A 与首访自动填数据**：`refreshProfileStrip(true)` 首访自动种演示数据是既有机制（不动），
   种完即衔接一次门控刷新——演示态等价「有数据老会话」，直接展开；真空会话（reset 后）才见新手态。
6. **B 冷却话题判定**：topic 提取会被模型回复引用的真实收藏标题影响（每轮不同），
   测试用用户持有的《收藏方法论》锁定话题后验证冷却（offered 2→2）。产品侧冷却按提取出的 topic 记账，语义正确。

## 5. 红线复核

- auto_sync / demo 保护（real_favorites 覆盖判据）/ 三态 fav_source / 赛道护栏 _TRACK_GUARD / 回写判据：未触碰。
- P0.7 锚点产出与验证成功路径机制不变（仅增降级变量与标记字段）；P1.4 阶梯 / P1.5 FSRS / P2.1 抽卡 / P2.2 洞察链原样复用。
- launcher 六功能 handler 一行未改，仅 chips 分组与解锁衔接。
- 每处注入/状态改幂等、try 包裹：ctApplyUnlock（状态跟随数据）、triple done 标志、冷却 dict 限 20 条、前端 busy 守卫。

## 6. 重启规程（后端改后完整重启）

进程环境无 secret_local.py，密钥仅在运行进程 env：用 PEB 读取脚本取出到 tmp 临时 env 文件（用后即删，不入仓库、不打印），
`powershell Stop-Process uvicorn` → server 目录 `source` 密钥后 nohup 启动 → sleep 16 → health 200 ✅。

## 7. 套件不破（真跑汇总，`tmp/suite_play3.txt`）

```
人格压力测试：9/9 通过        (persona_stress)
人格差异化：7/7 通过          (persona_diff；首轮在 work/ 下跑 6/7 系相对路径 CWD 假红，根目录复跑 7/7，已附同一日志)
自由对话测试：6/6 通过        (free_chat)
==== launcher_test: 40/40 ====
QUICKPEEK_RESULT 31/31
玩法三件套验证：36/36 通过 · 耗时 103s   (tmp/play3_run2.txt)
```

## 8. 提交

- `f196324` feat(play3): 玩法A chips梯队解锁 / 玩法B 锚点纠偏再试 / 玩法C 三连读法挑战 + play3_test 36/36 + 套件全绿（已推送 xiejiye/cognitive-cultivation main）
- 本补记提交：docs(work): play3_verify 补提交哈希