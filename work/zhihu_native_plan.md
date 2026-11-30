# 认知修炼系统 · 知乎原生化总方案（zhihu_native_plan）

> 对象：知乎黑客松参赛作品「认知修炼系统」· 赛道「AI × 知识与探索」· 目标一等奖
> 作者视角：项目总司令 / 架构师 · 只出方案、不写代码
> 硬约束：评委 5 分钟能感知；闭环终点可复制/可被知乎吸收；凭证与数据红线诚实写清
> 交付物：本文件 `work/zhihu_native_plan.md`（覆盖四件大事 + play5 Sprint3 收官 + 测试计划）

---

## 0. 现状核实（已读代码，非揣测）

| 文件 | 实测规模 | 关键事实 |
|---|---|---|
| `web/index.html` | 10335 行 / 558KB 单页 | `:root` 配色在 8–109 行；`#dataSrc` 徽标按钮在 2567 行；侧栏已按 play5 三段 01 此刻/02 资产/03 工具（2638/2660/2694）；`refreshDataSourceBadge()` 与徽标点击逻辑在 8770+ 行 |
| `server/main.py` | 6087 行 / 293KB 单体 | 路由 603–6065；`_publish_gate`=1572、`_publish_draft_build`=1703、`/api/publish-draft`=1736；OAuth 四端点 5279/5290/5296/5679；能力清单 5595；`sync-from-cli`=5644；`_auto_sync_once`=5715；`favorites-status`=5782；`my-favorites`=5811 |
| `server/zhihu_cli.py` | 只读不可写 | `cli_path/_run/auth_status/recent_favorites/favlists/quota/question_answers/search_zhihu`；**无任何发布命令**；`_run` 已修「CLI 退 0 ≠ 成功」假成功 |
| `server/zhihu_auth.py` | OAuth 框架已完整 | Authorization Code Flow 全流程 + Access Secret 引导 + Mock 演示账号；`create_mock_session/get_session` |
| `server/store.py` | SQLite | 两表 `user_state(payload JSON blob)` + `skill_cards`；`PERSIST_FIELDS` 白名单落盘 |
| `work/play5_plan.md` | Sprint3 待做 | ①声线补齐到问问题/写成回答 ②本人创作评论 `me comments` ③选题推荐 `question recommend` ④草稿/评论草稿历史 |
| `work/pack_zip.py` | 白名单打包 | 只打 server+web，排除 `secret_local.py`/`data/`/`tmp/`/`work/` |
| `Procfile` | `web: uvicorn server.main:app --host 0.0.0.0 --port $PORT` | 单进程入口 |
| `deploy/secret.example.py` + `.gitignore` | 密钥模板已就绪 | `secret_local.py`、`server/data/`、`dist/` 已隔离 |

**数据来源四态（`fav_source`）已诚实落地**：`cli_self_account`（本人 Access Secret 读取）/ `import`（手动导入）/ `oauth`（访客授权）/ `demo`（演示）。
**信用底线已建立**：`favorites-status` 三态徽标、`capabilities` 区分「本人账号 vs 访客授权」、`oauth-readiness` 报「缺哪一项」——这些都是本方案的地基。

---

## 1. 总则：目标、排序与四件大事的权重

**目标**：把「一个能演示的作品」升级成「一个知乎愿意吸收、评委一眼认得出的作品」。

四件大事按评委感知 + 可吸收价值排序：

| 优先级 | 大事 | 为什么排这里 |
|---|---|---|
| **P0** | ③可吸收架构（端口-适配器分层） | 评委最看重「离知乎有多近」，这是唯一的「系统级」得分项，且是 ① 登录 与 ② UI 的底座 |
| **P0** | ① 知乎登录入口（双路） | 第一眼真实感：徽标从「演示数据」变「本人账号·40 篇」→ 点开能登录/同步 |
| **P1** | ② UI 知乎化（知乎蓝皮肤） | 第一眼识别度，但要低风险、不破坏人格识别度与既有皮肤体系 |
| **P1** | play5 Sprint3 收官（声线/本人评论/选题） | 补齐「参与知乎」最后一公里，直接承接 play5 已完成的两条 Sprint |
| **P2** | ⑤ 测试与优化收官 | 694 基线 + play4/play5 全量 + 性能检查点，是前四件的安全网 |

