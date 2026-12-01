# adapters/ —— 知乎接入只换这一层

> 架构 Sprint-1（地基）交付。依据 `work/zhihu_native_plan.md` §4「大事③ 可吸收架构」。
> 本目录是分层图里唯一允许随「知乎官方吸收」而替换的层；
> `server/ports.py`（能力签名）与领域逻辑（认知 loop / 人格 / FSRS / 回写判据）一行不改。

## 现状（诚实）

- 本轮只收**收藏读取**一条链（ARCH-1 范围边界）：`data_source_adapter.py`
  把 `zhihu_cli`（本人账号）/ `zhihu_auth`（OAuth 访客）/ mock（演示）三态
  以**薄封装**闭合到统一入口 `list_favorites()`，内部只是转发现有函数。
- **main.py 零改动**：现行路由（`my-favorites` / `favorites-status` /
  `sync-from-cli`）仍走旧 import 路径；`_auto_sync_once` 的三态语义
  （写会话 / 重试上限 / 成功标记）一字未动。适配器是无状态只读转发，
  不写 SESSION、不触发 auto_sync，重复调用幂等。
- content / persona / review / write 四个域的适配器归架构 Sprint-2/3，
  本轮不做；它们的能力签名与既有函数登记已在 `server/ports.py`。

## 「若知乎接入：把哪些函数替换成官方服务」映射表

### 收藏读取（本目录已闭合）

| 适配器函数 | 现在转发到 | 知乎接入后替换为 | 不动的东西 |
|---|---|---|---|
| `auth_status()` | `zhihu_cli.auth_status()`（子进程探测） | 官方开放平台鉴权状态接口（Bearer/签名） | `FavoritesReadPort.auth_status` 签名；只报配没配、不回传密钥 |
| `list_favorites(source="cli")` | `zhihu_cli.recent_favorites(limit)` | 官方 `developer.zhihu.com/api/v1/user/collections`（本人） | 统一条目结构 `{title,url,type,excerpt,days_ago,read_pct}`；`read_pct` 未知=None |
| `list_favorites(source="oauth")` | `zhihu_auth.get_favorites(token, limit)`（httpx 手搓） | 官方 SDK / 官方 collections 端点（访客 Bearer） | OAuth 会话建立流程；失败诚实返回 |
| `list_favorites(source="mock")` | `zhihu_auth.MOCK_FAVORITES` | 保留（演示兜底永远需要） | 演示数据口径 |
| `favlists(limit)` | `zhihu_cli.favlists(limit)` | 官方收藏夹列表端点（注意 offset 限制） | 「不能承诺遍历全部」的诚实 note |
| `quota()` | `zhihu_cli.quota()` | 官方配额查询 | 配额护栏语义 |
| `get_item(url)` | `models.fetch_page_text(url)`（网页抓取，403 降级） | 官方正文端点（登录态正文不再 403） | 摘要降级路径与溯源口径 |
| `session_favorites(sid)` | `zhihu_auth.get_session(sid)` | 官方会话/用户体系（生产换 Redis） | 会话隔离（client_id 分区） |

### 其余四域（Sprint-2/3 建适配器时的替换点，先立此存照）

| 现在的实现 | 知乎接入后换成 | 不动的东西 |
|---|---|---|
| `zhihu_cli.question_answers()` / `search_zhihu()`（观点场数据源） | 官方 native search / question answers 接口 | 三档诚实降级；搜索摘要绝不冒充「该文章评论区」 |
| `budget.call()`（MiniMax 免费链 + 付费护栏） | 知乎接入的模型服务（未来 `models_adapter` 一处替换） | 全体 prompt / 判据 / 甘草线（降级链）/ 预算护栏 |
| `reffav.inject()`（人格系统提示喂入真实收藏） | 只换「喂入的内容 API」 | 对话域不含知乎逻辑；人格机制/声线/护栏 |
| `spaced.py`（本地 FSRS） | **不变**；可增官方「学习记录」写回 | FSRS 公式字节级不动 |
| 前端「复制 + 打开发布页」（无服务端写） | 官方写 API 的 `WriteBackPort` 实现 | `_publish_gate` 判据、UI 草稿卡；不代发红线直到官方开放 |

## 替换规程（给吸收方）

1. 保持 `server/ports.py` 五个 Protocol 签名不变（那是契约）。
2. 在本目录新增/改写对应 adapter，把转发目标换成官方服务；
   失败返回口径不变：`{ok:False, error, ...}`，绝不假成功。
3. 密钥按 `docs/ARCHITECTURE.md` §6 分池管理：环境变量 >
   `server/secret_local.py`（.gitignore 隔离），不进源码/日志/前端/ZIP。
4. 跑 `work/zhihu_native_verify.md` 第三节同款验证 + 十三套件回归。