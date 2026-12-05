# 腾讯云 SCF 部署手册（当前线上方案）

> 更新时间：2026-12-05
> 线上地址：https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com
> 函数名：`tongxiu-demo`（广州 / Web 函数 / Python 3.13）

## 为什么选 SCF 而不是云托管

官方 FAQ 明确「常规项目推荐 CloudBase」，但 CloudBase **体验版不支持按量计费**，
实测「启用云托管」按钮为 disabled 状态，无法开通。

SCF Web 函数免费额度（每月 100 万次调用 + 40 万 GB·s）足够覆盖黑客松演示，
且自带公网 HTTPS 默认域名 —— 一次解决「可运行体验链接」和「OAuth 回调地址」两件事。

## 关键配置（控制台）

| 项 | 值 | 为什么 |
|---|---|---|
| 函数类型 | **Web 函数** | 直接接收 HTTP 请求 |
| 运行环境 | Python 3.13 | 与 `vendor/` 的 cp313 轮子对齐 |
| 监听端口 | **9000** | SCF 强制要求 |
| 内存 | 512 MB | 够 FastAPI + 静态资源 |
| 执行超时 | **60 秒** | 默认 3 秒会直接 502 |
| 提交方法 | 本地上传 zip 包 | 见下节打包 |
| 环境变量 | `PUBLIC_BASE_URL` | OAuth 回调拼装 |
| 环境变量 | `ZHIHU_ACCESS_SECRET` | 知乎直答 + 收藏接口 |
| 函数 URL | 公网访问 = 启用 | 默认只开内网 |

## 代码侧三处适配

| 文件 | 改动 | 原因 |
|---|---|---|
| `server/store.py` | `_DB_DIR` 读 `COG_DATA_DIR` | SCF 代码目录 `/var/user` **只读** |
| `server/zhihu_auth.py` | 无显式配置时用 `PUBLIC_BASE_URL` 拼回调 | 网关反代后 `request.base_url` 退化成 `http://0.0.0.0:9000` |
| `scf_bootstrap` | 监听 9000 + `PYTHONPATH` 含 `vendor` | 入口约定 |

`scf_bootstrap` 必须是 **LF 换行 + 755 权限**，否则 502。

## 打包

```bash
# 1) 装 Linux 轮子（Windows 上必须指定平台，否则装成 win 轮子）
pip install -t vendor \
  --platform manylinux2014_x86_64 --python-version 3.13 \
  --implementation cp --only-binary=:all: \
  "fastapi==0.162.0" "starlette==1.10.0" "pydantic==2.14.3" \
  "uvicorn==0.54.0" "httpx==0.28.1"

# 2) 转 LF
python -c "p='scf_bootstrap';r=open(p,'rb').read().replace(b'\r\n',b'\n');open(p,'wb').write(r)"

# 3) 打包（不要用 Compress-Archive，会丢权限位）
python build_zip.py     # → cog-scf.zip，约 11 MB
```

**坑**：`build_zip.py` 的 zip 条目名必须是相对路径。绝对路径（`E:/.../scf_bootstrap`）
会导致 SCF 解压后找不到启动脚本，直接 502。

## 模型链路（云端）

`server/models.py` 的后端顺序：`kanshan → openai → zhida → mock`

| 后端 | 云端表现 |
|---|---|
| kanshan | ❌ 跳过（`~/.box-agent-kanshan/config/auth.json` 不存在） |
| openai | ❌ 跳过（默认 `127.0.0.1:8787`，云端无此服务） |
| **zhida** | ✅ **可用**（`https://developer.zhihu.com`，公网 https） |
| mock | 兜底 |

所以云端 AI 能力实际由**知乎官方直答接口**承担 —— 只要配了 `ZHIHU_ACCESS_SECRET` 就能出真内容。

## 已知限制（如实记录）

| 限制 | 表现 | 原因 |
|---|---|---|
| 搜索不可用 | `/api/system/status` 的「全网搜索」为 false | 看山 token 不在云端；必应/360 从机房 IP 访问无结果 |
| 数据非持久 | 实例回收后回到种子态 | `/tmp` 是实例本地盘 |
| 冷启动 | 首次 5~15 秒 | 镜像拉取 + 依赖导入 |
| 单实例并发 | 最大并发值 1 | sqlite 与内存会话不支持多实例 |

**演示前 10 分钟预热首页**，避免评委点第一下等太久。

## 验证清单

