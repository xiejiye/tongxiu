# 输入框 chips 第二批六功能（P0/P1）实现 + 真跑验证

服务 127.0.0.1:8000。本次在输入框上方 chips 排新增 6 个功能，全部以复用已有能力为主，
后端只做两处必要的最小接线（两个只读、零模型调用的 GET 端点）。

## 0. 后端最小接线（仅两处，只读 / 零模型调用）

先 grep 确认现用端点：立场地图 = `POST /api/mindmap`（mode=topic）；搜索+立场拆解 =
`POST /api/zhihu/breakdown`（内部 `web_search` + 立场提炼）；收藏考古 = `GET /api/favorites/archaeology`；
洞察链 = `POST /api/insight/chain` + 只读 `GET /api/insight/ready`；收藏话题分布 = `GET /api/persona/context`（top_topics）；
热榜 = `GET /api/zhihu/hot`；人格速览层 = 前端 `ctQuickPeek`（热榜走 `/api/zhihu/brief`）。

新增（server/main.py，紧跟 `/api/memory` 之后）：

| 端点 | 作用 | 数据来源（全是既有机制） |
|---|---|---|
| `GET /api/resume` | 「继续上次」的亮/灰判据 + 续读原料 | `SESSION["stuck_points"]`（`_lover_stuck_points` 抽的亲口卡点）、`long_memory.stuck_point`（`memory_extract`）、最近话题 = learned 最新锚点 > open_questions > 当前文章（仅在有 history 时） |
| `GET /api/anchors` | 「金句卡」的亮/灰判据 + 卡面主张 | `SESSION["learned"]` 里有 `one_line` 的条目，按时间倒序 |

★ `/api/resume` 的「当前文章」兜底只在 `history` 非空时才计入——否则每个新会话都有默认文章，
chip 会永远亮，违背「无记录置灰」。实测空会话 `has=false`（见 §2）。

红线未动：auto_sync / demo 保护 / 三态 / 赛道护栏 / 回写判据 / P0-P2 已实现机制全部原样，
本次只在衔接处复用（CUR_TOPIC、ctQuickPeek、renderMindMap、showInsightChain、_ctQuote 等）。
`showInsightChain` 仅追加 `return d`（成功）/`return null`（失败），不改原有渲染，供「今日认知」挂人格解读。

## 1. 六功能逐项实现

### P0-1 搜问题（chip `ctSearch`，恒可用）
点击 → 弹小搜索框（input + 搜索按钮，Enter 可发）→ `POST /api/zhihu/breakdown {title,query}`
（真实全网搜索 + 2-3 立场提炼）→ 用 background+stances+sources 拼 content →
`POST /api/mindmap mode=topic` → `renderMindMap(mm,'topic')` 开立场地图，并写 `CUR_TOPIC`（立场地图 chip 随之点亮）。
地图下追加一条**当前人格声线的陪聊起手句**（`ctMapSeed`：先生用拆解出的 question / 同伴偏某立场 / 恋人陪找依据），
点「接着聊 →」关图、`aiSay` 起手句进对话、开输入。
诚实判据：`search_count==0` → 「没搜到…换个说法」；立场全是模型兜底占位（含「演示占位」）→ 「没提炼出足够的真实立场」；
接口抛错 → 「搜索链路暂时不可用（原因）…点搜索重试」。busy 守卫防抖。

### P0-2 断点续读（chip `ctResume`，有卡点/最近话题才亮）
`ctRefreshGates` 读 `/api/resume`：`has` 为真才亮，title 带话题与「记得你卡在哪」；无记录置灰 + 说明。
点击 → 人格发「上次你卡在《X》的那段——「卡点」——接着说。」（同伴/恋人各加一句声线尾），
写 `CUR_TOPIC`，并把全部卡点 + 最近话题作为一条助手侧备注推进 `PH[persona]`（`saveThreads`），
下一轮 `freeChat` 的 `_hist` 会带上它（后端 `_lover_stuck_points` 另有服务端卡点注入）。开输入。

### P0-3 抽一篇（chip `ctArch`，有收藏才亮）
点击 → `GET /api/favorites/archaeology`（后端已按 days 倒序）+ 并行 `GET /api/zhihu/my-favorites` 合并摘要。
取「一直没读完」（read_pct<20）的前 3 篇，附「放了 N 天 · 一直没读完」；没有未读则给最久 3 篇并诚实说明。
点一篇 → 走刚做的人格速览层 `ctQuickPeek(item,'fav')`（无摘要诚实说「只有标题」）。
注：archaeology 自带 mock 兜底，与「我的收藏」chip 一致——纯 mock 态也有可考古数据，故不置灰（与 ctFav 同口径）。