> 排序说明：先动架构不是「为了架构而架构」。登录入口的双路、UI 皮肤切换，都要落在分层后的 `adapters/` 与 `:root[data-skin]` 上才不返工。因此架构 Sprint-1（地基）与登录 Sprint 并行，架构 Sprint-2/3（领域层/文档）在其后。

---

## 2. 大事①：知乎登录入口（顶栏 `#dataSrc` → 弹登录）

### 2.1 现状问题
`#dataSrc` 点击目前**没有真正的登录弹窗**：它只是 `aiSay()` 讲一段能力说明，然后 `openImportPanel()` 打开「手动导入」。评委想「登录」时，会掉进导入面板——这是产品级缺口。

### 2.2 目标形态
点击顶栏「本人账号 · 40 篇」徽标 → 弹出一个**登录/数据来源选择弹窗**（新 overlay），三个入口并列，诚实标注各自门槛：

```
┌ 登录 / 数据来源 ────────────────────────────────┐
│ A · 本人账号（Access Secret）   [今天就能用]     │
│    读我自己的收藏/关注/创作。不离职，不代发。     │
│    已配置：一键同步 → 立即拉收藏（复用 auto_sync）│
│    未配置：给 3 步指引（developer.zhihu.com →     │
│            Access Secret → zhihu-cli init）      │
│ B · 访客登录（OAuth）           [凭证到位即插即用]│
│    让评委/其他用户用他自己的号登录。              │
│    已配置：去授权（redirect）+ 回调建会话         │
│    未配置：显示「等赛事发放 App ID/Key」+ 缺哪一项 │
│ C · 手动导入 / 演示数据          [无凭证兜底]     │
└──────────────────────────────────────────────────┘
```

### 2.3 双路逻辑（关键：诚实 + 复用）

**路 A — Access Secret（本机自用，今天就能用）**
- 判定：`zhihu_cli.auth_status().auth_configured`（已用真实探测，不做假状态）。
- 已配置 → 点「同步」→ `POST /api/zhihu/sync-from-cli`（现有，5644）→ 成功立即 `refreshDataSourceBadge()` + 触发 `_prewarm_chain()`（现有）→ 徽标翻成「本人账号 · N 篇」。
- 未配置 → 弹窗内给出 `deploy/secret.example.py` 的 4 个变量说明 + `zhihu-cli init` 指引，**不假装能登录**。

**路 B — OAuth（无凭证访客，凭证到位即插即用）**
- 判定：`zhihu_auth.oauth_configured()`（现成，缺 App ID/Key/Redirect 即 False）。
- 已配置 → 点「去知乎授权」→ 复用 `/api/zhihu/login`（5279）拿授权 URL + `/api/zhihu/oauth-callback`（5296）建会话 → 回填 `SESSION["real_favorites"]` → 刷新徽标。
- 未配置 → 调用 `/api/zhihu/oauth-readiness`（5679），把「缺哪一项/每项作用/如何配」原样展示；给「演示会话」降级按钮（复用 `/api/zhihu/mock-session`）。

**路 C — 兜底**
- 手动导入（`/api/zhihu/import-favorites`，5885）与演示数据保持现状入口，文案改为「没有凭证时的体验通道」。

### 2.4 成功 / 失败口径（硬性验收）
- 成功：登录/同步成功 → 弹窗自动关闭 → 徽标与收藏列表刷新 → 洞察链预热命中缓存（`/api/insight/ready` 秒回）。
- 失败：**绝不把失败说成成功**。沿用 `zhihu_cli._run` 的 `{ok:false, error, code, action_url, hint}` 全量透出到弹窗；`AUTH_REQUIRED` 必须显示「未鉴权/去 init」，`CLI 超时` 显示「稍后重试」，**任何情况不得显示「收藏 0 篇」冒充空收藏**。

