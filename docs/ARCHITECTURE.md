# ARCHITECTURE —— 同修·认知修炼系统（可吸收架构）

> 版本：架构 Sprint-2（领域层抽取）交付态 · 2026-12-01
> 依据：`work/zhihu_native_plan.md` §4「大事③ 可吸收架构」。
> 本文诚实区分「已落地」与「渐进中」——不把目标分层图当成既成事实。

## 1. 一句话定位与「可吸收」声明

把知乎收藏夹变成可修炼的认知资产：读一层 → 讲给 AI 听 → 找盲区 → 温故复习 → 写成能发出去的草稿。

**可吸收声明（核心卖点）**：
> 如果知乎官方要吸收这套系统，只需把 `adapters/zhihu_*` 换成官方 API v1 服务，
> `ports/` 与领域逻辑一行不改；模型换成知乎接入的模型服务，`models_adapter` 一处替换。

技术保证：`server/ports.py` 的每条 Port 只依赖语言内置类型/typing，
不 import 任何具体 adapter——「换适配器不动领域」是结构约束，不是口头承诺。

## 2. 分层图与各层职责（目标态 + 现状诚实标注）

```
web/index.html（展示层，单页）
        │  HTTP /api/*
        ▼
server/main.py（装配层：路由注册 + 依赖注入 + 会话/client_id/CORS）
        │  只声明「谁依赖谁」，不写业务        ← 【渐进中】见下表
        ▼
┌─────────────────────────────────────────────┐
│  routes/         薄路由（每域一个 router）      │  ← Sprint-3 拆
│  domain/         领域逻辑（认知loop/人格/复习/回写）│  ← ✅ 本轮已抽纯函数（清单见 §2.1）
│  ports.py        能力接口 Protocol 定义（5 个）  │  ← ✅ 本轮已立
│  adapters/       数据源适配实现                   │  ← ★ 知乎接入只换这一层 ★
│      ├ data_source_adapter ✅（cli/oauth/mock 三态薄封装，本轮已闭合）
│      ├ zhihu_oauth_adapter （现散在 zhihu_auth.py，Sprint-2 归位）
│      ├ zhihu_import_adapter（现散在 main.zhihu_import_favorites）
│      └ models_adapter      （现即 budget.call，一处替换点）
└─────────────────────────────────────────────┘
        │
        ▼
server/store.py（持久化：SQLite + 版本化迁移 ← 版本化归 Sprint-3，见 §7）
```

**现状诚实清单（哪些还是单体渐进中）**：

| 层 | 目标态 | 现状 |
|---|---|---|
| 展示层 | 单页 + 按域 JS | ✅ `web/index.html` 单页；`persona-text.js`/`handbook.js` 已独立 |
| 装配层 | main.py 只留路由注册与装配 | ⚠️ `main.py` 约 5940 行（Sprint-2 搬出 ~212 行纯函数），路由 + 有副作用的领域函数（写 SESSION/调模型：人格机制注入/回写 prompt/温故端点）仍同居一处；拆 routes 归 Sprint-3 |
| routes/ | 每域一个 router | ❌ 未拆；全部 `@app.*` 仍在 main.py（Sprint-3） |
| domain/ | 领域逻辑独立包 | ⚠️ 本轮新增 `server/domain/`（learning/persona/writeback 三模块，12 个纯函数节点字节级搬入，见 §2.1）；天然独立模块仍在原处：`engine.py`（验证引擎）、`spaced.py`（FSRS 纯函数）、`insight.py`（洞察链 prompt/校验）、`topics.py`、`reffav.py`、`source.py`；其余领域函数在 main.py |
| ports/ | 5 个能力 Protocol | ✅ `server/ports.py`（仅签名+注释，无实现）；`PortRegistry` 懒解析、import ports 零副作用；Sprint-2 唯一登记变更：判据随迁 `domain.writeback:_publish_gate`（函数本体字节级不动） |
| adapters/ | 全部数据源收进 | ⚠️ Sprint-1 只收「收藏读取」一条链（`data_source_adapter.py` 薄封装三态）；**main.py 路由尚未切换到适配器**（仍直接 import zhihu_cli/zhihu_auth，行为零变化）——路由切 Port 涉及行为面，不在本轮「纯搬家零行为变化」范围，归后续演进 |
| 持久化 | SQLite + 版本化迁移 | ⚠️ SQLite WAL 已落地；`schema_version`/migrations 表未落地（Sprint-3，见 §7） |

### 2.1 Sprint-2 抽域清单（已搬 / 未搬，诚实）