### P0-4 金句卡（chip `ctQuote`，有已验证锚点才亮，纯前端 canvas）
`ctRefreshGates` 读 `/api/anchors` count>0 才亮。点击 → 弹层 + 900×1200 canvas：
背景 = 当前皮肤 `--bg/--bg2` 渐变 + `--p1/--p2` 光晕与饰条（读 computed style，**浅色纸墨自动换墨色字**，深色换白字）；
内容 = 一条已验证主张（自动换行）+ 来源《话题》+ 当前人格一句批注（声线模板）+ 产品名「认知修炼系统」
+ 知乎昵称占位「知乎 @你的昵称」+ 日期。一键下载 PNG（`toDataURL`→a[download]）、「换一条」循环重绘。
**不调后端生成**。busy 守卫。

### P1-1 今日认知（chip `ctInsight`，≥2 篇收藏或 ≥2 张技能卡才亮）
点击 → 先 `GET /api/insight/ready`：有缓存 → `showInsightChain()`（POST 命中缓存秒回）秒出。
无缓存 → 显示「正在从你的收藏里找…」+ wait-bar，**两路竞速**：
① `POST /api/insight/chain`（命中收藏键或 learned 键缓存秒回，没缓存等模型）；
② 轮询只读 `/api/insight/ready`（后台预热填收藏键缓存时秒出，40×2.5s，关面板即停）。
`Promise.race` 谁先拿到结果用谁 → `showInsightChain()` 渲染 + 卡下追加**当前人格声线解读**（`ctInsightNote`，
复用洞察 shared_structure + 声线模板，零额外模型调用）。模型没响应 → 诚实「没能从你的收藏里算出…（不是你没数据）」。
★ 修复一处真实接线缺口：learned≥2 时 chain 缓存在 learned 键，而 ready 只查收藏键——只轮询 ready 会永远不命中，
故必须带上 ① 的 POST 竞速。busy 守卫。

### P1-2 热榜分类（「知乎热榜」chip 展开分类 + 独立 chip `ctHotCat`）
`ctOpenHot(catMode)` 重写：热榜 items 按标题关键词粗分类（`CT_CAT_RULES` 科技/商业/人文，`ctClassify` 计命中词数取最优），
**未匹配全归「综合」，综合 = 全部条目，热门不丢**。分类 tab 按 `/api/persona/context` 的 top_topics
映射到三大类加权排序（`ctCatFit`），**最贴合的排第一**；tab 带条数徽标。
「知乎热榜」进默认「综合·全部」（分类 tab 仍在）；「热榜分类」chip 进默认落在最贴合且有内容的分类。
点分类 → 过滤列表（走现有热榜列表链路 + filter）；点条目 → 仍走 `ctQuickPeek` 速览层。
面板注明「按标题关键词粗分类；未匹配的全归综合，热门条目不丢」。

## 2. chips 布局方案（12 个，选「两行 × 6」干净方案）

现有 6 + 新 6 = 12。`.composer-tools` 改为纵向容器，内含两个 `.ct-row`，每行 6 个：
- 行1：知乎热榜 / 我的收藏 / 搜问题 / 继续上次 / 收藏考古 / 金句卡
- 行2：今日认知 / 热榜分类 / 今天复习 / 考我一下 / 立场地图 / 写成回答

CSS：`.ct-row{display:flex;gap:8px;flex-wrap:wrap;row-gap:6px}`；
`@media(max-width:720px)` 每行 `flex-wrap:nowrap;overflow-x:auto`（隐藏滚动条）+ chip `flex-shrink:0` → 移动端行内横滚。
置灰：`opacity:.45` + title 说明（无数据才灰）。`ctRefreshGates` 启动跑一次、每 60s 刷新、选文/续读/拆图后即时刷新。

实测（Playwright 量 offsetTop / scrollWidth）：
- 1440px：两行各 6，每行单行（oneLine=true，scrollW=clientW=1062），容器无横向溢出。
- 820px（侧栏隐藏断点 ≤880）：两行各 772=clientW，无横向溢出。
- 390px：行内 scrollW(460/492) > clientW(366) → 可横滚，容器本身不溢出。
截图：tmp/launch_chips_1440.png / _820.png / _390.png。

## 3. 真跑测试（work/launcher_test.py，新增）

`python work/launcher_test.py` → **40/40 通过，全程零 JS 错误**。完整输出见 tmp/launcher_full.txt。关键项：