### 2.5 文件级改动
| 文件 | 改动 | 预估 |
|---|---|---|
| `web/index.html` | 新增 `loginOverlay`（三路卡片 + 状态区 + 同步按钮 + 失败 prompt 区）；`refreshDataSourceBadge` 的 `el_.onclick` 从 `openImportPanel()` 改为 `openLoginOverlay()` | +180~240 行 |
| `server/main.py` | 可选抽一个薄路由 `/api/zhihu/login/status`（聚合 auth_status + oauth_configured + readiness 三数据，避免前端三次请求）；其余复用现有端点，**不改 `_auto_sync_once` 语义** | +40~60 行 |

### 2.6 可自动化验收
1. 点击 `#dataSrc` → `loginOverlay` 可见三路；`node --check` 通过。
2. Access Secret 已配置路径：点同步 → `favorites-status.mode=="real"` 且 `fav_source=="cli_self_account"` 且徽标文字含「本人账号」。
3. Access Secret 未配置路径：弹窗显示「未配置」+ 指引，不发起 sync，不显示「0 篇」。
4. OAuth 未配置路径：`oauth-readiness.missing` 至少含 `ZHIHU_OAUTH_APP_ID`；弹窗无「去授权」按钮（或置灰）。
5. 失败提示：mock 掉 CLI 子进程返回 `{ok:false, code:"AUTH_REQUIRED"}` → 弹窗出现「未鉴权」而非「0 篇」，断言正文不含「0 篇」。

---

## 3. 大事②：UI 知乎化（配色变量表 + 迁移清单 + 顺序）

### 3.1 原则
- **向知乎靠拢**：白底卡片、知乎蓝 `#0084ff`、小圆角、标题两行截断、蓝色链接、横向留白。
- **保留识别度**：**不复制**知乎 logo 与刘看山吉祥物；`brand-mark` 保持「修」字；三人格配色、人格 aura、气泡「性格」**只作为内容层强调色保留，不被知乎风抹掉**。
- **落地方式 = 新增皮肤，不是全局改色**：加一个 `data-skin="知乎"`（推荐默认，或作为评委演示默认），复用现有 `:root[data-skin=*]` 机制，**不破坏** 夜航/糖纸/纸墨/晨雾/机甲/熔岩/极光/鎏金 八套既有皮肤与人格 aura。

### 3.2 配色变量表（`data-skin="知乎"` 下覆盖）

| 变量 | 现值（纸墨暗色） | 知乎化建议值 | 作用域 |
|---|---|---|---|
| `--bg` | `#080b14` | `#f6f6f6` | 页面底 |
| `--bg2` | `#0c1120` | `#ffffff` | 主面板底 |
| `--panel` | rgba 白 4.5% | `#ffffff` | 卡片底 |
| `--panel-strong` | rgba 白 7.5% | `#f6f6f6` | 卡片内衬/输入框 |
| `--line` | rgba 白 9% | `#ebebeb` | 分隔线 |
| `--line-strong` | rgba 白 16% | `#d9d9d9` | 强边框/输入 focus |
| `--text` | `#eef1f8` | `#121212` | 正文 |
| `--dim` | `#8a93ad` | `#646464` | 次级文本 |
| `--faint` | `#7c86a3` | `#8590a6` | 弱文本/说明 |
| `--fg`(=text 别名) | — | 同 `--text` | 12 处历史引用 |
| `--p1`（主强调） | `#7c8cff` | `#0084ff`（知乎蓝） | 主按钮/下划线/选中 |
| `--p2`（次强调） | `#a78bfa` | `#0066db`（深蓝 hover） | 渐变另一端 |
| `--link`（新增） | — | `#175199` | 正文超链接 |
| `--amber` | `#fbbf24` | `#ff9607` | 少量强调/未读红点 |
| `--green/--red` | 保留 | 保留（语义色） | 成功/失败 |
| `--r-lg/--r-md/--r-sm` | 14/10/7 | `6px/6px/4px`（知乎小圆角） | 卡片/按钮 |
| 字体栈 | 系统字体 | 保持 | 已含 PingFang/YaHei |

