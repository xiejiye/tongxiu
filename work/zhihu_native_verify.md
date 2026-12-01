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