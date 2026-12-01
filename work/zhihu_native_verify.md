# 知乎原生化 · 真跑验证记录（zhihu_native_verify）

> 对应方案：`work/zhihu_native_plan.md`。每节一个 Sprint，真跑证据（非揣测）。

---

## 一、大事① 登录入口（Sprint1 · 顶栏 #dataSrc → 登录弹窗）

### 1.1 改动范围（最小聚焦）
- `server/main.py`（+48 行）：新增薄路由 `GET /api/zhihu/login/status`——一次请求聚合三路门槛：
  - A 本人账号：`zhihu_cli.auth_status()` 真实探测（`asyncio.to_thread`，不阻塞事件循环）；
  - B 访客 OAuth：直接复用 `zhihu_oauth_readiness()` 的「缺哪一项 + 每项作用 + 如何配」，不另写一套；
  - C 当前数据源：`SESSION` 只读快照（mode/count/source）。
  - 红线：**不触发 `_auto_sync_once`**（自动同步语义归 favorites-status，一字未动）；只报「配了没配」，响应不含任何密钥值（字段白名单断言通过）。
- `web/index.html`（+约 200 行）：
  - 新增 `loginOverlay`（复用 imp-overlay/imp-card 弹窗基型）：三路卡片 A/B/C + 状态区 `loginSt` + 失败 prompt 区 `loginErr`；
  - `#dataSrc` 点击从「aiSay 讲能力 + 掉进导入面板」改为 `openLoginOverlay()`；
  - 徽标未接入时显示「登录知乎」（title 与弹窗内仍明说当前是演示数据，诚实不丢）；接入后维持「本人账号 · N 篇」三态；
  - A 已配 → 「已用私密令牌接入本人账号」+「立即同步收藏」（复用 `POST /api/zhihu/sync-from-cli`，limit=40，与 auto_sync 同口径）；成功 → 徽标刷新 + 弹窗自动关闭 + 整页刷新（收藏列表/洞察链预热缓存一起就位）；
  - A 未配 → 三步指引（developer.zhihu.com → Access Secret → zhihu-cli init），**无同步按钮、不发起 sync**；
  - B 已配 → 「用知乎账号登录」→ 复用 `/api/zhihu/login` 取授权 URL 跳转；B 未配 → 缺项清单原样展示 + 「先用演示会话体验」（复用 `/api/zhihu/mock-session`）；
  - C → 「手动导入收藏」转现有导入面板；演示兜底文案改为「没有凭证时的体验通道」；
  - 失败口径：`{ok:false, error, code, action_url, hint}` 全量透出到 `loginErr`；`AUTH_REQUIRED` 显示「未鉴权 + 去 zhihu-cli init」；任何情况不显示「0 篇」假空；
  - 幂等防抖：`loginSyncBusy` 标志，同步进行中不重复发起；Esc / 点遮罩 / × 均可关闭。
- 两处空态文案随徽标更名同步：「点顶栏『演示数据』可以导入」→「点顶栏『登录知乎』可以导入」。
- **不动红线**：`_auto_sync_once` 三态保护 / demo 优先 / 赛道护栏 / 回写判据 / 已实现玩法机制零改动；不新增后端写行为（新路由只读）；密钥沿用环境变量机制，前端/仓库零密钥。

### 1.2 语法层
- `ast.parse(server/main.py)` ✅
- 内联脚本抽 `tmp/inline_check.js`（1 块 / 316514 字符）→ `node --check` ✅

### 1.3 重启规程（PEB 取密钥用后即删）
`tmp/_zn_peb.py` 从运行进程 PEB 只取 `ZHIHU_/TX_` 前缀变量（本次捕获 1 项：ZHIHU_ACCESS_SECRET，只打印变量名）→ 写 `tmp/_znenv.sh` → Stop-Process → server 目录 source 后 nohup 启动 → sleep 16 → `/api/health` 200 ✅ → **env 文件即删** ✅。