```
[PASS] 布局·共 12 个 chip — chips=12
[PASS] 布局·两行各 6 — [6, 6]
[PASS] 布局·1440px 每行单行不排爆 — [(True,1062,1062),(True,1062,1062)]
[PASS] 布局·820px 不横向溢出 — [(772,772),(772,772)]
[PASS] 布局·390px 行内可横滚 — [(460,366),(492,366)]
[PASS] 空数据·继续上次置灰 — 还没有卡点记忆——聊几句，这里会记住你卡在哪
[PASS] 空数据·金句卡置灰 — 还没有已验证的认知锚点——对话里验证通过一条，这里会亮
[PASS] 搜问题·短输入诚实提示 — 至少输入 2 个字……
[PASS] 搜问题·接口失败诚实文案 — 搜索链路暂时不可用（模拟网络故障）……点「搜索」重试。
[PASS] 种数据·继续上次点亮 — 接着聊《普通人的第一笔储蓄，应该怎么》 · 记得你卡在哪
[PASS] 续读·人格发接着说 — 上次你卡在《普通人的第一笔储蓄，应该怎么配置？》的那段——「抽象概念容易停在「好像懂了」，说不清边界」——接着说。
[PASS] 续读·卡点话题注入上下文
[PASS] 续读·立场地图随之点亮
[PASS] 考古·列出 3 篇 — n=3
[PASS] 考古·附天数/没读完 — 费曼学习法…放了 14 天 · 一直没读完 | 商场一楼…放了 10 天 | 知识管理…放了 7 天
[PASS] 考古·点一篇进人格速览层 — qp-row=3
[PASS] 金句卡·canvas 非空白 — nonzeroSamples=1080
[PASS] 金句卡·换一条重绘 / 背景跟随皮肤 / 一键下载 PNG — bytes=1182044
[PASS] 热榜·4 个分类 tab — ['人文','商业','科技','综合']
[PASS] 热榜·综合含全部不丢 — 综合=12 total=12
[PASS] 热榜·分类过滤生效 — 人文 shown=3 badge=3
[PASS] 热榜·按收藏分布排序 — want=['人文','商业','科技'] got=['人文','商业','科技']
[PASS] 热榜分类 chip·默认最贴合分类 — active=人文
[PASS] 搜问题·正常路径出图 — map=True
[PASS] 搜问题·地图下人格起手句 — 先生：如果AI能完成你岗位上80%的编码工作……（真实拆解 question）
[PASS] 搜问题·接着聊关图进对话
[PASS] 今日认知·无缓存先给等待文案 / 出洞察卡 / 人格化解读 / 缓存秒出
[PASS] 全程零 JS 错误
==== launcher_test: 40/40 ====
```

异常路径不崩：搜问题模拟 breakdown 抛错 → catch 文案正常、无 pageerror；短输入校验；
今日认知模型没响应 → 诚实降级卡（首轮真跑曾观察到等待文案路径 waitUI=True）。
截图：tmp/launch_arch.png / launch_quote_paper.png / launch_quote_dark.png / launch_hotcat.png /
launch_search_map.png / launch_insight.png。

## 4. 套件回归（真跑，不破）

| 套件 | 结果 |
|---|---|
| work/persona_stress.py | **9/9 通过**（异常 0 处） |
| work/persona_diff_test.py | **7/7 通过** |
| work/free_chat_test.py | **6/6 通过** |
| work/quickpeek_test.py | **31/31 通过**（速览层 + 第一批 chips 不回归） |
| work/launcher_test.py（本次新增） | **40/40 通过** |

## 5. 纪律核对

- 无 heredoc 写转义代码：后端用 Edit、前端用 Edit、测试/文档用 Write。
- `python -c "import ast;ast.parse(open('server/main.py',encoding='utf-8').read())"` ✓（AST OK）。
- 内联脚本抽 tmp/inline_check.js 后 `node --check` ✓（JS SYNTAX OK）。
- 每 chip 幂等（busy 守卫 / toggle）、try 包裹、防抖；置灰无数据才灰 + title 说明。
- 红线未动（见 §0）。后端改动后按规程完整重启（Stop-Process uvicorn → sleep 3 → nohup 起 → sleep 16），
  `/api/health` 200 后再测；新端点 `/api/resume`、`/api/anchors` 实测 200。
- 清理：删除 scratch 脚本 tmp/extract_inline.py；保留 tmp/inline_check.js（规程指定）、tmp/launcher_full.txt 与截图（证据）。

## 6. 提交

bash work/gitpush.sh 提交并推送成功：`608a5fb`
（feat(web): chips 第二批六功能 + 12chip 两行布局；feat(server): 只读 /api/resume 与 /api/anchors 最小接线；test: launcher_test 40/40，套件全绿）。