> 三人格强调色**不进该表**：`:root[data-persona]` 三元组继续存在，仅在「人格署名/气泡边框/开关」小面积使用；主 chrome 走知乎蓝。这样「向知乎靠拢」与「三人格差异」在视觉上分层，不打架。

### 3.3 关键区域迁移清单与顺序

| 顺序 | 区域 | 迁移内容 | 为什么这个顺序 |
|---|---|---|---|
| 1 | **顶栏** | 白底；`brand-mark` 深藏青方角；persona 三钮改为蓝色文字 tab + 细下划线选中态；`#dataSrc` 改蓝底白字胶囊 + 圆形头像占位；`console/route/tour` 降为描边次按钮 | 评委第一眼落在顶栏 |
| 2 | **卡片基型**（收藏卡/技能卡/立场卡/快览卡） | 白底 + 1px `--line` + 8px 轻投影 + `border-radius:6px`；标题两行截断（`-webkit-line-clamp:2`）；「来自/来源」用 `--faint` | 第二眼在收藏列表 |
| 3 | **对话流** | 气泡改白底；助手回答套「知乎回答」式：头像圆 + 作者名 + 正文 + 底部溯源链接；用户消息保留浅蓝底右对齐（问题式） | 对话是产品主战场 |
| 4 | **侧栏** | 三区结构（01/02/03）**不动**；h3 加知乎蓝左色条/序号；资产 hero 按钮改蓝描边；tabs 选中态蓝下划线 | 侧栏已干净，只换皮 |
| 5 | **chips / 按钮** | 主按钮蓝底白字、次按钮描边、禁用态浅灰；`ct-more` 虚线语言保留 | 统一交互语言 |
| 6 | **overlay**（登录/磨评论/观点场/四格/问问题） | 统一知乎卡片：顶标题栏 + 白底 + 底部动作条（蓝主按钮 + 描边次按钮） | 最后统一，避免中途返工 |

### 3.4 风险与验收
- 风险：`work/ai_flavor_audit.py` 统计 emoji/阴影/渐变数量，知乎皮肤若加投影可能「回退」。对策：知乎皮肤只**减**层次（阴影 ≤1 层、零发光、零渐变），使指标不升反降；若必须豁免，在 audit 里按 `data-skin="知乎"` 单列白名单，并写明理由。
- 验收：
  1. `node --check` 通过；`:root[data-skin="知乎"]` 变量覆盖全，无暗色残留对比度 <4.5 的文本组合。
  2. Playwright 快照：默认皮肤下顶栏白底 + `#0084ff` 主按钮可见；三处「参数」对比图（顶栏/卡片/对话）。
  3. 不破坏其它皮肤：切 8 套皮肤各截一帧，无白屏、无 JS 错误。
  4. 识别度自检：截图比对，无知乎 logo/刘看山元素；「修」字 brand-mark 仍在。

---

## 4. 大事③：可吸收架构（最重要 · 端口-适配器分层）

### 4.1 目标分层图

```
web/index.html（展示层，单页）
        │  HTTP /api/*
        ▼
server/main.py（装配层：路由注册 + 依赖注入 + 会话/client_id/CORS）
        │  只声明「谁依赖谁」，不写业务
        ▼
┌─────────────────────────────────────────────┐
│  routes/         薄路由（每域一个 router）      │  ← 知乎接入后基本不动
│  domain/         领域逻辑（认知loop/人格/复习/回写）│  ← 知乎接入后基本不动
│  ports/          能力接口 Protocol/ABC 定义      │  ← 知乎接入后保持签名不变
│  adapters/       数据源适配实现                   │  ← ★ 知乎接入只换这一层 ★
│      ├ zhihu_cli_adapter   (Access Secret 本人)  │
│      ├ zhihu_oauth_adapter (OAuth 访客)          │
│      ├ zhihu_import_adapter(手动导入)            │
│      ├ zhihu_demo_adapter  (演示/Mock)           │
│      └ models_adapter      (MiniMax/模型)        │
└─────────────────────────────────────────────┘
        │
        ▼
server/store.py（持久化：SQLite + 版本化迁移）
```

