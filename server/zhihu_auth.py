# -*- coding: utf-8 -*-
"""
修炼系统 · 知乎 OAuth 与用户数据层
- 完整实现 Authorization Code Flow（配置模板，凭证到位即用）
- Mock 演示账号兜底：预置真实感收藏夹数据，评委无需登录即可体验
"""
import os
import time
import hashlib
from typing import Dict, List, Optional

import httpx

ZHIHU_OAUTH_APP_ID = os.environ.get("ZHIHU_OAUTH_APP_ID", "")
ZHIHU_OAUTH_APP_KEY = os.environ.get("ZHIHU_OAUTH_APP_KEY", "")
ZHIHU_OAUTH_REDIRECT_URI = os.environ.get("ZHIHU_OAUTH_REDIRECT_URI", "")
ZHIHU_ACCESS_SECRET = os.environ.get("ZHIHU_ACCESS_SECRET", "")

# ★ AI Works 部署用：官方 4.3 明确「秘钥写入文件直接构建，代码不会上传到仓库」。
#   本地/生产都可以放一个 server/secret_local.py（已在 .gitignore），
#   内容：ZHIHU_ACCESS_SECRET = "..."
#   优先级：环境变量 > secret_local.py（环境变量优先，便于本地调试）
try:
    import secret_local as _sl  # type: ignore
    ZHIHU_ACCESS_SECRET = ZHIHU_ACCESS_SECRET or getattr(_sl, "ZHIHU_ACCESS_SECRET", "")
    ZHIHU_OAUTH_APP_ID = os.environ.get("ZHIHU_OAUTH_APP_ID", "") or getattr(_sl, "ZHIHU_OAUTH_APP_ID", "")
    ZHIHU_OAUTH_APP_KEY = os.environ.get("ZHIHU_OAUTH_APP_KEY", "") or getattr(_sl, "ZHIHU_OAUTH_APP_KEY", "")
    ZHIHU_OAUTH_REDIRECT_URI = os.environ.get("ZHIHU_OAUTH_REDIRECT_URI", "") or getattr(_sl, "ZHIHU_OAUTH_REDIRECT_URI", "")
except Exception:
    pass

# ★ 2026-12-05 SCF / 云托管部署：经过网关反代后 request.base_url 会退化成
#   http://0.0.0.0:9000，知乎会判定 redirect_uri 不匹配。
#   若没显式配 ZHIHU_OAUTH_REDIRECT_URI，但提供了对外域名 PUBLIC_BASE_URL，
#   就用它拼出回调地址（SCF 默认域名是 https，正好满足知乎要求）。
_PUBLIC_BASE_URL = os.environ.get("PUBLIC_BASE_URL", "").rstrip("/")
if not ZHIHU_OAUTH_REDIRECT_URI and _PUBLIC_BASE_URL:
    ZHIHU_OAUTH_REDIRECT_URI = _PUBLIC_BASE_URL + "/api/zhihu/oauth-callback"

# 默认指向知乎开放平台；可用环境变量覆盖。
# 为什么要可覆盖：① 私有化部署 ② 用本地模拟服务端到端验证 OAuth 链路
#（真凭证到位前，能证明代码路径是对的，而不是"等凭证再说"）
_OAPI = os.environ.get("ZHIHU_OAUTH_BASE", "https://openapi.zhihu.com")
AUTHORIZE_URL = os.environ.get("ZHIHU_AUTHORIZE_URL", _OAPI + "/authorize")
TOKEN_URL = os.environ.get("ZHIHU_TOKEN_URL", _OAPI + "/access_token")
PROFILE_URL = os.environ.get("ZHIHU_PROFILE_URL", _OAPI + "/user")
USER_API = os.environ.get("ZHIHU_USER_API", "https://developer.zhihu.com/api/v1/user")
FRONTEND_URL = os.environ.get(
    "FRONTEND_URL",
    "https://unconscious-barnacle-d0a0b6a8693-1551525248.tcloudbaseapp.com/tongxiu-web/",
)

# 会话存储（demo 级；生产换 Redis）
_sessions: Dict[str, Dict] = {}


class OAuthError(Exception):
    pass


def credentials_ready() -> bool:
    """别名：App ID/Key/Redirect 是否就绪"""
    return oauth_configured()


def new_session(mock: bool = False) -> str:
    """创建一个 OAuth 会话 id（用于 state 参数防 CSRF）"""
    import secrets
    sid = secrets.token_urlsafe(16)
    _sessions[sid] = {"sid": sid, "mock": mock, "created": time.time(),
                      "user": None, "favorites": []}
    return sid


