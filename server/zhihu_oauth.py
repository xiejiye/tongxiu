# -*- coding: utf-8 -*-
"""
修炼系统 · 知乎 OAuth 模块
凭证（App ID/App Key）由赛事页面分配，本模块在凭证就绪后即插即用。
流程：授权跳转 → 回调收 code → 换 token → 拉用户信息 → 拉收藏列表
"""
import os
import time
import hashlib
import secrets
from typing import Dict, Optional

import httpx

ZHIHU_OAUTH_APP_ID = os.environ.get("ZHIHU_OAUTH_APP_ID", "")
ZHIHU_OAUTH_APP_KEY = os.environ.get("ZHIHU_OAUTH_APP_KEY", "")
ZHIHU_OAUTH_REDIRECT_URI = os.environ.get(
    "ZHIHU_OAUTH_REDIRECT_URI",
    "https://later-temporal-and-breaking.trycloudflare.com/api/oauth/callback",
)
ZHIHU_ACCESS_SECRET = os.environ.get("ZHIHU_ACCESS_SECRET", "")

AUTH_URL = "https://openapi.zhihu.com/authorize"
TOKEN_URL = "https://openapi.zhihu.com/access_token"
USER_URL = "https://openapi.zhihu.com/user"
FAVS_URL = "https://developer.zhihu.com/api/v1/user/favlists"
FAV_ITEMS_URL = "https://developer.zhihu.com/api/v1/user/favlist/contents"

# 进程内会话（demo 级；正式版换 Redis/DB）
SESSIONS: Dict[str, Dict] = {}


def credentials_ready() -> bool:
    return bool(ZHIHU_OAUTH_APP_ID and ZHIHU_OAUTH_APP_KEY)


def build_authorize_url(session_id: str) -> str:
    """构造授权跳转 URL。state 用会话 ID 摘要（官方回调可能不返 state，双路兼容）"""
    state = hashlib.sha256(session_id.encode()).hexdigest()[:16]
    SESSIONS[session_id] = {"state": state, "created": time.time()}
    return (f"{AUTH_URL}?redirect_uri={ZHIHU_OAUTH_REDIRECT_URI}"
            f"&app_id={ZHIHU_OAUTH_APP_ID}&response_type=code&state={state}")


async def exchange_token(code: str) -> Dict:
    """授权码换 access token"""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(TOKEN_URL, data={
            "app_id": ZHIHU_OAUTH_APP_ID,
            "app_key": ZHIHU_OAUTH_APP_KEY,
            "grant_type": "authorization_code",
            "redirect_uri": ZHIHU_OAUTH_REDIRECT_URI,
            "code": code,
        })
        if r.status_code != 200:
            raise RuntimeError(f"token exchange HTTP {r.status_code}: {r.text[:200]}")
        return r.json()


async def fetch_user(access_token: str) -> Dict:
    """拉授权用户基础信息（只需 OAuth token，无需 Access Secret）"""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(USER_URL, headers={"Authorization": f"Bearer {access_token}"})
        if r.status_code != 200:
            raise RuntimeError(f"user fetch HTTP {r.status_code}: {r.text[:200]}")
        return r.json()


async def fetch_favlists(access_token: str, limit: int = 10) -> Dict:
    """拉用户收藏夹列表（需 Access Secret + OAuth Token）"""
    if not ZHIHU_ACCESS_SECRET:
        return {"data": {"Items": [], "Paging": {"IsEnd": True}},
                "_note": "Access Secret 未配置，收藏列表需官方凭证"}
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(FAVS_URL, params={"Limit": limit}, headers={
            "Authorization": f"Bearer {ZHIHU_ACCESS_SECRET}",
            "X-OAuth-Token": access_token,
            "X-Request-Timestamp": str(int(time.time())),
        })
        if r.status_code != 200:
            raise RuntimeError(f"favlists HTTP {r.status_code}: {r.text[:200]}")
        return r.json()


def new_session() -> str:
    sid = secrets.token_hex(16)
    SESSIONS[sid] = {"state": None, "created": time.time(), "token": None, "user": None}
    return sid