**核心卖点（写进 docs/ARCHITECTURE.md 的一句话）**：
> 「如果知乎官方要吸收这套系统，只需把 `adapters/zhihu_*` 换成官方 API v1 服务，`ports/` 与 `domain/` 一行不改；模型换成知乎接入的模型服务，`models_adapter` 一处替换。」

### 4.2 能力接口清单（ports/，5 个）

| Port（协议名） | 职责 | 关键方法签名（示意） | 现适配器 | 知乎接入后切换点 |
|---|---|---|---|---|
| `FavoritesReadPort` | 收藏读取 | `auth_status()`, `list_favorites(limit)`, `get_item(url)` | `zhihu_cli_adapter`（Access Secret） | 官方 `developer.zhihu.com/api/v1/user/collections`（Bearer token） |
| `ContentUnderstandPort` | 内容理解 | `brief()`, `breakdown()`, `discuss_panel()`, `insight_chain()` | `models_adapter` + `search/question_answers` | 知乎 native search/answers 官方接口 + 接入模型 |
| `PersonaChatPort` | 人格对话 | `chat(persona, history, sources)->reply` | `domain/persona` + `models_adapter` | 只换「系统提示里喂入的内容 API」，对话域不含知乎逻辑 |
| `ReviewSchedulePort` | 复习调度 | `due()`, `narrate()`, `submit(claim, rephrase)` | `spaced.py`（本地 FSRS） | 本地 FSRS 不变；可增官方「学习记录」写回 |
| `WriteBackPort` | 回写 | `publish_draft()`, `polish_comment()`, `polish_question()` | 前端「复制 + 打开发布页」（无服务端写） | 若官方开放写 API，替换为真实 post |

> 每条 Port 只依赖语言内置/其他 Port，不 import 具体 adapter——这是「换适配器不动领域」的技术保证。

### 4.3 「若知乎接入哪层换成官方服务」标注表（给评委看的映射）

| 现在的实现 | 知乎接入后换成 | 不动的东西 |
|---|---|---|
| `zhihu_cli.py`（子进程 CLI，只读） | 官方开放平台 REST API v1（鉴权 Bearer/签名） | domain 认知 loop、速览层、洞察链、溯源 |
| `zhihu_auth.get_favorites()`（httpx 手搓） | 官方 SDK / 官方 collections 端点 | ports 签名、会话建立流程 |
| `models_adapter`（MiniMax 免费） | 知乎接入的模型服务 | 全体 prompt/判据/甘草线 |
| 前端「复制+去知乎」 | 官方写 API 的 `WriteBackPort` 实现 | UI 草稿卡、判据 gate |

### 4.4 密钥管理规范（写进 docs，代码不写死）
1. **三类密钥分池**：① Access Secret（本人只读）② App ID/App Key/Redirect（访客 OAuth）③ 模型 API key。
2. **存放优先级**：环境变量 > `server/secret_local.py`（`.gitignore` 已隔离）。模板 `deploy/secret.example.py`。
3. **传输红线**：不进源码、不进日志、不进前端响应、不进 ZIP（`pack_zip.py` 白名单 + `.gitignore` 双保险；打包后 `--verify` 必跑）。
4. **打印规则**：只打印变量名 / 是否 set，**绝不打印值**。
5. **重启规程**（继承 play4/play5 已固化的 PEB 流程）：运行进程 env 读密钥 → `tmp/` 临时 env 文件（用后即删、不入库）→ Stop-Process → source 后 nohup 启动 → `/api/health` 200。
6. **可观测**：`/api/zhihu/oauth-readiness` 报「缺哪一项+如何配」，供凭证 12.05 到位后 1 分钟内切换。