**已搬入 `server/domain/`（12 个节点，函数体字节级不动，只改 main.py 为 from-import）**：

| 模块 | 节点 | 原位置 → 服务的 Port |
|---|---|---|
| `domain/learning.py` | `_extract_anchor_from_turns` / `_validate_rephrase` / `_split_anchor_insight` / `_salvage_match` | 认知 loop 锚点机制 + 玩法④重述判据（PersonaChatPort / ReviewSchedulePort 共用） |
| `domain/persona.py` | `_clean_text` / `_FACT_PAT` / `_extract_facts` / `_stance_core` / `_stance_sides` / `_stance_closing` / `_stance_fallback` | 人格上下文清洗/事实抽取 + 立场声线文案（PersonaChatPort / WriteBackPort 立场语境） |
| `domain/writeback.py` | `_publish_gate` | 回写判据单一事实来源（WriteBackPort）；PortRegistry 登记随迁 |

证据：`work/arch2_domain_test.py` 36/36 —— 逐函数对 `arch-2-before` tag 原源码
字节级比对 + `main.fn is domain.fn` 同一性（无副本）+ 同输入同输出电池（84 例）；
确定性端点（stance/start ×4、persona/context 空态/导入态、import-favorites）
改动前后响应逐字节等价。domain 包零顶层 import、零副作用（不写 SESSION/不调模型）。

**仍在 main.py（本轮不搬，各有原因）**：

| 函数群 | 不搬原因 |
|---|---|
| `_mode_of` / `_cog_layer_of` / `_SIR_FALLBACK` / `_SIR_LAYER_CUES` / `_CHIT_CHAT` / `_apply_mode` / `_turn_suffix` / `_extract_stuck` / `_lover_stuck_points` / `_pm_bump` / `_ungrounded_memory_claim` / `_persona_handoff` / `_sys_marker_guard` 等 | `work/p1_unit_test.py` / `p2_unit_test.py` 按 **main.py 源码 AST 抽函数执行**（离线单测不 import 装配层）；搬走即断供。属「测试判据与源码位置耦合」，须与测试同步演进，不在本轮零行为变化范围 |
| `_rel`（chat 内嵌函数） | 闭包捕获流式生成器里的 `_last_q`，抽出去必须改签名与 chat 函数体——不是纯搬家，归 Sprint-3 拆 routes 时一并处理 |
| `_remember_facts` / `_rituals_of_msgs` / `_inject_fav_manifest` / `_sir_fallback_question` / `_publish_draft_build` / `_pub_*` prompt 群 / 温故端点群 | 写 SESSION、调模型或注册路由（有副作用），属装配/编排侧；prompt 群是「逐字保留」红线件，随 Sprint-3 再归位 |
| `spaced.py`（FSRS）/ `engine.py` / `insight.py` / `topics.py` / `reffav.py` / `source.py` | 已天然独立成模块（domain 层事实成员），无需再搬；`reffav.inject` 是「系统提示喂入内容 API」的唯一接缝，保持原位即保持切换点稳定 |

## 3. 能力接口清单（server/ports.py，5 个）

| Port（协议名） | 职责 | 关键方法签名 | 现实现（PortRegistry 登记） | 知乎接入后切换点 |
|---|---|---|---|---|
| `FavoritesReadPort` | 收藏读取 | `auth_status()`, `list_favorites(limit)`, `get_item(url)` | `adapters.data_source_adapter`（薄封装）→ `zhihu_cli.recent_favorites` / `zhihu_auth.get_favorites` / `MOCK_FAVORITES` / `main.zhihu_import_favorites` | 官方 `developer.zhihu.com/api/v1/user/collections`（Bearer） |
| `ContentUnderstandPort` | 内容理解 | `brief()`, `breakdown()`, `discuss_panel()`, `insight_chain()` | `main.zhihu_brief` / `main.breakdown` / `main.discuss_panel` + `zhihu_cli.question_answers/search_zhihu` + `engine.insight_chain/favorites_chain` | native search/answers 官方接口 + 接入模型 |
| `PersonaChatPort` | 人格对话 | `chat(persona, history, sources)->reply` | `main.chat` + `engine.ask_light/mid/heavy` + `reffav.inject`（内容注入接缝） | 只换「系统提示里喂入的内容 API」，对话域不含知乎逻辑 |
| `ReviewSchedulePort` | 复习调度 | `due()`, `narrate()`, `submit(skill, rating, rephrase)` | `spaced.due_cards/review_card`（本地 FSRS）+ `main.review_due/narrate/submit` | 本地 FSRS 不变；可增官方「学习记录」写回 |
| `WriteBackPort` | 回写发布 | `publish_draft()`, `polish_comment()`, `polish_question()` | `main.publish_draft`（判据 `domain.writeback._publish_gate` 单一事实来源，main re-export）/ `main.comment_polish` / `main.ask_polish`；前端「复制+打开发布页」，无服务端写 | 若官方开放写 API，替换为真实 post；判据 gate 不动 |