def save_session(sid: str, user: Dict, favorites: List[Dict], mock: bool = False) -> Dict:
    """回调成功后写入会话（真实数据）"""
    sess = {"sid": sid, "mock": mock, "created": time.time(),
            "user": user, "favorites": favorites}
    _sessions[sid] = sess
    return sess


def oauth_configured() -> bool:
    return bool(ZHIHU_OAUTH_APP_ID and ZHIHU_OAUTH_APP_KEY and ZHIHU_OAUTH_REDIRECT_URI)


def build_authorize_url(session_token: str) -> str:
    """生成知乎授权页 URL"""
    if not oauth_configured():
        raise OAuthError("OAuth 未配置（等待赛事页面发放 App ID/Key）")
    from urllib.parse import quote
    return (f"{AUTHORIZE_URL}?redirect_uri={quote(ZHIHU_OAUTH_REDIRECT_URI, safe='')}"
            f"&app_id={ZHIHU_OAUTH_APP_ID}&response_type=code"
            f"&state={session_token}")


def _as_dict(val) -> Dict:
    return val if isinstance(val, dict) else {}


async def exchange_code(code: str) -> Dict:
    """用授权码换 access token"""
    if not oauth_configured():
        raise OAuthError("OAuth 未配置")
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(
            TOKEN_URL,
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data={
                "app_id": ZHIHU_OAUTH_APP_ID,
                "app_key": ZHIHU_OAUTH_APP_KEY,
                "grant_type": "authorization_code",
                "redirect_uri": ZHIHU_OAUTH_REDIRECT_URI,
                "code": code,
            },
        )
        try:
            raw = r.json()
        except Exception:
            raw = {}
        data = _as_dict(raw)
        inner_d = _as_dict(data.get("data"))
        inner_D = _as_dict(data.get("Data"))
        token = data.get("access_token") or inner_d.get("access_token") or inner_D.get("access_token")
        if r.status_code != 200 or not token:
            err_code = data.get("code") if data.get("code") is not None else data.get("Code")
            raw_d = data.get("data") if isinstance(data.get("data"), str) else ""
            raw_D = data.get("Data") if isinstance(data.get("Data"), str) else ""
            msg = (
                data.get("message")
                or data.get("Message")
                or inner_d.get("message")
                or inner_D.get("message")
                or raw_d
                or raw_D
                or r.text[:160]
            )
            prefix = f"code={err_code} " if err_code is not None else ""
            raise OAuthError(f"token exchange HTTP {r.status_code} ({prefix}{msg})")
        out = dict(data)
        out["access_token"] = token
        if "expires_in" not in out:
            exp = inner_d.get("expires_in") if inner_d.get("expires_in") is not None else inner_D.get("expires_in")
            if exp is not None:
                out["expires_in"] = exp
        return out


async def get_profile(oauth_token: str) -> Dict:
    """获取授权用户基础信息（黑客松官方 /user 接口：Access Secret + X-OAuth-Token）"""
    if ZHIHU_ACCESS_SECRET:
        headers = {
            "Authorization": f"Bearer {ZHIHU_ACCESS_SECRET}",
            "X-OAuth-Token": oauth_token,
            "X-Request-Timestamp": str(int(time.time())),
            "Content-Type": "application/json",
        }
    else:
        headers = {"Authorization": f"Bearer {oauth_token}"}
    async with httpx.AsyncClient(timeout=20) as client:
        r = await client.get(PROFILE_URL, headers=headers)
        if r.status_code != 200:
            raise OAuthError(f"profile HTTP {r.status_code}")
        data = _as_dict(r.json())
        src = _as_dict(data.get("data")) or _as_dict(data.get("Data")) or _as_dict(data.get("user")) or data
        if not src:
            return {"name": "知乎用户"}
        return {
            "name": src.get("name") or src.get("Fullname") or src.get("fullname") or "知乎用户",
            "avatar_url": src.get("avatar_url") or src.get("AvatarUrl") or "",
            "headline": src.get("headline") or src.get("Headline") or "",
            "url": src.get("url") or src.get("Url") or "",
        }


def _parse_collection_items(items: List[Dict]) -> List[Dict]:
    """将知乎开放平台 CollectionContentItem 归一化为站内标准收藏条目。"""
    out = []
    now_ts = time.time()
    for it in (items or []):
        if not isinstance(it, dict):
            continue
        days = None
        for k in ("FavTime", "CreatedAt", "Created", "Updated", "CreatedTime"):
            ts = it.get(k)
            if isinstance(ts, (int, float)) and ts > 0:
                days = max(0, int((now_ts - (ts / 1000 if ts > 1e12 else ts)) / 86400))
                break
        author_obj = it.get("Author")
        author_name = author_obj.get("Name", "") if isinstance(author_obj, dict) else ""
        out.append({
            "title": it.get("Title", ""),
            "url": it.get("Url", ""),
            "type": it.get("ContentType", "article"),
            "excerpt": (it.get("Summary") or "")[:200],
            "author": author_name,
            "days_ago": days if days is not None else 30,
            "read_pct": it.get("ReadProgress", 0),
            "real": True,
        })
    return [x for x in out if x.get("title")]