### 4.5 sqlite schema 迁移友好（store.py 演进）
现状 `user_state` 是单 JSON blob（天然对**加字段**宽容，但不支持按字段查询）。演进分三步，全部向后兼容：
1. `payload` 顶层加 `schema_version`；`init()` 幂等增加 `migrations(id, applied_at, note)` 表。
2. 迁移写成「版本 n→n+1」纯函数链，启动时按序执行，缺数据不崩、重复执行幂等。
3. 预留 `user_zhihu_map(client_id, zhihu_uid, updated)` 映射表：知乎吸收按 uid 迁移数据、避免 `client_id`（本地 UUID）与知乎 uid 脱钩。
- 诚实结论：`user_state` 的 JSON 形态**当前够用**，先加版本字段即可；不要提前拆成规范化宽表——那是知乎吸收后按官方数据模型定，现在拆是过度设计。

### 4.6 docs/ARCHITECTURE.md 大纲（新增文件）
1. 一句话定位与「可吸收」声明
2. 分层图（4.1）+ 各层职责与文件清单
3. 能力接口清单（4.2）
4. 「知乎接入哪层换官方服务」映射表（4.3）
5. 数据流时序：登录 → 收藏 → 内容理解 → 人格对话 → 复习 → 回写
6. 密钥管理规范（4.4）
7. 持久化与 schema 迁移（4.5）
8. 红线与诚实防线（数据降级、不代发、不装）
9. 部署与打包（Procfile / pack_zip / 环境变量）

### 4.7 3 个架构 Sprint + 风险回滚点

**ARCH-1（地基 · 收藏数据源适配层）**
- 内容：定义 `ports/FavoritesReadPort`；把 `zhihu_cli.py` / `zhihu_auth.py` / import / demo 四个数据源收进 `adapters/`，统一 `list_favorites()` 返回结构；`my-favorites`/`favorites-status`/`sync-from-cli` 改走 Port。
- 范围边界：只动「收藏读取」一条链，**不碰** content/persona/review/write 域。
- 回滚点 A：`git tag arch-1-before`；若回归，`git revert` 单个提交即可回到直接 import 旧路径（旧 import 保留为 `legacy_*` 别名，不删）。

**ARCH-2（领域层 · 认知/对话/复习/回写抽域）**
- 内容：把 main.py 里散落的领域函数按 Port 归位到 `domain/`（认知 loop、人格 VOICE、FSRS 复习、回写 gate）；`main.py` 只留路由注册与装配；**Signature 与行为零变化**（纯搬家）。
- 范围边界：`spaced.py`（FSRS 公式）与 `_publish_gate` 判据**内部字节级不动**，只挪位置。
- 回滚点 B：`git tag arch-2-before`；每个域独立 commit，可单域 revert；每个 Sprint 末跑 694 基线。

**ARCH-3（路由瘦身 + 文档 + schema 版本化）**
- 内容：按域拆 `routes/*`；落地 `schema_version` + migrations 表；写全 `docs/ARCHITECTURE.md`；密钥规范成文；`/api/zhihu/capabilities` 改读 Port 注册表（运行时列出「已接适配器」）。
- 范围边界：纯结构性与文档，无功能新增。
- 回滚点 C：`git tag arch-3-before`；`main.py` 保留「聚合路由」入口，拆分的 routes 是可插拔 import，关闭即回退到单文件。

---

## 5. 大事④：play5 Sprint3 收官（并入排期）

> 依据 `work/play5_plan.md §7.2 Sprint 3（P2）`。本轮是增量，不动已定盘的 Sprint1/2 判据与数据结构。

| 项 | 内容 | 红线 / 诚实约束 |
|---|---|---|
| ① 声线补齐到两种能力 | `ask/polish`（问问题）与 `answer/frame`（写成回答）加入 先生/阿修/月见 三人格差异（提问方式 / 四格占位），前端 `persona-text.js` 与后端 `_AF_PLACE` 同源 | 声线特征词沿用已验收口径；不新造机制 |
| ② 本人创作评论 `me comments` | 新增 `zhihu_cli.me_comments(content_url)` 包装 + 端点读「**本人创作下**」的评论；UI 诚实标注「这是你自己内容下的评论」 | 只读本人创作；第三方收藏的评论区依旧拿不到，不冒称 |
| ③ 选题推荐 `question recommend` | `zhihu_cli.question_recommend()` 包装 + 入口「我该答什么题」 | `access_secret_owner` 配额；失败诚实降级 |
| ④ 草稿/评论草稿历史 | `SESSION["drafts"]`（最近 5）与 `SESSION["comment_drafts"]`（最近 3）轻量回看 | 只做回看，不假装已发布 |