签名是「能力口径」的目标契约；现有函数签名与之尚有出入（chat 流式返回、
list_favorites 各源参数差异）。**诚实注明**：Sprint-2 本轮做的是「纯搬家零行为变化」，
签名统一化会改变行为面，未在本轮做，归后续演进；本轮唯一登记变更是判据随迁
`domain.writeback:_publish_gate`（函数本体字节级不动）。
运行时列出登记：`python -c "import sys;sys.path.insert(0,'server');import ports;print(ports.describe())"`。

## 4. 「知乎接入哪层换官方服务」映射表

| 现在的实现 | 知乎接入后换成 | 不动的东西 |
|---|---|---|
| `zhihu_cli.py`（子进程 CLI，只读） | 官方开放平台 REST API v1（鉴权 Bearer/签名） | domain 认知 loop、速览层、洞察链、溯源 |
| `zhihu_auth.get_favorites()`（httpx 手搓） | 官方 SDK / 官方 collections 端点 | ports 签名、会话建立流程 |
| `budget.call()`（MiniMax 免费链，未来 models_adapter） | 知乎接入的模型服务 | 全体 prompt/判据/甘草线（降级链）/预算护栏 |
| 前端「复制+去知乎」 | 官方写 API 的 `WriteBackPort` 实现 | UI 草稿卡、`_publish_gate` 判据 |

函数级替换明细见 `server/adapters/README.md`。

## 5. 数据流时序（文字版序列图）

```
登录 → 收藏 → 内容理解 → 人格对话 → 复习 → 回写

① 登录/接入（三路，顶栏 #dataSrc 弹窗）
   前端 → GET /api/zhihu/login/status（薄路由聚合，不触发 auto_sync）
        ├ A 本人账号：zhihu_cli.auth_status()（env 有 secret 即已配；否则 CLI 真实探测）
        ├ B 访客 OAuth：oauth_configured() → 缺哪一项清单（oauth-readiness 同源）
        └ C 当前数据源：SESSION 只读快照（real/mock + fav_source）
   访客授权路：GET /api/zhihu/login → 知乎授权页 → /api/zhihu/oauth-callback
        → exchange_code → get_profile → get_favorites → save_session(sid)

② 收藏入会话（三态 + 导入，语义全部在 main，本轮零改动）
   GET /api/zhihu/favorites-status → _auto_sync_once()：
        env 无 secret → 直接返回（演示态）
        已有 import/oauth/demo 状态 → 置成功标记，不顶回（三态保护）
        cli 拉取 recent_favorites(40) → 带摘要才算成功；最多重试 3 次
   POST /api/zhihu/sync-from-cli（手动）/ import-favorites（粘贴解析）
   GET /api/zhihu/my-favorites：real_favorites > OAuth 会话 > MOCK（优先级固定）
   【架构 Sprint-1 新增旁路】adapters.data_source_adapter.list_favorites()
        统一三态只读入口（cli/oauth/mock/auto），供验证与 Sprint-2 路由切换；
        不写 SESSION，与 _auto_sync_once 互不影响。

③ 内容理解
   POST /api/zhihu/pick-article → 摘要/抓取正文降级 → SESSION["article"]
   POST /api/zhihu/brief（速览 2~4s）→ breakdown（搜索+对立观点）
   POST /api/discuss/panel：question_answers → search → empty 三档诚实降级
   POST /api/insight/chain：engine.insight_chain（budget.call 模型链）

④ 人格对话
   POST /api/chat：reffav.inject 把真实收藏喂入系统提示 → budget.call 流式
   三档验证：ask/judge light → mid → heavy（原文锚点引用判据）

⑤ 复习（本地 FSRS，零知乎依赖）
   GET /api/review/due → spaced.due_cards（遗忘风险排序）
   POST /api/review/narrate → 原文节选 + 当初 claim（零模型）
   POST /api/review/submit → rephrase 命中判据 → spaced.review_card 推进

⑥ 回写（只产草稿，不代发）
   POST /api/publish-draft → domain.writeback._publish_gate（没写下自己的话 → 拒绝）
        → _publish_draft_build（favorite/stance/answer 三语境同一判据）
        → 前端草稿卡「复制 + 打开知乎发布页」
   磨评论 comment/polish、磨问题 ask/polish 同走声线，不代发。
```