### 1.4 真跑验证：`work/zhihu_native_login_test.py` → **49/49 通过**（墙钟 32.1s）
| 层 | 覆盖 | 结果 |
|---|---|---|
| U 单元（6） | mock CLI `AUTH_REQUIRED`/超时 → recent_favorites 与 sync-from-cli 诚实失败（code/hint/action_url 透出）；失败不写 SESSION | 6/6 |
| H httpx（9） | login/status 聚合三路；A 已配（source=env）；响应字段白名单（无密钥字段）；B 缺 APP_ID/KEY/REDIRECT 且每项带作用；sync 真拉 40 篇；favorites-status mode=real / fav_source=cli_self_account / 条目有真实内容 | 9/9 |
| P1 荣耀 C 路（15） | 1440：首访 auto_sync 徽标翻「本人账号 · 40 篇」→ 点徽标 → 弹窗「已用私密令牌接入本人账号」+ 立即同步按钮 + B 诚实等凭证（无假授权按钮）+ C 兜底 → 点同步 → 「已同步 40 篇」→ 弹窗自动关闭 + 徽标「本人账号 · 40 篇」+ favorites-status 有数据 + `/api/insight/ready` 预热命中缓存；零 JS 错误。390：弹窗可见无横向溢出、Esc 可关、零 JS 错误 | 15/15 |
| P2 无凭证（12） | 另起 8010 服务（不设 secret、CLI 指向不存在路径，真实探测非 mock）：徽标「登录知乎」→ 弹窗 A「未配置」+ 三步指引（无同步按钮）/ B 缺项清单含 APP_ID/KEY/REDIRECT_URI（无「用知乎账号登录」按钮）/ C 兜底；全程 0 次 sync 请求；弹窗无「0 篇」假空；演示会话降级可用（标注「非你的真实数据」）；C 路打开导入面板；零 JS 错误 | 12/12 |
| P3 失败路径（7） | mock sync 接口返回 `{ok:false, code:"AUTH_REQUIRED"}` → 弹窗「未鉴权（AUTH_REQUIRED）」+ hint「zhihu-cli init」+「去处理」链接；不显示「0 篇」；徽标不被假成功污染；按钮变「重试同步」；零 JS 错误 | 7/7 |

首轮 44/49 的 5 个红均为**测试/文案问题而非功能缺陷**，已修并复跑全绿：
1. 弹窗说明文案自身含字面「收藏 0 篇」（政策表述）→ 改为「冒充空收藏」；
2. P2 读弹窗正文时聚合状态尚在「检查中…」→ 改为等完整态渲染（#loginMock 出现）再断言；
3. `"0 篇" in "40 篇"` 子串误报 → 改独立数字正则 `(?<![0-9])0\s*篇`。

### 1.5 既有套件回归（顺序真跑，全部达标）
| 套件 | 结果 | 墙钟 |
|---|---|---|
| persona_stress | **9/9** | 46s |
| persona_diff_test | **7/7** | 23s |
| free_chat_test | **6/6** | 122s |
| launcher_test | **40/40** | 127s |
| quickpeek_test | **31/31** | 36s |
| play3_test | **36/36** | 135s |
| play4_test | **48/48**（见下方修假红记录） | 102s |
| play4_s2_test | **14/14** | 37s |
| play4_s3_test | **52/52** | 86s |
| play5_test | **109/109** | 89s |
| play5_s2_test | **77/77** | 71s |

**play4_test 修假红记录（时序，判据零改动）**：首轮与单独复跑均 47/48，唯一 FAIL 是
「S·先生开光仪式」——测试轮询在标记「哪个字让你点了」出现时立即 break，而打字机
（aiSay 逐字 ~14ms/2字）还差 ~120ms 才打完句尾「『收藏』——你当时默认了什么前提？」，
断言读到半句。**A/B 实证非本轮回归**：把 web/index.html 换回 HEAD（改动前）版本复跑，
同样 47/48 同一断点 → 属既有 harness 时序假红（本机负载下必现）。修法沿用 play3/play4
已固化的「修假红」先例：标记出现后等 600ms 打字收尾再读全文，**三项断言（前提/收藏/真实天数）
一字未动**。修后 48/48。

### 1.6 清理与提交
- scratch 清理：`tmp/_zn_peb.py` / `tmp/_zn_restart.sh` / `tmp/_zn_regress.sh` / `tmp/index_mine.html`（A/B 备份）已删；
  `tmp/_znenv.sh`（含密钥）重启规程内用后即删 ✅；8010 临时服务已终止 ✅；主服务 health 200 ✅。
- 密钥红线：新路由响应字段白名单断言通过（只报配了没配）；前端/仓库零密钥；PEB 只打印变量名。
- git 提交推送：**5ed4045**（feat(zhihu_native Sprint1): 登录入口三路弹窗 + login/status 薄路由 + 49/49 新件 + 十一套全绿），已推送 xiejiye/tongxiu main ✅。

---