**文件级**：`server/zhihu_cli.py` +`me_comments()`/`question_recommend()`（各 ~30~40 行，诚实失败返回）；`server/main.py` 2 个新端点 + 声线分支（~100~140 行）；`web/index.html` 入口 + 历史面板（~120~180 行）；`web/persona-text.js` 声线（~20 行）。

**验收**：新增 `work/play5_s3_test.py`；三声线特征词命中三组；`me comments` 只返回本人创作（fixture 断言）；选题推荐失败落诚实空态；两历史面板可打开不回写。

---

## 6. 测试与优化计划

### 6.1 基线口径（诚实）
「694 基线」为历史全量回归项数（`work/persona2_plan.md §F4`）。本轮把它冻结为**功能不退化底线**，但**总数会随新增测试上浮**，报告须同时写「基线 694 全绿 + 新增 N 项全绿（总计 694+N）」，避免「694 变多」被误读为回归。

### 6.2 全量回归最终顺序（每层通过才能进下一层）
1. **语法层**：`ast.parse(server/main.py)` + 抽取内联 JS 后 `node --check`（`persona-text.js`/`handbook.js` 单独 `node --check`）。
2. **契约层（httpx 直驱，新件优先）**：登录弹窗双路 · 知乎皮肤变量 · 架构重构后五个 Port 冒烟 · play5 S3 新端点。
3. **既有套件层**（现行全绿集合，任一红即返工）：`persona_stress(9)` / `persona_diff(7)` / `free_chat(6)` / `launcher(40)` / `quickpeek(31)` / `play3(36)` / `play4 S1(48)` / `play4 S2(14)` / `play4 S3(52)` / `play5 S1(109)` / `play5 S2(77)` / `favorites_personalization(8)` / `import_favorites` 等。
4. **前端回归层（Playwright 多层硬宽）**：1440 / 820 / 390 三档；8 套皮肤快照；登录弹窗、磨评论、观点场、四格、问问题、侧栏三区、速览层，全过零 JS 错误。
5. **打包层**：`python work/pack_zip.py --verify`（白名单包内含 `server/main.py`/`web/index.html`/`requirements.txt`，不含 `secret_local.py`/`data/`/`.db`）。

### 6.3 play4 / play5 新增件最终顺序
1. `play5_s3_test.py`（本轮新）
2. `play5_s2_test.py`（77）
3. `play5_test.py`（109）
4. `play4_s3_test.py`（52）→ `play4_s2_test.py`（14）→ `play4_test.py`（48）
5. 基础态回归（play3 → quickpeek → launcher → free_chat → persona_diff → persona_stress）

### 6.4 性能检查点（超阈值即不进演示）
| 指标 | 目标 | 说明 |
|---|---|---|
| `/api/health` | P50 < 50ms | 服务探活 |
| `favorites-status`（含 `_auto_sync_once`） | 首拉 ≤ 60s（CLI 上限内），再次 ≤ 100ms（已置 `auto_sync_ok`） | 首屏真实收藏 |
| `/api/insight/ready` | 预热后 < 1s（命中缓存） | 首屏洞察链 |
| `/api/chat` 单轮 | budget 25s 超时 / 40s 预算内 | 模型延迟护栏 |
| 全量回归墙钟 | 每层单独计时，总长记录在案 | 异常慢（>20% 上浮）要归因 |
| 冷启动到可交互 | demo 态 < 3s；real 态首拉后 < 1s | 评委可感知 |

---

## 7. 总排期（整合四件大事 + Sprint3 + 测试）

