# CloudBase 部署手册（官方推荐路径）

> 依据：知乎黑客松 S3 官方 FAQ（hackathon-s3.event.zhihu.com，2026-12-05 更新）
>
> **Q：我需要自己部署服务吗？**
> 需要。架构复杂、多中间件（Redis、MySQL、消息队列等）的项目，推荐使用**云主机部署**；
> 常规项目推荐使用 **CloudBase 等一站式部署平台，开箱即用、免运维**。
> 如果你的项目是**前端 + Node 后端、不含数据库写入**，可使用知乎 **AiWorks** 提供的部署能力。
>
> **本项目为什么不用 AiWorks**：后端是 Python FastAPI + sqlite 写入，不符合 AiWorks 的两个前提
> （Node 后端 / 不含数据库写入），故走 **CloudBase 云托管（Docker）**。

---

## 一、为什么选 CloudBase 云托管

| 需求 | CloudBase 云托管 | Cloudflare 快速隧道 |
|---|---|---|
| 固定域名（OAuth 回调必须） | ✅ 自带 `xxx.xxx.app.tcloudbase.com` | ❌ 每次重启换域名 |
| 免备案 | ✅ 默认域名免备案 | ✅ |
| 支持 Python / sqlite | ✅ 任意 Docker | ✅ |
| 免运维 | ✅ 平台托管 | ⚠️ 依赖本机不关机 |
| 成本 | 按量计费，低配每月几十元，有免费额度 | 免费但不可靠 |

**一个域名同时解决两件事**：①「可运行体验链接」（必交件）②OAuth 固定回调地址。

---

## 二、部署步骤

### 1. 建环境
1. 打开 [腾讯云 CloudBase 控制台](https://console.cloud.tencent.com/tcb)
2. 新建环境 → 选**按量计费**
3. 记下环境 ID（形如 `your-env-1a2b3c`）

### 2. 建云托管服务
1. 环境 → **云托管** → 新建服务
2. 服务名：`tongxiu`
3. 部署方式：**本地代码 / 上传 ZIP**（本仓库根目录已含 `Dockerfile`）
4. 端口：填 **8000**（与 Dockerfile 的 EXPOSE 一致；平台会注入 PORT）

### 3. 配环境变量（服务 → 版本配置 → 环境变量）

| 变量 | 值 | 说明 |
|---|---|---|
| `ZHIHU_ACCESS_SECRET` | 你的 Access Secret | 读本人收藏（必填） |
| `ZHIHU_OAUTH_APP_ID` | 知乎分配的 APP_ID | OAuth 访客登录（可选） |
| `ZHIHU_OAUTH_APP_KEY` | 知乎分配的 APP_KEY | 同上 |
| `ZHIHU_OAUTH_REDIRECT_URI` | `https://<你的域名>/api/zhihu/oauth-callback` | 必须与知乎后台填的**完全一致** |

> 不要把这些写进代码/仓库，只放平台环境变量。

### 4. 部署 & 拿域名
1. 点部署，等镜像构建完成（首次约 3-6 分钟）
2. 服务详情 → **访问域名** → 形如：
   `https://tongxiu-xxxx-xxxxxx.ap-shanghai.app.tcloudbase.com`
3. 浏览器打开，应看到首屏「你收藏了 N 篇，读懂了几层？」

### 5. 回填 OAuth 回调
1. 打开知乎黑客松项目后台 →【编辑项目】→「知乎登录回调地址」
2. 填：`https://<你的域名>/api/zhihu/oauth-callback`（**一字不差**，必须 https）
3. 把同一个地址写进 CloudBase 的 `ZHIHU_OAUTH_REDIRECT_URI`
4. 重启服务 / 重新部署

### 6. 验证
```bash
curl https://<你的域名>/api/health                    # → {"ok":true,...}
curl https://<你的域名>/api/zhihu/oauth-readiness      # → configured:true
```
浏览器 → 顶栏「登录知乎」→ 三路弹窗 → B · 访客登录 → 知乎授权页 → 回调后自动拉收藏。

---

## 三、注意事项

1. **数据持久化**：容器内 sqlite 是临时的，重新部署会重置（演示够用）。
   要持久化：云托管挂载 CFS 到 `/app/server/data`。
2. **OAuth 前提**：登录用的知乎账号需**实名 + 绑定手机号**（官方 FAQ 明文）。
3. **回调地址必须完全一致**：协议（https）、域名、路径、结尾斜杠，差一个字符就失败。
4. **端口**：Dockerfile 已 `--port ${PORT:-8000}`，平台上填 8000 即可。
5. **首次冷启动**：免费/低配实例有冷启动，评委首次打开可能等 3-10 秒，属正常。

---

## 四、备选方案（不想用 CloudBase）

| 方案 | 步骤 | 代价 |
|---|---|---|
| 轻量应用服务器 + IP | 买 2核2G → 装 Docker → `docker build` → 跑容器 → 用 `http://IP:8000` | 数十元/月；IP 回调能否过知乎校验需实测 |
| 轻量服务器 + 域名 | 同上 + 域名解析 | **需 ICP 备案 7-20 天**，赶不上 12/7 |
| Cloudflare named tunnel | Cloudflare 账号 + 自有域名 + `cloudflared tunnel` | 免费，但国内访问慢 |

---

## 五、提交清单怎么填

| 必交件 | 填什么 |
|---|---|
| 可运行体验链接 | `https://<你的 CloudBase 域名>/` |
| 产品说明计划书 | `outputs/认知修炼系统-计划书.docx` |
| 代码仓库（选交加分） | `https://github.com/xiejiye/cognitive-cultivation`（私有，需按赛事要求开放或提供 zip） |

> 注意：提交页面若要求仓库可访问，需把 GitHub 仓库临时设为 public，或在提交框说明「可提供 zip」。