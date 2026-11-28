# 知乎平台真实数据接入 · 实测证据

> 生成时间：2026-11-29 03:35 (UTC+8)
> 目的：用可复现的命令证明「内容来自知乎平台实时数据」，而不是本地 mock。

---

## 一、热榜：实时真实数据

**命令**
```python
httpx.get("http://127.0.0.1:8000/api/zhihu/hot", headers={"X-Client-Id": "..."})
```

**实测输出（2.1 秒，12 条）**

| 标题 | 链接 |
|---|---|
| 怎么看 DeepSeek 将多个核心算子优化至华为昇腾 950 的硬件极限 | `api.zhihu.com/questions/2110027159284863346` |
| 如何看待省文科状元石松称同窗年薪百万，自己月光 | `api.zhihu.com/questions/2109360222162764060` |
| 安徽、上海等地借助 AI 抓贪官，具体是怎么抓的？ | `api.zhihu.com/questions/2109199188017635797` |
| 曝一大厂裁员谈判时用信号干扰器防员工录音 | `api.zhihu.com/questions/2109732540470620377` |
| 如果把天山凿一个洞，让大西洋水汽进来 | `api.zhihu.com/questions/2109560773571777098` |
| 浙江一地被曝开始推行「1+5」模式，初中只读一年 | `api.zhihu.com/questions/2109991849590875008` |

**为什么这能证明是真实数据**
1. 链接是真实知乎 question id（19 位雪球 ID），不是自增假 ID；
2. 内容随日期变化（DeepSeek-昇腾、AI 抓贪官是当日话题）；
3. 耗时 2.1s 且带 `cached` 字段，说明走的是真实上游 + 缓存。

---

## 二、热榜拆解：真实来源可溯源

**命令**
```python
httpx.post("/api/zhihu/breakdown", json={"title": ..., "url": ...})
```

**实测（8.2 秒）**
```
字段: query / search_count / sources / background / stances / question
sources: 6 条，每条含 title / url / site / snippet
```

**来源样例（真实可点）**
- 《AI如何"揪"出贪官？——技术反腐的能效与边界》 `m.toutiao.com/group/7713227630832566824`
- 《供应商连正常见面都不敢，AI 让陈年旧账里的贪腐无处藏身》 `sina.com.cn`
- 仙居发布微博 `m.weibo.cn/detail/5370298289623019`

---

## 三、诚实的边界（这一节最重要）

**现状**：拆解来源是**全网搜索**（头条/新浪/微博/知乎），不是「知乎答主原文」。

**原因**：知乎文章与回答正文对非登录请求全量 403 反爬。
已在项目内验证：`fetch_page_text` 抓知乎 `zhuanlan.zhihu.com` / `www.zhihu.com/answer/*` 一律 403。

**因此**：
- 热榜（问题层）：**真实、实时、无需授权** ✅
- 收藏夹（用户数据层）：需 OAuth 授权，赛事凭证 12.05 到位
- 回答正文（答主观点层）：需 OAuth 才能引用原文 ⚠️

**这意味着**：现在能证明「内容与知乎平台实时同步」，
但还不能证明「引用了某个具体答主的原话」。

**OAuth 到位后只需设 4 个环境变量即可切换**（代码已就绪）：
```
ZHIHU_CLIENT_ID / ZHIHU_CLIENT_SECRET / ZHIHU_REDIRECT_URI / ZHIHU_OAUTH_BASE
```
本地已用 stub 跑通全链路 8/8（`work/oauth_stub_test.py`），
包括：授权跳转 → 回调换 token → 拉取 profile → 拉取收藏夹 → 写入会话。

---

## 四、收藏夹差异化（已可证）

用户强调「每个用户收藏夹不一样」。三层证据：
1. API 层：`work/fav_diff_evidence.py`（top_topics / 沉浸流不同）
2. 句子层：taste 屏四维取特征（同屏不同话）
3. 界面层：`work/ui_per_user_test.py` 4/4

**界面层实测**
| | 用户A（考研） | 用户B（创业） |
|---|---|---|
| 画像条 | 教育 2 · 学术 1 · 社会 1 | 商业与经营 4 |
| taste | 基本都关于「教育与成长」 | 基本都关于「商业与经营」 |
| finale | 《普通家庭的孩子怎么往上走》400 天 | 《小生意怎么和连锁品牌竞争》300 天 |

---

## 五、复现方式

```bash
cd E:/Alma/2026-11-25/chat-mww7kkzo
python work/verify_layers.py        # 四层验收（接口/活性/结果/差异）
python work/ui_per_user_test.py     # 两人界面差异
python work/oauth_stub_test.py      # OAuth 全链路（stub）
```