| # | Sprint | 内容 | 出口标准 | 回滚/安全网 |
|---|---|---|---|---|
| 0 | 预备（0.5 天） | 冻结 694 基线、`git tag base`、测试排序脚本就位、密钥规范草稿 | 基线绿 + tag 建立 | — |
| 1 | 登录入口 + 双数据源门户（同步并行 ARCH-1 地基）（0.5–1 天） | §2 登录弹窗双路 + §4.7 ARCH-1（收藏 Port/适配器） | 登录弹窗三路可演示；收藏读取全走 Port；`favorites-status`/`my-favorites` 行为不变 | `arch-1-before` tag |
| 2 | UI 知乎化（0.5–1 天） | §3 知乎皮肤 + 六区域迁移 | 默认知乎皮肤截图达标；8 皮肤无回归；audit 指标不回退 | `git tag ui-before` |
| 3 | 可吸收架构主体（1–1.5 天） | §4.7 ARCH-2（领域层搬家）+ ARCH-3（routes/文档/schema 版本） | 五 Port 冒烟绿；`docs/ARCHITECTURE.md` 完稿；694 基线复跑绿 | `arch-2-before`/`arch-3-before` tag |
| 4 | play5 Sprint3 收官（0.5–1 天） | §5 声线补齐 + `me comments` + 选题推荐 + 草稿历史 | `play5_s3_test.py` 全绿；基线复跑绿 | 增量只在 adapter/端点，可 revert |
| 5 | 测试与优化收官（0.5 天） | §6 全量回归 + perf 检查点 + `pack_zip --verify` | 694+N 全绿；性能表逐项达标；ZIP 干净 | 打包 verify 兜底 |

> 若赛事凭证 12.05 到位晚于 Sprint 1：登录弹窗路 B 保持「等凭证」诚实态即可展示，不影响 Sprint 2–5；凭证一到，按 §4.4 密钥规范 1 分钟内切真实访客登录。

---

## 8. 凭证与数据限制 · 诚实声明（写进产品与文档，不藏）

1. **Access Secret（本人账号）**：只能**读自己**的收藏/关注/创作/本人创作下评论。**无任何发布命令**（`zhihu-cli 0.6.3` 实测 side_effect 仅 knowledge upload）。`me favorites recent` **无分页**、`favorites lists` 列表接口**忽略 offset**——所以「40 篇」是「最近一批」，不是完整历史，界面必须沿用现有 `note` 话术。
2. **OAuth（访客登录）**：需赛事下发 App ID/App Key + 公网 HTTPS 回调；当前**未到手**，故路 B 是「凭证到位即插即用」而非「现在就能用」。
3. **第三方收藏的评论区**：现凭证拿不到；只能读「问题下回答摘要」或「全网搜索讨论」，**永远标注来源，不冒称「该文章评论区」**（play5 三档已落实，架构层用 `ContentUnderstandPort` 显式返回 `data_mode` 固化此纪律）。
4. **阅读进度**：知乎不提供，`read_pct=None`，下游据此闭嘴、不编「读了 0%」。
5. **知乎正文对未登录请求 403**：真实全文依赖 OAuth/CLI 能力，本地正文库只兜底演示文章。

> 一句话口径（答辩用）：**「我们能读到你自己的收藏并诚实讲它；能帮你把想法磨成可复制的知乎文案；但不能代你发、不能读别人内容的评论区、也不假装读过我们手上没有的正文。」**

---

## 附：本方案最终交付清单
- [ ] `work/zhihu_native_plan.md`（本文件）
- [ ] `docs/ARCHITECTURE.md`（Sprint 3 产出，大纲见 §4.6）
- [ ] `web/index.html` 登录弹窗 + 知乎皮肤
- [ ] `server/` 分层：`routes/` `domain/` `ports/` `adapters/` + `store.py` 版本化迁移
- [ ] `server/zhihu_cli.py` 新增 `me_comments()` / `question_recommend()`
- [ ] `work/play5_s3_test.py` + 全量回归 + 性能报告