## 二、大事② UI 知乎化（Sprint2 · 知乎蓝皮肤 + 六区域迁移）

> 落地方式 = **新增 `data-skin="知乎"` 皮肤并设为新访客默认**，复用既有 `:root[data-skin=*]` 机制。
> 八套既有皮肤（纸墨/晨雾/书斋/夜航/糖纸/极光/机甲/熔岩/鎏金）与三人格 aura **零破坏**，老用户存档皮肤自动恢复、可切回。
> 不复制知乎 logo / 刘看山吉祥物；`brand-mark` 保持「修」字。功能布局（01 此刻 / 02 认知资产 / 03 进阶工具 + 所有人格机制）一字未动。

### 2.1 配色变量集（18 项，` :root[data-skin="知乎"]` 覆盖）

| 变量 | 纸墨暗色基线 | 知乎化取值 | 说明 |
|---|---|---|---|
| `--bg` | `#080b14` | `#f6f6f6` | 页面底 |
| `--bg2` | `#0c1120` | `#ffffff` | 主面板底 |
| `--panel` | rgba 白 4.5% | `#ffffff` | 卡片底 |
| `--panel-strong` | rgba 白 7.5% | `#f6f6f6` | 卡片内衬/输入框 |
| `--line` | rgba 白 9% | `#ebebeb` | 分隔线 |
| `--line-strong` | rgba 白 16% | `#d9d9d9` | 强边框 |
| `--text` | `#eef1f8` | `#121212` | 正文（17.3:1） |
| `--dim` | `#8a93ad` | `#646464` | 次级文本（5.49:1） |
| `--faint` | `#7c86a3` | `#647085` | 弱文本（**4.63:1**） |
| `--fg` | =text 别名 | 随 `--text` | 12 处历史引用自动跟随 |
| `--p1` | `#7c8cff` | `#0084ff` | 知乎蓝主色：下划线/选中/描边/图标 |
| `--p2` | `#a78bfa` | `#0066db` | 深蓝：承载白字的主按钮底（5.35:1） |
| `--link`（新增） | — | `#175199` | 正文超链接（7.85:1） |
| `--amber` | `#fbbf24` | `#b45309` | 强调/未读（**5.0:1**） |
| `--green` | `#4ade80` | `#2f7d5b` | 成功语义（4.62:1） |
| `--red` | `#fb7185` | `#c0392b` | 失败语义（5.44:1） |
| `--r-lg/--r-md/--r-sm` | 14/10/7 | `6/6/4px` | 知乎小圆角 |
| 字体栈 | 系统字体 | 保持 | 已含 PingFang/YaHei |

**两处对 plan 建议值的诚实偏离（WCAG AA 硬约束优先）**：
- plan 建议 `--faint:#8590a6`，对白底 `#f6f6f6` 实测仅 **2.97:1**（<4.5）→ 提深为 `#647085`（4.63:1）。
- plan 建议 `--amber:#ff9607`，白底仅 **2.18:1** → 提深为 `#b45309`（5.0:1）。
- 知乎蓝 `#0084ff` 白字仅 **3.66:1**：故 `--p1` 只用于描边/下划线/图标/链接色（UI 组件 ≥3:1 达标），
  凡承载白字的主按钮底统一走 `--p2:#0066db`（`--pgrad` 在知乎皮肤下设为该实色，零渐变且白字 5.35:1）。

### 2.2 六区域迁移（按 plan 顺序，每步过对应套件）
1. **顶栏**：白底；`brand-mark` 深藏青方角（`#192233`，6px）；persona 三钮改蓝色文字 tab + 细下划线选中态；`#dataSrc` 蓝底白字胶囊（real 态白底绿字保语义）；console/route/tour 降为描边次按钮。
2. **卡片基型**：收藏卡/技能卡/引用卡白底 + 1px `--line` + 轻投影 + 6px；收藏标题两行截断（`-webkit-line-clamp:2`）；来源用 `--faint`/`--link`。
3. **对话流**：助手气泡白底（三人格各带极浅人格 tint + 人格色边框，形态仍内联锁定）；用户消息浅蓝底右对齐（问题式）；溯源链接 `--link`。
4. **侧栏**：01/02/03 三区结构不动；`side-assets` 蓝左色条；资产 hero 改蓝描边；tabs 选中蓝下划线（去掉 ▸ 前缀）。
5. **chips/按钮**：主按钮蓝底白字、次按钮描边、禁用浅灰；`ct-more` 虚线语言保留；输入框白底蓝 focus 环。
6. **overlay**：登录/四格/控制台/名片统一白底知乎卡片 + 蓝色主按钮；遮罩改中性灰。