async def get_favorites(oauth_token: str, limit: int = 50) -> List[Dict]:
    """拉取授权用户收藏（优先 /collections，空时降级 /favlists + /favlist_contents）"""
    if not ZHIHU_ACCESS_SECRET:
        raise OAuthError("Access Secret 未配置（developer.zhihu.com 生成）")
    headers = {
        "Authorization": f"Bearer {ZHIHU_ACCESS_SECRET}",
        "X-OAuth-Token": oauth_token,
        "X-Request-Timestamp": str(int(time.time())),
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(f"{USER_API}/collections", headers=headers,
                             params={"Limit": limit})
        if r.status_code != 200:
            raise OAuthError(f"collections HTTP {r.status_code}")
        raw = _as_dict(r.json())
        data = _as_dict(raw.get("Data")) or _as_dict(raw.get("data"))
        items = _parse_collection_items(data.get("Items") or [])
        if items:
            return items
        # Fallback: /favlists -> first UrlToken -> /favlist_contents
        rf = await client.get(f"{USER_API}/favlists", headers=headers, params={"Limit": 10})
        if rf.status_code == 200:
            rf_raw = _as_dict(rf.json())
            rf_data = _as_dict(rf_raw.get("Data")) or _as_dict(rf_raw.get("data"))
            favlists = rf_data.get("Items") or []
            if favlists and isinstance(favlists[0], dict) and favlists[0].get("UrlToken"):
                tok = favlists[0]["UrlToken"]
                rc = await client.get(
                    f"{USER_API}/favlist_contents",
                    headers=headers,
                    params={"FavlistUrlToken": str(tok), "Offset": 0, "Limit": min(30, limit)},
                )
                if rc.status_code == 200:
                    rc_raw = _as_dict(rc.json())
                    rc_data = _as_dict(rc_raw.get("Data")) or _as_dict(rc_raw.get("data"))
                    citems = rc_data.get("Items") or []
                    return _parse_collection_items(citems)
        return []


# ================= Mock 演示账号 =================
MOCK_FAVORITES = [
    {
        "title": "费曼学习法：为什么教是最好的学",
        "url": "https://zhuanlan.zhihu.com/p/demo-feynman",
        "type": "article",
        "excerpt": "如果你不能向一个孩子解释清楚，说明你自己也没懂。",
        "days_ago": 187,
        "read_pct": 12,
    },
    {
        "title": "为什么商场一楼永远卖化妆品，顶楼才是电影院？",
        "url": "https://www.zhihu.com/question/demo-retail",
        "type": "answer",
        "excerpt": "冲动消费买最贵的铺位，目的性消费去最便宜的角落。",
        "days_ago": 62,
        "read_pct": 8,
    },
    {
        "title": "如何系统性地搭建个人知识管理体系？",
        "url": "https://zhuanlan.zhihu.com/p/demo-pkm",
        "type": "article",
        "excerpt": "收藏不等于学会——输入要经过处理，才能变成输出。",
        "days_ago": 241,
        "read_pct": 0,
    },
    {
        "title": "为什么聪明人也经常做蠢事？——认知偏差入门",
        "url": "https://zhuanlan.zhihu.com/p/demo-bias",
        "type": "article",
        "excerpt": "确认偏误：我们只看见支持自己观点的证据。",
        "days_ago": 133,
        "read_pct": 3,
    },
    {
        "title": "普通人的第一笔储蓄，应该怎么配置？",
        "url": "https://www.zhihu.com/question/demo-savings",
        "type": "answer",
        "excerpt": "先建应急金，再谈收益——顺序错了全都白搭。",
        "days_ago": 305,
        "read_pct": 0,
    },
]

MOCK_USER = {
    "name": "演示用户",
    "headline": "收藏了很多，读完了很少",
    "favorites_count": 47,
    "avatar": None,
}


def create_mock_session() -> Dict:
    """创建演示会话（不依赖任何凭证）"""
    sid = "mock-" + hashlib.md5(str(time.time()).encode()).hexdigest()[:12]
    _sessions[sid] = {
        "mock": True,
        "user": MOCK_USER,
        "favorites": MOCK_FAVORITES,
        "created_at": time.time(),
    }
    return {"session_token": sid, "user": MOCK_USER, "favorites": MOCK_FAVORITES}


def get_session(sid: str) -> Optional[Dict]:
    return _sessions.get(sid)