```bash
D=https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com

curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" $D/api/health
curl -s -o /dev/null -w "%{http_code} %{size_download}\n" $D/
curl -s "$D/api/open?persona=%E5%85%88%E7%94%9F"
curl -s $D/api/zhihu/oauth-readiness     # missing 应为 2 项（只剩 APP_ID/APP_KEY）
```

实测结果（2026-12-05）：health 200 / 首屏 200 (615 KB) / 六个接口全部 200，
响应 0.09~0.34 秒；`/api/chat` 走通知乎直答，9.3 秒返回真实内容。

## OAuth 回调地址

```
https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com/api/zhihu/oauth-callback
```

拿到 APP_ID / APP_KEY 后：
1. 填进知乎项目后台的「知乎登录回调地址」（必须一字不差）
2. 把两个值加到 SCF 环境变量 `ZHIHU_OAUTH_APP_ID` / `ZHIHU_OAUTH_APP_KEY`
3. 保存即自动重新部署（约 10 秒）

## 更新代码的流程

```bash
python build_zip.py      # 重新打包
# 控制台 → 函数管理 → 函数代码 → 上传 → 选 cog-scf.zip → 保存
```

---

## ⚠️ 关键坑：SCF 函数 URL 强制 `Content-Disposition: attachment`

**2026-12-05 线上实测（用户反馈「就一个静态网页，什么都做不了」）**

### 现象

打开 `https://<函数默认域名>/` 时，浏览器**不渲染页面，而是下载一个 .html 文件**。
用户双击下载的文件 → 变成 `file://` 本地文件 → 所有 API 请求必然失败
→ 页面显示「连不上服务器」或「就一个静态网页」。

Playwright 直接报：`Page.goto: Download is starting`。

### 根因

```http
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Content-Disposition: attachment      ← SCF 网关（openresty）强加
Server: openresty
```

**对照实验**：

| 环境 | Content-Disposition |
|---|---|
| 本地 `StaticFiles` | **无**（只有 content-type / accept-ranges） |
| SCF 线上 | **attachment** |

### 修复尝试（失败）

在 `server/main.py` 给 HTML 入口显式设 `Content-Disposition: inline`：

```python
@app.get("/")
async def _serve_index():
    return FileResponse("web/index.html",
                        media_type="text/html; charset=utf-8",
                        headers={"Content-Disposition": "inline"})
```

本地验证通过（返回 `inline`），**但上传到 SCF 后仍是 `attachment`** ——
网关会覆盖这个头。官方文档也写明：

> 默认域不支持自定义响应头，需自定义域名。

### 最终方案：前端迁静态托管，SCF 只当 API

| 角色 | 承载 | 域名 |
|---|---|---|
| 前端（HTML/JS/CSS/图片） | **CloudBase 静态网站托管** | `unconscious-barnacle-d0a0b6a8693-1551525248.tcloudbaseapp.com` |
| API（Python FastAPI） | SCF 函数 URL | `1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com` |

**验证过的关键点**：

1. 静态托管响应头**没有** attachment：
   ```
   content-type: text/html
   vary: Origin
   ```
2. 跨域预检通过（FastAPI `CORSMiddleware(allow_origins=["*"])`）：
   ```
   Access-Control-Allow-Origin: https://unconscious-barnacle-...tcloudbaseapp.com
   Access-Control-Allow-Headers: content-type,x-client-id
   Access-Control-Allow-Methods: DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT, QUERY
   Access-Control-Allow-Credentials: true
   ```

**前端 API 指向规则**（`web/index.html`）：

```javascript
const API = (/tencentscf\.com$/.test(location.hostname) && location.protocol !== 'file:')
  ? ''
  : (/^(127\.0\.0\.1|localhost)$/.test(location.hostname)
      ? ''
      : 'https://1551525248-2d7keezzdp.ap-guangzhou.tencentscf.com');
```

- SCF 域名 → 同源
- 本地 127.0.0.1 / localhost → 同源
- 静态托管域名 / file:// → 指向 SCF

### 静态站点打包

```bash
python tmp/pack_web.py      # → web-static.zip（内容在根，不含 web/ 前缀）
```

上传：CloudBase 控制台 → 静态网站托管 → 网站部署 → 本地项目上传 → 上传代码包。
默认索引文档已配 `index.html`。

### 给评委的链接

**用静态托管域名**，不是 SCF 域名 —— SCF 那个只会让浏览器下载文件。