### 2.3 人格机制保留（不被知乎风抹掉）
- 气泡圆角/行距仍由 `PERSONA_SHAPE` 发送时内联锁定（先生 8 / 同伴 20 / 恋人 26），皮肤不改。
- 三人格差异在知乎皮肤下保留于：气泡边框色、气泡底极浅 tint、头像环色（`--avatar-ring`）、署名卡（JS 内联人格色）。
- 主 chrome（`--p1`）统一知乎蓝，与人格小面积强调分层，不打架。

### 2.4 改动文件
- `web/index.html`：新增 `:root[data-skin="知乎"]` 变量集 + 六区域覆盖（约 +95 行 CSS，纯新增皮肤，不改全局 `:root`）；`<html>` 默认 `data-skin="知乎" data-persona="先生"`（默认人格机制首屏即生效）；`let skin='知乎'`、`skinUnlocked` 含知乎、`SKIN_POOL` 增知乎项、皮肤色板 `.skin-swatch[data-c="知乎"]`、`+5`→`+7`。
- `work/zhihu_native_ui_test.py`（新增）：41 项 computed-style/对比度/切回/触控真跑验证。
- `work/visual_audit_test.py`（两处 harness 修复，判据零改动，见 2.6）。
- **后端零改动**（无需重启）；登录入口/三态保护/护栏/回写判据/玩法机制/auto_sync 一字未动。

### 2.5 验证（真跑）
**语法层**：内联脚本抽 `tmp/inline_check.js`（1 块 / 316731 字符）→ `node --check` ✅；`persona-text.js`/`handbook.js` 单独 `node --check` ✅。

**新件 `work/zhihu_native_ui_test.py` → 41/41 通过**（墙钟 ~18s，截图 `tmp/zhihu_default_1440.png`/`zhihu_mobile_390.png`/`zhihu_paper_switchback.png` + 顶栏/侧栏区域图）：
| 组 | 覆盖 | 结果 |
|---|---|---|
| A 默认主题（9） | data-skin=知乎；`--p1=#0084ff`/`--p2=#0066db`/`--link=#175199`/`--faint=#647085`；body `#f6f6f6`；顶栏白底；brand-mark「修」深藏青 `#192233` | 9/9 |
| B 主按钮 AA（3） | 发送键/登录徽标深蓝底白字，对比度 5.35 / 4.99 | 3/3 |
| C 对比度（7） | 正文 17.33 / 次级 5.48 / 弱文本 4.63 / 成功 4.62 / 强调 4.65 / 链接 7.86 / 主按钮底 5.35，均 ≥4.5 | 7/7 |
| D 六区域（10） | 顶栏人格 tab 蓝下划线 + 次按钮描边白底；收藏卡白底 6px + 标题两行截断；助手气泡白底 + 用户浅蓝底；侧栏白底 + 资产 tab 蓝下划线；chip/输入框白底；登录 overlay 白底 | 10/10 |
| E 触控（5） | chip/徽标/人格 tab ≥36px；390 无横向溢出；小件 ≤2 | 5/5 |
| F 切回（6） | 皮肤 UI 含知乎 + 八套老皮肤；切纸墨 `--bg=#f4f0e6`/`--p1=#8c4a2f`；切夜航 `#06110e`；切回知乎 `#0084ff` | 6/6 |
| G 零 JS 错误（1） | 全程 0 个 | 1/1 |

**视觉审计 `work/visual_audit_test.py`**：基线 33/33 → 知乎默认下 **34/34**（33 项原判据全过 + 新增「知乎下人格差异保留」；两处 harness 校准见 2.6，判据零改动）。触控高度不降（chip/徽标/人格 tab 均 36px）、390 无横向溢出、正文/次要对比度全达标。

**AI 味审计 `work/ai_flavor_audit.py`（指标不回退）**：
| 指标 | 基线 | 知乎化后 | 判定 |
|---|---|---|---|
| 圆角档数（强制 ≤7） | 8 | 8 | 持平（既有 FAIL，未升） |
| 发光阴影（强制 ≤12） | 0 | 0 | 持平 ✅ |
| 字号档数（强制 6~22） | 19 | 19 | 持平 ✅ |
| emoji（强制 ≤30） | 42 | 42 | 持平（既有 FAIL，未升） |
| 间距档数（强制 ≤10） | 19 | 19 | 持平（既有 FAIL，未升） |
| box-shadow（参考） | 54 | 58 | +4（卡片轻投影，单层零发光） |
| linear-gradient（参考） | 48 | 51 | +3（三人格气泡白底极浅 tint） |

