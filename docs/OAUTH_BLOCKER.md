# 知乎 OAuth 接入受阻 · 反馈材料

> 整理时间：2026-12-05
> 项目：认知修炼系统（黑客松 S3 · 项目 120192 · 应用 1217）

## 一句话

**APP_ID / APP_KEY 已下发并配置，但 OAuth 授权页始终返回 `Invalid Redirect URI`。**
回调地址已按要求填写、保存、发布；官方 Skill 下载地址 404；`developer.zhihu.com` 无自助配置入口。

---

## 证据 1：授权页报 Invalid Redirect URI

**授权 URL**（后端 `GET /api/zhihu/login` 生成）：

```
https://openapi.zhihu.com/authorize
  ?redirect_uri=https%3A%2F%2F1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com%2Fapi%2Fzhihu%2Foauth-callback
  &app_id=1217
  &response_type=code
  &state=demo
```

**页面返回**：

```
Invalid Redirect URI:
https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com/api/zhihu/oauth-callback
```

**赛事页面登记的「知乎登录回调地址」（已保存并发布）**：

```
https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com/api/zhihu/oauth-callback
```

两者**逐字符一致**（协议 https、域名、端口默认、路径 `/api/zhihu/oauth-callback`、无尾斜杠、无 query）。

**已排除**：
- 不是大小写/空格/全角问题（用脚本比对过字符串）
- 不是参数顺序问题（`redirect_uri` 前置 / `app_id` 前置都试过）
- 不是缓存问题（强制刷新 `Ctrl+Shift+R` 无效）
- 不是未登录问题（授权页能正常展示「同题异见 / 小看山zdETP / 确认授权」，只多一条红色错误）

**观察到的现象**：同一个 URL，有时整页正常（只显示授权卡片和「确认授权」）、有时带红色 `Invalid Redirect URI`。可能是配置同步/灰度过程中的中间态。

---

## 证据 2：官方 Skill 下载地址 404

赛事弹窗提供的地址：

```
https://zhstatic.zhihu.com/skill/zhihu-hackathon-skill_v2026.2.zip
→ HTTP 404（403 字节错误页）
```

相邻版本也全 404：

```
zhihu-hackathon-skill_v2026.1.zip  → 404
zhihu-hackathon-skill_v2026.3.zip  → 404
zhihu-hackathon-skill.zip          → 404
```

**但**：更新清单本身可访问，说明路径变了：

```
https://developer-cdn.zhihu.com/zhihu-cli/releases/stable/manifest.json  → 200
```

清单里的 skill 是 **0.8.0**：

```json
"skill": {
  "latest_version": "0.8.0",
  "url": "https://developer-cdn.zhihu.com/zhihu-cli/releases/stable/skill/0.8.0/zhihu-cli-skill-0.8.0.zip",
  "size": 145646
}
```

**我们从新地址下载了 0.8.0（sha256 校验通过）并阅读了里面的 `hackathon-oauth.md`**，其中写道：

> 实际授权联调前，核对 `redirect_uri` 的协议、域名、端口、路径、尾部斜杠和固定 Query 参数与**赛事页面登记值**完全一致。

我们已核对一致，仍被拒。

---

## 证据 3：无自助配置入口

| 位置 | 结果 |
|---|---|
| 黑客松「编辑项目信息」→「知乎登录回调地址」 | 可填、可保存、已发布，但**不同步到 OAuth 白名单**（授权页不认） |
| `developer.zhihu.com` → 个人中心 | 只有数据 API（直答/搜索/知识库），**无 OAuth 应用管理** |
| 官方 OAuth 文档 `oauth.md` | 说「非黑客松走邮件申请 `product-platform@zhihu.com`」，黑客松走赛事页面 |
| 赛事弹窗提示「按 Skill 说明完成项目初始化」 | Skill 旧地址 404；新版本 0.8.0 的说明里，OAuth 仍要求「与登记值一致」，但没说登记值如何生效 |

---

## 我们的处置（不影响作品验收）

因为 A 路（Access Secret 直连官方用户数据 API）可用，已把「真实收藏」能力落地：

```
GET https://developer.zhihu.com/api/v1/user/collections?Limit=10
Authorization: Bearer <Access Secret>
X-Request-Timestamp: <unix 秒>
```

**实测**：线上 `/api/zhihu/sync-from-cli` 返回 `ok:true, count:10`，拉到 10 篇真实收藏。

**产品侧已改为诚实降级**（`web/index.html`）：
- B 路徽章：`凭证已就绪 · 待知乎开通白名单`
- B 路说明：明确写出会返回 `Invalid Redirect URI`，并指向 A 路 / 演示数据
- B 路按钮：`仍要尝试登录`（保留入口，不堵死）

---

## 希望得到的帮助

1. **确认应用 1217 的 `redirect_uri` 白名单是否已写入**（我们怀疑赛事页面的字段只做登记，未同步到 OAuth 服务）
2. **确认正确的回调地址格式**（是否要求域名根、是否允许自定义路径）
3. **修复 Skill 下载地址**（或提供 0.8.0 的官方入口链接）
4. 如果白名单需要人工配置，请告知需要补充什么材料

**联系方式**：[填你的]

---

## 附：项目信息

- 项目：`https://www.zhihu.com/hackathon/project/120192?activity_code=zhihu_hackathon_2026_p3`
- 应用：APP_ID `1217`
- 回调：`https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com/api/zhihu/oauth-callback`
- 线上体验：`https://unconscious-barnacle-d0a0b6a8693-1551525248.tcloudbaseapp.com/tongxiu-web/`
- 仓库：`https://github.com/xiejiye/cognitive-cultivation`
