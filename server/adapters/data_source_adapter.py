# -*- coding: utf-8 -*-
"""
收藏数据源适配器（ARCH-1 地基 · 薄封装）
========================================

把三个既有数据源闭合到一个统一入口，**内部只是转发现有函数**：

    ┌ source="cli"   → zhihu_cli.recent_favorites()   本人账号（Access Secret）
    ├ source="oauth" → zhihu_auth.get_favorites()     OAuth 访客（Bearer）
    └ source="mock"  → zhihu_auth.MOCK_FAVORITES      演示兜底（零凭证）

统一返回结构（三态同口径）：
    {ok: bool, source: "cli_self_account"|"oauth"|"demo",
     count: int, items: [{title,url,type,excerpt,days_ago,read_pct}],
     note/error/...（失败原因原样转发，绝不假成功）}

红线（与 main.py 现行语义对齐，本模块零改动被登记方）：
    · 无状态、幂等：不写 SESSION、不落盘、不触发 _auto_sync_once。
      「首次访问自动同步 + 重试上限 + 成功标记」的三态语义仍归
      main._auto_sync_once（一字未动）；本适配器只提供纯读转发，
      供 Sprint-2 路由切换与验证脚本使用。
    · 失败诚实：CLI 退 0 不代表成功的修正、AUTH_REQUIRED 的
      action_url、OAuth 未配置的 OAuthError，全部原样透传。
    · read_pct 未知为 None（cli 路径）；不编造阅读进度。

知乎接入后：只改本文件里的转发目标（→ 官方 REST API v1），
ports.FavoritesReadPort 签名与下游领域逻辑一行不改。
映射表见同目录 README.md。
"""
from __future__ import annotations

import asyncio
from typing import Any, Dict, List, Optional

import zhihu_auth
import zhihu_cli

# 统一入口认可的三态（与 SESSION["fav_source"] 口径一致；
# "import" 手动导入的解析逻辑现在 main.zhihu_import_favorites，
#  Sprint-2 归位，本轮不在适配器里重写一份）。
SOURCES = ("cli", "oauth", "mock")


def auth_status() -> Dict[str, Any]:
    """鉴权状态（转发 zhihu_cli.auth_status，只报配没配，不回传密钥）。"""
    return zhihu_cli.auth_status()


def favlists(limit: int = 20) -> Dict[str, Any]:
    """本人收藏夹列表（转发 zhihu_cli.favlists）。"""
    return zhihu_cli.favlists(limit=limit)


def quota() -> Dict[str, Any]:
    """CLI 配额（转发 zhihu_cli.quota）。"""
    return zhihu_cli.quota()


def mock_favorites() -> List[Dict]:
    """演示收藏（转发 zhihu_auth.MOCK_FAVORITES；返回副本防下游误改）。"""
    return [dict(f) for f in zhihu_auth.MOCK_FAVORITES]


def session_favorites(sid: str) -> Optional[Dict]:
    """已建立会话的收藏快照（转发 zhihu_auth.get_session，只读）。

    返回 None = 无此会话；否则 {mock, user, favorites}。
    """
    s = zhihu_auth.get_session(sid)
    if not s:
        return None
    return {"mock": bool(s.get("mock")), "user": s.get("user"),
            "favorites": list(s.get("favorites") or [])}


def _cli_result(limit: int) -> Dict[str, Any]:
    """cli 态：转发 recent_favorites，失败字段原样透传（不假成功）。"""
    r = zhihu_cli.recent_favorites(limit=limit)
    if not r.get("ok"):
        return {"ok": False, "source": "cli_self_account",
                "error": r.get("error"), "code": r.get("code"),
                "action_url": r.get("action_url"),
                "hint": r.get("hint") or "需要先配置 Access Secret"}
    items = r.get("items") or []
    return {"ok": True, "source": "cli_self_account",
            "count": len(items), "items": items, "note": r.get("note")}


async def list_favorites(source: str = "auto", limit: int = 20,
                         oauth_token: str = "", sid: str = "") -> Dict[str, Any]:
    """统一收藏读取入口（三态闭合，纯只读、幂等）。

    source:
        "cli"   本人账号（Access Secret + zhihu-cli，子进程只读）
        "oauth" OAuth 访客（需 oauth_token；未配置时诚实报错）
        "mock"  演示数据（零凭证）
        "auto"  探测顺序：cli 已鉴权 → cli；否则 sid 有会话 → 会话；
                否则 mock。**注意**：auto 只是「读哪份数据」的选择，
                不做 main._auto_sync_once 的写会话/重试/成功标记 ——
                那套三态语义仍在 main，本轮一字未动。
    """
    src = (source or "auto").strip().lower()
    if src == "auto":
        st = await asyncio.to_thread(zhihu_cli.auth_status)
        if st.get("auth_configured"):
            src = "cli"
        elif sid and zhihu_auth.get_session(sid):
            snap = session_favorites(sid)
            return {"ok": True,
                    "source": "demo" if snap["mock"] else "oauth",
                    "count": len(snap["favorites"]),
                    "items": snap["favorites"], "user": snap["user"],
                    "note": "来自已建立会话（只读快照）"}
        else:
            src = "mock"
    if src == "cli":
        return await asyncio.to_thread(_cli_result, limit)
    if src == "oauth":
        try:
            items = await zhihu_auth.get_favorites(oauth_token, limit=limit)
        except zhihu_auth.OAuthError as e:
            return {"ok": False, "source": "oauth", "error": str(e)}
        except Exception as e:
            return {"ok": False, "source": "oauth",
                    "error": f"{type(e).__name__}: {e}"}
        return {"ok": True, "source": "oauth",
                "count": len(items), "items": items}
    if src == "mock":
        items = mock_favorites()
        return {"ok": True, "source": "demo", "count": len(items),
                "items": items, "user": dict(zhihu_auth.MOCK_USER),
                "note": "演示数据（零凭证兜底）"}
    return {"ok": False, "error": f"未知数据源: {source}",
            "supported": list(SOURCES) + ["auto"]}


async def get_item(url: str, max_len: int = 6000) -> Dict[str, Any]:
    """单条内容抓取（转发 models.fetch_page_text，懒 import 避免加载模型配置）。

    现状诚实：知乎正文对未登录请求多数 403，抓不到就返回空文本 +
    ok=False，由调用方走摘要降级 —— 与 main.zhihu_pick_article 同口径。
    """
    from models import fetch_page_text
    try:
        text = await fetch_page_text(url, max_len=max_len)
    except Exception as e:
        return {"ok": False, "url": url, "text": "",
                "error": f"{type(e).__name__}: {e}"}
    return {"ok": bool(text), "url": url, "text": text or ""}