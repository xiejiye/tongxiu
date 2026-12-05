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