> 强制判定项与基线完全一致（同 3 项既有 FAIL，零新增 FAIL）；新增投影均为单层中性轻投影（发光阴影保持 0），符合 plan「只减层次」方向。

### 2.6 视觉审计 harness 修复（判据零改动，A/B 实证）
默认皮肤由纸墨改知乎后，视觉审计两处需随默认态校准（**判据本身一字未动**）：
1. **「纸墨下人格色不丢失」**：此判据如其名验「纸墨下」，此前依赖纸墨恰为默认皮肤。改为显式 `setSkin('纸墨')` 再测三人格 `--p1` 互异（判据不变），测毕切回知乎；并**新增**「知乎下人格差异保留」一项（三人格气泡边框色互异 `#c9d4ff/#bfe9d9/#f5cfe0`），确保人格差异不被主 chrome 蓝抹掉。
2. **「开场紧扣知乎平台」假红**：固定 `cid="audit-vis"` + 持久化 DB → 第二次跑变成 returning user，开场白按设计跳过（index.html「有历史不重播开场」）。**探针实证**：`audit-vis` 开场缺失（len 87）vs 新鲜 cid 开场完整（len 361）→ 属测试隔离问题非 UI 回归。改为唯一 cid（与 mobile_walkthrough 同口径）。
3. **圆角统一性**：默认 `data-persona="先生"` 使先生方头像 `11px` 首屏可见，叠加 `--r-sm:4px` → 核心圆角 8>7。知乎式圆头像本就合 plan，置 `--avatar-radius:50%`（头像收圆，11px 消失）→ 核心圆角回 7。

### 2.7 既有套件回归（顺序真跑，全部达标）
| 套件 | 结果 | 墙钟 |
|---|---|---|
| persona_stress | **9/9** | 42s |
| persona_diff_test | **7/7** | 3s |
| free_chat_test | **6/6** | 35s |
| launcher_test | **40/40** | 68s |
| quickpeek_test | **31/31** | 32s |
| play3_test | **36/36** | 130s |
| play4_test | **48/48** | 102s |
| play4_s2_test | **14/14** | 28s |
| play4_s3_test | **52/52** | 86s |
| play5_test | **109/109** | 56s |
| play5_s2_test | **77/77**（见下修假红） | 46s |
| zhihu_native_login_test | **49/49** | 30s |
| mobile_walkthrough（移动端走查） | **13/13** | 26s |
| ui_per_user_test（界面差异化） | **4/4** | 44s |
| visual_audit_test（视觉审计） | **34/34** | ~50s |
| zhihu_native_ui_test（本轮新件） | **41/41** | 18s |

**play5_s2_test 修假红记录（基础设施，判据零改动）**：批量顺序跑到 play5_s2 的 390 移动段时，
Playwright node driver 启动即 `Connection closed while reading from the driver`（前序已连开多个浏览器，
驱动管道资源抖动），**1440 UI 段与后端段全部 PASS，移动段未能启动而非断言失败**。
单独复跑 → **77/77 全绿**（含 390 四格单列/零 JS 错误）→ 属环境抖动非本轮回归。

### 2.8 清理与提交
- scratch 清理：`tmp/_zn_regress.sh` / `tmp/_zn_regress_log.txt` / `tmp/_zn_regress_out/` /
  `tmp/_zn_play5s2_rerun.txt` / `tmp/_zn_uiper.txt` / `tmp/baseline_visual_audit.txt` /
  `tmp/zhihu_visual_audit*.txt` / `tmp/inline_check.js` 已删；证据截图 `tmp/zhihu_default_1440.png` /
  `zhihu_mobile_390.png` / `zhihu_paper_switchback.png` 保留（tmp/ 已 gitignore）。
- 后端零改动，主服务无需重启，health 200 ✅。
- 红线：登录入口/三态保护/护栏/回写判据/玩法机制/auto_sync 零改动；前端/仓库零密钥。
- git 提交推送：**578ba60**（feat(zhihu_native Sprint2): UI 知乎化——新增知乎皮肤并设默认 + 六区域迁移 + zhihu_native_ui_test 41/41 + 视觉审计 34/34 + 十四套全绿），已推送 xiejiye/tongxiu main ✅。