## 6. 密钥管理规范

1. **三类密钥分池**：① Access Secret（本人只读，`ZHIHU_ACCESS_SECRET`）
   ② App ID/App Key/Redirect（访客 OAuth，`ZHIHU_OAUTH_APP_ID/APP_KEY/REDIRECT_URI`）
   ③ 模型 API key（budget/minimax 各自环境变量）。
2. **存放优先级**：环境变量 > `server/secret_local.py`（`.gitignore` 已隔离）。
   模板 `deploy/secret.example.py`。
3. **传输红线**：不进源码、不进日志、不进前端响应、不进 ZIP
   （`pack_zip.py` 白名单 + `.gitignore` 双保险；打包后 `--verify` 必跑）。
4. **打印规则**：只打印变量名 / 是否 set，**绝不打印值**。
5. **重启规程**（play4/play5 已固化 PEB 流程）：运行进程 env 读密钥 →
   `tmp/` 临时 env 文件（用后即删、不入库）→ Stop-Process → source 后
   nohup 启动 → `/api/health` 200。核心文件不改则不重启。
6. **可观测**：`/api/zhihu/oauth-readiness` 报「缺哪一项+如何配」，
   凭证到位后 1 分钟内切换，无需改代码。

## 7. 持久化与 schema 迁移（现状 + 路径）

**现状（诚实）**：`server/store.py` 已落地单文件 SQLite（WAL + busy_timeout，
按 client_id 分区，`user_state` 单 JSON blob + `skill_cards` 表）。
**尚无 `schema_version` 字段与 migrations 表**——本轮（Sprint-1）不改 store.py，
版本化归架构 Sprint-3 落地。JSON blob 天然对**加字段**宽容（`PERSIST_FIELDS`
白名单快照），当前够用；不提前拆规范化宽表——那是知乎吸收后按官方数据模型定，
现在拆是过度设计。

**迁移路径（Sprint-3 执行，全部向后兼容）**：
1. `payload` 顶层加 `schema_version`（常量放 store.py，如 `SCHEMA_VERSION = 1`）；
   `init()` 幂等增加 `migrations(id, applied_at, note)` 表。
   旧数据无版本字段 → 视为版本 0，读时补默认，不崩。
2. 迁移写成「版本 n→n+1」纯函数链，启动时按序执行；缺数据不崩、重复执行幂等。
3. 预留 `user_zhihu_map(client_id, zhihu_uid, updated)` 映射表：
   知乎吸收时按 uid 迁移数据，避免本地 UUID 与知乎 uid 脱钩。

## 8. 红线与诚实防线

- **数据降级不装**：CLI 退 0 不代表接口成功（AUTH_REQUIRED 识别）；
  「没登录」绝不说成「收藏 0 篇」；搜索摘要绝不冒充「该文章评论区」；
  `read_pct` 未知为 None，不编造阅读进度。
- **不代发**：CLI 无发布命令；服务端只产草稿，前端复制+打开发布页。
- **回写判据单一事实来源**：`_publish_gate`——没写下自己的理解/依据就不生成草稿；
  所有回写入口（publish-draft / stance/commit / answer）只复用、绝不绕开。
- **auto_sync 三态保护**：import/oauth/demo 已有状态不被顶回；成功标记以
  「拉到带摘要条目」为准；重试上限 3 次。本轮一字未动。
- **会话隔离**：client_id 分区（内存 SESSION + SQLite 分区），串史零容忍。
- **模型护栏**：budget 免费链+熔断+付费配额+缓存；降级草稿如实标 `degraded`。

## 9. 部署与打包

- **本地/服务期**：`server/` 目录内启动 uvicorn（模块平铺 import 约定），
  env 带 `ZHIHU_ACCESS_SECRET`；健康探针 `GET /api/health`。
- **Procfile**：`web: uvicorn server.main:app --host 0.0.0.0 --port $PORT`
  （AI Works 部署口径；密钥走 `secret_local.py` 构建注入，官方 4.3）。
- **打包**：`python work/pack_zip.py --verify`——白名单
  （server/ web/ requirements.txt README.md Procfile），排除
  `secret_local.py` / `tongxiu.db` / `server/data/`；`--verify` 必跑。
- **依赖**：`requirements.txt`（fastapi/uvicorn/httpx 等）；SQLite 零外部依赖。

---
*本文档随架构 Sprint 演进：Sprint-2 抽域已更新 §2/§2.1 现状表；Sprint-3 落地
schema_version 后更新 §7。验证记录见 `work/zhihu_native_verify.md` 第三、四节。*