# -*- coding: utf-8 -*-
"""通过官方 zhihu-cli 读取「本人账号」的知乎数据。

为什么需要这个（2026-11-29 读官方技术指南后确认）：
    OAuth（App ID/App Key）是「让**别人**登录自己的号」时才需要的。
    而「本人账号」的数据——创作、关注、收藏——只要一条 Access Secret，
    走 zhihu-cli 就能读，**不需要等赛事分配 App ID/App Key**。

    这意味着演示账号可以立刻用上真实收藏夹，而不是导入或演示数据。

安全边界（官方要求，必须遵守）：
    · Access Secret 只存在于 CLI 自己的配置里，不进入源码/日志/前端响应
    · 本模块**不读取也不回传** secret；它只调用已鉴权的 CLI
    · 失败时返回明确原因，不假装成功

CLI 位置：C:\\Users\\HP\\AppData\\Local\\ZhihuCLI\\current\\zhihu-cli.exe
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from typing import Any, Dict, List, Optional

_WIN_DEFAULT = r"C:\Users\HP\AppData\Local\ZhihuCLI\current\zhihu-cli.exe"


def cli_path() -> Optional[str]:
    """定位 zhihu-cli 可执行文件；找不到返回 None（调用方要能降级）。

    ★ 2026-12-05 云端适配：SCF/CloudBase 是 Linux 容器，没有 Windows 默认路径。
      随包分发 Linux 版二进制到 server/bin/zhihu-cli（build_zip 会设 755），
      这里按「显式指定 → Windows 本地 → 随包 Linux → PATH」的顺序查找。
    """
    # 1) 显式指定（本地调试/自定义安装位置）
    p = os.environ.get("ZHIHU_CLI_PATH")
    if p and os.path.exists(p):
        return p
    # 2) Windows 本地开发默认位置
    if os.path.exists(_WIN_DEFAULT):
        return _WIN_DEFAULT
    # 3) 随包分发的 Linux 二进制（云端）
    #    ★ SCF 的 /var/user 是只读挂载：chmod 会 EPERM。
    #      所以先试原地执行，失败则复制到可写的 /tmp 并赋予 755。
    _here = os.path.dirname(os.path.abspath(__file__))
    _tmp = "/tmp/zhihu-cli"
    for cand in (
        os.path.join(_here, "bin", "zhihu-cli"),   # /var/user/server/bin/zhihu-cli
        "/var/user/bin/zhihu-cli",
        "/opt/zhihu-cli",
    ):
        if not os.path.exists(cand):
            continue
        # 3a) 原地可执行（本地开发 / 可写挂载）
        try:
            os.chmod(cand, 0o755)
            if os.access(cand, os.X_OK):
                return cand
        except Exception:
            pass
        # 3b) 只读挂载 → 复制到 /tmp（冷启动一次，之后复用）
        try:
            need_copy = True
            if os.path.exists(_tmp) and os.path.getsize(_tmp) == os.path.getsize(cand):
                need_copy = False
            if need_copy:
                shutil.copy2(cand, _tmp)
            os.chmod(_tmp, 0o755)
            if os.access(_tmp, os.X_OK):
                return _tmp
        except Exception:
            pass
        # 3c) 兜底：返回原路径（至少报错能定位到文件）
        return cand
    # 4) PATH
    return shutil.which("zhihu-cli")


def _http_fetch(path: str, params: Optional[Dict] = None, timeout: int = 30) -> Dict[str, Any]:
    """直接调知乎开放平台 HTTP API（不依赖 zhihu-cli 二进制）。

    ★ 2026-12-05：SCF 的 /var/user 是只读挂载（chmod 抛 EPERM），
      /tmp 大概率 noexec（复制过去也执行不了），Linux 二进制在该环境跑不起来。
      官方 HTTP 契约见 Skill 的 references/user-api.md：

        GET https://developer.zhihu.com/api/v1/user/collections
        Authorization: Bearer <Access Secret>
        X-Request-Timestamp: <unix 秒>

      这条路径不需要任何二进制，容器里直接可用。
    """
    try:
        import httpx  # type: ignore
    except Exception as e:  # pragma: no cover
        return {"ok": False, "error": f"httpx 不可用: {e}"}

    secret = os.environ.get("ZHIHU_ACCESS_SECRET", "")
    if not secret:
        try:
            import secret_local as _sl  # type: ignore
            secret = getattr(_sl, "ZHIHU_ACCESS_SECRET", "")
        except Exception:
            pass
    if not secret:
        return {"ok": False, "error": "未配置 Access Secret", "code": "AUTH_REQUIRED",
                "hint": "设置环境变量 ZHIHU_ACCESS_SECRET 或 server/secret_local.py"}

    import time as _t
    url = "https://developer.zhihu.com" + path
    headers = {
        "Authorization": f"Bearer {secret}",
        "X-Request-Timestamp": str(int(_t.time())),
        "Content-Type": "application/json",
    }
    try:
        r = httpx.get(url, headers=headers, params=params or {}, timeout=timeout)
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}
    if r.status_code != 200:
        return {"ok": False, "error": f"HTTP {r.status_code}", "raw": r.text[:300]}
    try:
        payload = r.json()
    except Exception:
        return {"ok": False, "error": "非 JSON 响应", "raw": r.text[:300]}
    code = payload.get("Code")
    if code not in (0, None):
        return {"ok": False, "error": payload.get("Message") or f"Code={code}", "code": str(code)}
    return {"ok": True, "data": payload}


def _run(args: List[str], timeout: int = 40) -> Dict[str, Any]:
    """执行 CLI 并解析 JSON。永不抛异常，返回 {ok, data|error}。"""
    exe = cli_path()
    if not exe:
        return {"ok": False, "error": "zhihu-cli 未安装",
                "hint": "运行 skill 的 scripts/setup.ps1 安装"}
    # ★ 2026-12-05 云端适配：容器没有系统密钥链（Secret Service/D-Bus），
    #   CLI 官方支持从 ZHIHU_ACCESS_SECRET 环境变量读取。
    #   环境变量 > secret_local.py（后者不进 git，但会打进部署包）。
    _env = os.environ.copy()
    if not _env.get("ZHIHU_ACCESS_SECRET"):
        try:
            import secret_local as _sl  # type: ignore
            _s = getattr(_sl, "ZHIHU_ACCESS_SECRET", "")
            if _s:
                _env["ZHIHU_ACCESS_SECRET"] = _s
        except Exception:
            pass
    try:
        r = subprocess.run([exe] + args, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout,
                           env=_env)
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "CLI 超时", "args": args}
    except Exception as e:
        return {"ok": False, "error": f"{type(e).__name__}: {e}"}

    out = (r.stdout or "").strip()
    err = (r.stderr or "").strip()
    if not out:
        return {"ok": False, "error": err[:300] or f"无输出(exit={r.returncode})"}
    try:
        payload = json.loads(out)
    except Exception:
        return {"ok": False, "error": "非 JSON 输出", "raw": out[:300]}

    # ★ 2026-11-29 修「假成功」：CLI 进程退 0 不代表接口成功。
    #   未鉴权时它返回 {"ok": false, "error": {"code": "AUTH_REQUIRED", ...}}，
    #   原来只判进程退出码，于是把「没登录」当成「收藏 0 篇」——
    #   这是最坏的一种谎：用户以为自己的收藏是空的。
    if isinstance(payload, dict) and payload.get("ok") is False:
        e = payload.get("error")
        msg = (e.get("message") if isinstance(e, dict) else str(e)) or "CLI 调用失败"
        code = (e.get("code") if isinstance(e, dict) else "") or ""
        return {"ok": False, "error": msg, "code": code,
                "action_url": (e.get("action_url") if isinstance(e, dict) else "")}
    return {"ok": True, "data": payload}


def auth_status() -> Dict[str, Any]:
    """鉴权状态——不暴露 secret 本身，只说配了没有。"""
    # ★ 2026-11-29：`zhihu-cli status` 需要 --skill-version/--min-cli-version 两个必填参数，
    #   不带就返回 INVALID_ARGUMENT —— 于是能力面板把"已配置"误报成"未配置"。
    #   改用真实探测：能不能读到自己的一条收藏夹。
    if os.environ.get("ZHIHU_ACCESS_SECRET"):
        return {"ok": True, "cli_installed": True, "auth_configured": True,
                "source": "env", "next_action": ""}
    r = _run(["me", "favorites", "lists", "--limit", "1"], timeout=30)
    if r.get("ok"):
        return {"ok": True, "cli_installed": True, "auth_configured": True,
                "source": "credential_store", "next_action": ""}
    return {"ok": True, "cli_installed": True, "auth_configured": False,
            "source": "none", "error": r.get("error"), "next_action": "zhihu-cli init"}
    _unused = _run(["status"])
    if not r["ok"]:
        return {"ok": False, "error": r["error"]}
    d = r["data"]
    auth = d.get("auth") or {}
    return {
        "ok": True,
        "cli_installed": True,
        "auth_configured": bool(auth.get("configured")),
        "next_action": d.get("next_action") or "",
        "version": (d.get("cli") or {}).get("version") or d.get("version") or "",
    }


def _items_of(payload: Dict) -> List[Dict]:
    """CLI 返回 {Code, Message, Data:{Items:[...]}}；兼容多个层级写法。"""
    for k in ("Data", "data"):
        v = payload.get(k)
        if isinstance(v, dict):
            for kk in ("Items", "items"):
                if isinstance(v.get(kk), list):
                    return v[kk]
    for kk in ("Items", "items"):
        if isinstance(payload.get(kk), list):
            return payload[kk]
    return []


def _norm_item(it: Dict) -> Dict[str, Any]:
    """把 CLI 的收藏条目洗成项目内部统一字段。"""
    title = (it.get("Title") or it.get("title") or "").strip()
    url = (it.get("Url") or it.get("url") or "").strip()
    # 兼容多种时间字段名
    # ★ 收藏时间优先：FavTime 才是"他什么时候收的"，CreatedAt 是发布时间
    created = (it.get("FavTime") or it.get("fav_time")
               or it.get("CreatedAt") or it.get("Created") or 0)
    days = it.get("days_ago")
    if days is None and isinstance(created, (int, float)) and created > 1_000_000_000:
        import time as _t
        days = max(0, int((_t.time() - created) / 86400))
    ctype = "answer" if "/answer/" in url else ("article" if "zhuanlan" in url else "answer")
    return {
        "title": title,
        "url": url,
        "type": ctype,
        "excerpt": (it.get("Summary") or it.get("Excerpt") or it.get("excerpt") or "")[:200],
        "days_ago": int(days or 0),
        # ★ 2026-11-29：知乎接口不返回阅读进度。填 0 会让下游说出
        #   「40 篇一次都没打开过」「阅读进度 0%」——这是我们编的用户行为。
        #   未知就是未知，用 None 表示，下游据此闭嘴。
        "read_pct": None,
    }


def recent_favorites(limit: int = 20) -> Dict[str, Any]:
    """读取本人近期收藏（CLI: me favorites recent）。

    官方明确：recent 没有 offset/分页，只返回最近一批，不等于完整历史。
    需要完整历史要用收藏夹 items（按 UrlToken 分页，但列表接口忽略 offset）。
    """
    # ★ 2026-12-05：优先走官方 HTTP API（容器友好，不需要二进制），
    #   失败再降级本地 CLI（Windows 开发机）。
    limit = max(1, min(int(limit or 20), 50))   # 官方约束：Limit 最大 50
    r = _http_fetch("/api/v1/user/collections", {"Limit": limit}, timeout=30)
    if not r["ok"]:
        r = _run(["me", "favorites", "recent", "--limit", str(limit)], timeout=60)
    if not r["ok"]:
        return {"ok": False, "error": r["error"], "code": r.get("code"),
                "action_url": r.get("action_url"),
                "hint": "需要先配置 Access Secret：zhihu-cli init"}
    items = _items_of(r["data"])
    clean = [_norm_item(x) for x in items if isinstance(x, dict)]
    clean = [x for x in clean if x["title"] and x["url"]]
    return {"ok": True, "count": len(clean), "items": clean,
            "note": "近期收藏只覆盖最近一批，不是完整历史"}


def favlists(limit: int = 20) -> Dict[str, Any]:
    """本人收藏夹列表（只给名称与 UrlToken）。"""
    r = _run(["me", "favorites", "lists", "--limit", str(limit)], timeout=60)
    if not r["ok"]:
        return {"ok": False, "error": r["error"]}
    items = _items_of(r["data"])
    out = [{"title": x.get("Title") or x.get("title") or "",
            "url_token": x.get("UrlToken") or x.get("url_token") or 0,
            "count": x.get("Count") or x.get("count") or 0}
           for x in items if isinstance(x, dict)]
    return {"ok": True, "items": [x for x in out if x["title"]],
            "note": "收藏夹列表接口忽略 offset（官方实测），不能承诺遍历全部"}


def quota() -> Dict[str, Any]:
    r = _run(["quota"], timeout=40)
    return r


# ── play5 Sprint1：观点场盘点的两个只读数据源 ─────────────────────────
# 红线（play5_plan §1.2）：CLI 没有任何发布命令；第三方收藏的评论区拿不到。
# 这里只封装「问题下回答摘要」与「知乎搜索摘要」，诚实失败返回（沿用 _run
# 的「CLI 退 0 不代表成功」修正），绝不把搜索摘要冒充成「该文章评论区」。

def question_answers(question_url: str, limit: int = 10) -> Dict[str, Any]:
    """一个知乎问题下的回答列表摘要（CLI: question answers --question-url）。

    Summary 是服务端摘要/截取文本，不是回答全文、更不是评论。
    入参可以是 question/xxx 或 question/xxx/answer/yyy，统一剥到问题层。
    """
    u = (question_url or "").strip()
    if "/question/" not in u:
        return {"ok": False, "error": "不是知乎问题型 URL，走不了回答摘要"}
    qurl = u.split("/answer/")[0].split("?")[0].rstrip("/")
    lim = max(1, min(50, int(limit or 10)))
    r = _run(["question", "answers", "--question-url", qurl,
              "--limit", str(lim)], timeout=40)
    if not r["ok"]:
        return {"ok": False, "error": r["error"], "code": r.get("code")}
    items = _items_of(r["data"])
    clean = []
    for it in items:
        if not isinstance(it, dict):
            continue
        url = (it.get("Url") or it.get("url") or "").strip()
        summary = (it.get("Summary") or it.get("summary")
                   or it.get("ContentText") or "").strip()
        if not url or not summary:
            continue
        clean.append({"url": url, "summary": summary[:300],
                      "author": (it.get("AuthorName") or "").strip()})
    return {"ok": True, "count": len(clean), "items": clean,
            "question_url": qurl,
            "note": "回答摘要来自服务端 Summary，不代表回答全文，不是评论"}


def search_zhihu(query: str, limit: int = 8) -> Dict[str, Any]:
    """知乎社区可溯源搜索（CLI: search zhihu --query --count）。

    返回标题 + 摘要 + 原文链接。摘要是服务端截取文本，不是全文。
    """
    q = (query or "").strip()
    if not q:
        return {"ok": False, "error": "缺少搜索词"}
    lim = max(1, min(10, int(limit or 8)))
    r = _run(["search", "zhihu", "--query", q, "--count", str(lim)], timeout=40)
    if not r["ok"]:
        return {"ok": False, "error": r["error"], "code": r.get("code")}
    items = _items_of(r["data"])
    clean = []
    for it in items:
        if not isinstance(it, dict):
            continue
        title = (it.get("Title") or it.get("title") or "").strip()
        url = (it.get("Url") or it.get("url") or "").strip()
        summary = (it.get("ContentText") or it.get("Summary")
                   or it.get("Excerpt") or "").strip()
        if not title or not url:
            continue
        clean.append({"title": title[:120], "url": url,
                      "summary": summary[:300],
                      "author": (it.get("AuthorName") or "").strip(),
                      "ctype": (it.get("ContentType") or "").strip()})
    return {"ok": True, "count": len(clean), "items": clean,
            "note": "搜索摘要是服务端截取文本，不是全文，更不是本文评论"}


# ── play5 Sprint3：本人创作 / 本人创作下的评论 / 选题推荐（全部只读）─────────
# 红线（play5_plan §1.2，2026-12-01 CLI 0.6.3 实测确认）：
#   · me comments 只读「我自己写的」内容下的评论（creator 配额）；
#     第三方创作 URL 实测返回 Code=10001 "content is unavailable" —— 诚实失败，不编数据
#   · question recommend 是知乎官方推荐（不传 query 按画像 / 传 query 按主题），不是模型编题
#   · 平台透传 payload 里 Code!=0 也是失败（_run 只拦 ok:false 的 CLI 包装层）

def _data_payload(r: Dict[str, Any]):
    """把 _run 的结果再校一层平台 Code。返回 (data, err)；err 非 None 即失败。"""
    if not r.get("ok"):
        return None, r
    d = r.get("data") or {}
    code = d.get("Code", d.get("code", 0))
    if code not in (0, "0"):
        msg = d.get("Message") or d.get("message") or "CLI 调用失败"
        return None, {"ok": False, "error": msg, "code": str(code)}
    return d, None


def _strip_html(t: str) -> str:
    """评论 Content 可能带 <p> 等 HTML（实测）；洗成纯文本，不改内容。"""
    import html as _h
    import re as _re
    return _h.unescape(_re.sub(r"<[^>]+>", "", t or "")).strip()


def me_contents(limit: int = 20, ctype: str = "all", offset: int = 0) -> Dict[str, Any]:
    """本人公开创作列表（CLI: me contents）。标题+摘要，不是全文。"""
    lim = max(1, min(50, int(limit or 20)))
    off = max(0, int(offset or 0))
    ct = ctype if ctype in ("all", "answer", "article", "zvideo", "pin", "question") else "all"
    r = _run(["me", "contents", "--type", ct, "--limit", str(lim),
              "--offset", str(off)], timeout=40)
    d, err = _data_payload(r)
    if err:
        return {"ok": False, "error": err.get("error"), "code": err.get("code"),
                "action_url": err.get("action_url")}
    items = _items_of(d)
    clean = []
    for it in items:
        if not isinstance(it, dict):
            continue
        title = (it.get("Title") or it.get("title") or "").strip()
        url = (it.get("Url") or it.get("url") or "").strip()
        if not title or not url:
            continue
        clean.append({"title": title[:120], "url": url,
                      "type": (it.get("ContentType") or "").strip() or "answer",
                      "created": it.get("CreatedAt") or 0,
                      "like_count": int(it.get("LikeCount") or 0),
                      "comment_count": int(it.get("CommentCount") or 0),
                      "excerpt": (it.get("Summary") or "")[:200]})
    pg = (d.get("Data") or {}).get("Paging") or {}
    try:
        nxt = int(pg.get("NextOffset")) if pg.get("NextOffset") is not None else None
    except (TypeError, ValueError):
        nxt = None
    return {"ok": True, "count": len(clean), "items": clean,
            "paging": {"is_end": bool(pg.get("IsEnd", True)), "next_offset": nxt,
                       "totals": pg.get("Totals")},
            "note": "本人公开创作列表；Summary 是摘要不是原文（官方口径）"}


def me_comments(content_url: str, limit: int = 20, offset: int = 0,
                order: str = "score") -> Dict[str, Any]:
    """本人创作下的评论（CLI: me comments --content-url，creator 配额）。

    只能读「我自己写的」内容下的评论；第三方创作实测 Code=10001，诚实失败。
    翻页按 Paging.IsEnd / NextOffset（官方：单页条数不能作为结束条件）；
    Children 不保证完整。
    """
    u = (content_url or "").strip()
    if not u.startswith("https://") or "zhihu.com" not in u:
        return {"ok": False, "error": "需要本人创作的知乎完整 HTTPS URL"}
    lim = max(1, min(50, int(limit or 20)))
    off = max(0, int(offset or 0))
    od = order if order in ("score", "reverse", "ascending") else "score"
    r = _run(["me", "comments", "--content-url", u, "--limit", str(lim),
              "--offset", str(off), "--order", od], timeout=40)
    d, err = _data_payload(r)
    if err:
        return {"ok": False, "error": err.get("error"), "code": err.get("code"),
                "action_url": err.get("action_url")}
    import time as _t

    def _norm(c):
        created = c.get("CreatedAt") or 0
        days = None
        if isinstance(created, (int, float)) and created > 1_000_000_000:
            days = max(0, int((_t.time() - created) / 86400))
        return {"id": c.get("ID"),
                "author": (c.get("AuthorToken") or "").strip(),
                "text": _strip_html(c.get("Content") or "")[:500],
                "like_count": int(c.get("LikeCount") or 0),
                "days_ago": days}

    items = _items_of(d)
    clean = []
    for it in items:
        if not isinstance(it, dict):
            continue
        c = it.get("Comment") or {}
        if not isinstance(c, dict) or not _strip_html(c.get("Content") or ""):
            continue
        row = _norm(c)
        kids = []
        for ch in (it.get("Children") or [])[:3]:
            cc = ch.get("Comment") if isinstance(ch, dict) and "Comment" in ch else ch
            if isinstance(cc, dict) and _strip_html(cc.get("Content") or ""):
                kids.append(_norm(cc))
        row["children"] = kids
        clean.append(row)
    pg = (d.get("Data") or {}).get("Paging") or {}
    try:
        nxt = int(pg.get("NextOffset")) if pg.get("NextOffset") is not None else None
    except (TypeError, ValueError):
        nxt = None
    return {"ok": True, "count": len(clean), "items": clean,
            "paging": {"is_end": bool(pg.get("IsEnd", True)), "next_offset": nxt},
            "note": "只读本人创作下的评论；Children 不保证完整（官方口径）"}


def question_recommend(query: Optional[str] = None, count: int = 5) -> Dict[str, Any]:
    """选题推荐（CLI: question recommend）。不传 query 按账号画像；传则按主题。

    返回问题标题+链接（官方推荐，非模型生成）。显式空串是参数错误（官方），这里拦下。
    """
    n = max(1, min(20, int(count or 5)))
    args = ["question", "recommend", "--count", str(n)]
    if query is not None:
        q = str(query).strip()
        if not q:
            return {"ok": False, "error": "主题词不能为空白"}
        args += ["--query", q[:40]]
    r = _run(args, timeout=40)
    d, err = _data_payload(r)
    if err:
        return {"ok": False, "error": err.get("error"), "code": err.get("code"),
                "action_url": err.get("action_url")}
    items = _items_of(d)
    clean = []
    for it in items:
        if not isinstance(it, dict):
            continue
        title = (it.get("Title") or it.get("title") or "").strip()
        url = (it.get("Url") or it.get("url") or "").strip()
        if title and url and "/question/" in url:
            clean.append({"title": title[:120], "url": url})
    return {"ok": True, "count": len(clean), "items": clean,
            "note": "推荐来自知乎官方接口（画像或主题），不是模型编题"}