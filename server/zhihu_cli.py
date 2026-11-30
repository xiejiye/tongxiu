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
    """定位 zhihu-cli 可执行文件；找不到返回 None（调用方要能降级）。"""
    p = os.environ.get("ZHIHU_CLI_PATH") or _WIN_DEFAULT
    if os.path.exists(p):
        return p
    return shutil.which("zhihu-cli")


def _run(args: List[str], timeout: int = 40) -> Dict[str, Any]:
    """执行 CLI 并解析 JSON。永不抛异常，返回 {ok, data|error}。"""
    exe = cli_path()
    if not exe:
        return {"ok": False, "error": "zhihu-cli 未安装",
                "hint": "运行 skill 的 scripts/setup.ps1 安装"}
    try:
        r = subprocess.run([exe] + args, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=timeout)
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