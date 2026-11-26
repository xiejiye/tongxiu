# -*- coding: utf-8 -*-
"""
修炼系统 · 知乎 OAuth 接入（收藏夹真实数据）
按官方 hackathon-oauth.md + oauth.md + user-api.md 实现。
App ID/Key 从赛事页面获取（12.05 提交开启后）；未配置时走 Mock 收藏夹。
"""
import os
import json
import time
import asyncio
import uuid
from typing import Dict, List, Optional

import httpx

# ---------- 配置（环境变量 / .env） ----------
APP_ID = os.environ.get("ZHIHU_OAUTH_APP_ID", "")
APP_KEY = os.environ.get("ZHIHU_OAUTH_APP_KEY", "")
ACCESS_SECRET = os.environ.get("ZHIHU_ACCESS_SECRET", "")
REDIRECT_URI = os.environ.get("ZHIHU_OAUTH_REDIRECT_URI",
                              "http://127.0.0.1:8000/api/oauth/callback")

AUTHORIZE_URL = "https://openapi.zhihu.com/authorize"
TOKEN_URL = "https://openapi.zhihu.com/access_token"
USER_INFO_URL = "https://openapi.zhihu.com/user"
FAVLISTS_URL = "https://developer.zhihu.com/api/v1/user/favlists"
FAV_CONTENT_URL = "https://developer.zhihu.com/api/v1/user/favlists/{id}/contents"
RECENT_FAV_URL = "https://developer.zhihu.com/api/v1/user/favorites/recent"

# 会话存储（常驻单进程 Map；正式版换 Redis）
SESSIONS: Dict[str, Dict] = {}
STATE_MAP: Dict[str, str] = {}  # state -> redirect 目的地

MOCK_FAVORITES = [
    {"title": "费曼学习法：为什么教是最好的学",
     "url": "https://zhuanlan.zhihu.com/p/demo-feynman",
     "fav_at": "187 天前", "folder": "学习"},
    {"title": "为什么商场一楼永远卖化妆品，顶楼才是电影院？",
     "url": "https://www.zhihu.com/question/demo-retail",
     "fav_at": "62 天前", "folder": "默认收藏夹"},
    {"title": "如何评价「先完成再完美」这句话？",
     "url": "https://www.zhihu.com/question/demo-perfect",
     "fav_at": "31 天前", "folder": "默认收藏夹"},
    {"title": "有哪些让你相见恨晚的学习方法？",
     "url": "https://www.zhihu.com/question/demo-methods",
     "fav_at": "9 天前", "folder": "学习"},
]


def oauth_configured() -> bool:
    return bool(APP_ID and APP_KEY)


def build_authorize_url() -> str:
    """构造知乎授权页 URL"""
    state = uuid.uuid4().hex
    STATE_MAP[state] = "/"  # 授权后回到首页
    params = f"redirect_uri={REDIRECT_URI}&app_id={APP_ID}&response_type=code&state={state}"
    return f"{AUTHORIZE_URL}?{params}"


async def exchange_code(code: str) -> Dict:
    """授权码换 access_token"""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(TOKEN_URL, data={
            "app_id": APP_ID,
            "app_key": APP_KEY,
            "grant_type": "authorization_code",
            "redirect_uri": REDIRECT_URI,
            "code": code,
        })
        if r.status_code != 200:
            raise RuntimeError(f"token exchange failed: {r.status_code} {r.text[:200]}")
        return r.json()


async def get_user_info(access_token: str) -> Dict:
    """黑客松基础信息接口：GET openapi.zhihu.com/user，Bearer OAuth token"""
    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.get(USER_INFO_URL, headers={
            "Authorization": f"Bearer {access_token}"})
        if r.status_code != 200:
            raise RuntimeError(f"user info failed: {r.status_code}")
        return r.json()


async def get_favorites(access_token: str) -> List[Dict]:
    """读取授权用户收藏夹（favlists + 内容）"""
    headers = {
        "Authorization": f"Bearer {ACCESS_SECRET}",
        "X-OAuth-Token": access_token,
        "X-Request-Timestamp": str(int(time.time())),
    }
    out = []
    async with httpx.AsyncClient(timeout=30) as client:
        # 1. 收藏夹列表
        r = await client.get(FAVLISTS_URL, headers=headers)
        if r.status_code != 200:
            raise RuntimeError(f"favlists failed: {r.status_code}")
        favlists = r.json().get("Data", {}).get("Items", []) or \
                   r.json().get("data", {}).get("items", []) or \
                   r.json().get("Items", [])
        # 2. 每个收藏夹内容
        for fl in favlists[:3]:
            fid = fl.get("UrlToken") or fl.get("Id") or fl.get("id")
            fname = fl.get("Title") or fl.get("Name") or fl.get("title") or "收藏夹"
            if not fid:
                continue
            rr = await client.get(FAV_CONTENT_URL.format(id=fid), headers=headers)
            if rr.status_code == 200:
                items = rr.json().get("Data", {}).get("Items", []) or \
                        rr.json().get("data", {}).get("items", [])
                for it in items[:10]:
                    out.append({
                        "title": it.get("Title") or it.get("title") or "未命名",
                        "url": it.get("Url") or it.get("url") or "",
                        "folder": fname,
                        "fav_at": "",
                    })
    return out


def mock_login(name: str = "演示用户") -> Dict:
    """Mock 登录：无凭证时创建演示会话，返回演示收藏夹"""
    sid = uuid.uuid4().hex
    SESSIONS[sid] = {"user": {"name": name}, "favorites": MOCK_FAVORITES,
                     "is_mock": True, "created": time.time()}
    return {"session_id": sid, "user": SESSIONS[sid]["user"],
            "favorites": SESSIONS[sid]["favorites"], "is_mock": True}
