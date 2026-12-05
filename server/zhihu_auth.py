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


async def exchange_code(code: str) -> Dict:
    """用授权码换 access token"""
    if not oauth_configured():
        raise OAuthError("OAuth 未配置")
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(TOKEN_URL, data={
            "app_id": ZHIHU_OAUTH_APP_ID,
            "app_key": ZHIHU_OAUTH_APP_KEY,
            "grant_type": "authorization_code",
            "redirect_uri": ZHIHU_OAUTH_REDIRECT_URI,
            "code": code,
        })
        if r.status_code != 200:
            raise OAuthError(f"token exchange HTTP {r.status_code}")
        data = r.json()
        if "access_token" not in data:
            raise OAuthError("token exchange 响应缺 access_token")
        return data


async def get_profile(oauth_token: str) -> Dict:
    """获取授权用户基础信息（黑客松专用接口）"""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(PROFILE_URL,
                             headers={"Authorization": f"Bearer {oauth_token}"})
        if r.status_code != 200:
            raise OAuthError(f"profile HTTP {r.status_code}")
        return r.json()


async def get_favorites(oauth_token: str, limit: int = 50) -> List[Dict]:
    """拉取授权用户收藏（收藏夹列表 + 内容）"""
    if not ZHIHU_ACCESS_SECRET:
        raise OAuthError("Access Secret 未配置（developer.zhihu.com 生成）")
    headers = {
        "Authorization": f"Bearer {ZHIHU_ACCESS_SECRET}",
        "X-OAuth-Token": oauth_token,
        "X-Request-Timestamp": str(int(time.time())),
    }
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(f"{USER_API}/collections", headers=headers,
                             params={"Limit": limit})
        if r.status_code != 200:
            raise OAuthError(f"collections HTTP {r.status_code}")
        data = r.json().get("Data", {})
        items = data.get("Items", [])
        out = []
        for it in items:
            # 知乎返回的时间戳 → 距今天数
            days = None
            for k in ("Created", "Updated", "CreatedTime"):
                ts = it.get(k)
                if isinstance(ts, (int, float)) and ts > 0:
                    days = max(0, int((time.time() - (ts / 1000 if ts > 1e12 else ts)) / 86400))
                    break
            out.append({
                "title": it.get("Title", ""),
                "url": it.get("Url", ""),
                "type": it.get("ContentType", "article"),
                "excerpt": (it.get("Summary") or "")[:200],
                "days_ago": days if days is not None else 30,
                # 阅读进度知乎不提供，用「未读完」的默认值，前端会显示成"读了一半"
                "read_pct": it.get("ReadProgress", 0),
                "real": True,
            })
        return out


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
