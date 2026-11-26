# -*- coding: utf-8 -*-
"""
OAuth 全链路验证（不需要真实凭证）
用 monkeypatch 替换 httpx，模拟知乎开放平台的返回，
验证：授权 URL 生成 → code 换 token → 拉 profile → 拉收藏 → 建会话 → 产品可用
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "server"))

# 注入假凭证（模拟赛事发放后的状态）
os.environ["ZHIHU_OAUTH_APP_ID"] = "test_app_id"
os.environ["ZHIHU_OAUTH_APP_KEY"] = "test_app_key"
os.environ["ZHIHU_OAUTH_REDIRECT_URI"] = "http://127.0.0.1:8000/api/zhihu/oauth-callback"
os.environ["ZHIHU_ACCESS_SECRET"] = "test_access_secret"

import httpx
import zhihu_auth


# ---------- 伪造知乎开放平台 ----------
class FakeResponse:
    def __init__(self, status_code, payload):
        self.status_code = status_code
        self._payload = payload
        self.text = str(payload)

    def json(self):
        return self._payload


class FakeAsyncClient:
    """模拟 httpx.AsyncClient，按 URL 返回不同的假数据"""

    def __init__(self, *a, **kw):
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *a):
        return False

    async def post(self, url, data=None, json=None, headers=None, **kw):
        if "access_token" in url:
            # 校验请求体带了必需的四个字段
            assert data and data.get("grant_type") == "authorization_code", "缺 grant_type"
            assert data.get("app_id") == "test_app_id", "app_id 未传"
            assert data.get("code") == "fake_code_123", "code 未传"
            return FakeResponse(200, {
                "access_token": "fake_oauth_token_abc",
                "expires_in": 86400,
                "token_type": "Bearer",
            })
        return FakeResponse(404, {})

    async def get(self, url, headers=None, params=None, **kw):
        if "/user" in url and "collections" not in url:
            # profile 用 OAuth token 直连（知乎开放平台 user 接口）
            assert headers.get("Authorization") == "Bearer fake_oauth_token_abc", "OAuth token 未带"
            return FakeResponse(200, {"Data": {
                "Id": "u_123", "Name": "测试用户", "Headline": "在知乎学习的人",
            }})
        if "collections" in url:
            # 收藏接口必须带 Access Secret + OAuth token + 时间戳
            assert headers.get("Authorization") == "Bearer test_access_secret", "Access Secret 未带"
            assert headers.get("X-OAuth-Token") == "fake_oauth_token_abc", "OAuth token 未带"
            assert "X-Request-Timestamp" in headers, "缺时间戳"
            import time as _t
            now_ms = int(_t.time() * 1000)
            return FakeResponse(200, {"Data": {"Items": [
                {
                    "Title": "为什么聪明人也经常做蠢事？",
                    "Url": "https://zhuanlan.zhihu.com/p/20500692",
                    "ContentType": "article",
                    "Summary": "认知偏差" * 60,          # 够长，应被当作正文
                    "Created": now_ms - 133 * 86400 * 1000,
                },
                {
                    "Title": "普通人的第一笔储蓄应该怎么配置",
                    "Url": "https://www.zhihu.com/question/123/answer/456",
                    "ContentType": "answer",
                    "Summary": "先说结论：先留 6 个月生活费。",
                    "Created": now_ms - 305 * 86400 * 1000,
                },
            ]}})
        return FakeResponse(404, {})


httpx.AsyncClient = FakeAsyncClient


async def main():
    results = []

    def check(name, ok, detail=""):
        results.append((name, ok, detail))
        print(f"{'PASS' if ok else 'FAIL'} | {name} | {detail}")

    # 1. 凭证就绪判定
    try:
        ok = zhihu_auth.oauth_configured()
        check("凭证就绪判定", ok, f"app_id={zhihu_auth.ZHIHU_OAUTH_APP_ID}")
    except Exception as e:
        check("凭证就绪判定", False, str(e))

    # 2. 授权 URL 生成
    try:
        url = zhihu_auth.build_authorize_url("state_xyz")
        ok = ("app_id=test_app_id" in url and "state=state_xyz" in url
              and "response_type=code" in url)
        check("授权 URL 生成", ok, url[:80])
    except Exception as e:
        check("授权 URL 生成", False, str(e))

    # 3. code 换 token
    try:
        td = await zhihu_auth.exchange_code("fake_code_123")
        ok = td.get("access_token") == "fake_oauth_token_abc"
        check("code 换 access_token", ok, f"token={td.get('access_token','')[:18]}…")
    except Exception as e:
        check("code 换 access_token", False, str(e))

    # 4. 拉用户资料
    try:
        prof = await zhihu_auth.get_profile("fake_oauth_token_abc")
        name = (prof.get("Data") or {}).get("Name") or prof.get("Name") or ""
        check("拉取用户资料", bool(name), f"name={name}")
    except Exception as e:
        check("拉取用户资料", False, str(e))

    # 5. 拉收藏 + 字段补齐
    try:
        favs = await zhihu_auth.get_favorites("fake_oauth_token_abc")
        ok = len(favs) == 2
        # 关键：必须补齐前端要用的 days_ago / read_pct / excerpt
        has_fields = all(
            ("days_ago" in f and "read_pct" in f and "excerpt" in f) for f in favs
        )
        check("拉取收藏列表", ok, f"{len(favs)} 篇")
        check("收藏字段补齐(防 undefined)", has_fields,
              f"days={[f['days_ago'] for f in favs]}")
    except Exception as e:
        check("拉取收藏列表", False, str(e))
        check("收藏字段补齐(防 undefined)", False, str(e))

    # 6. 建会话 + 读取
    try:
        sid = zhihu_auth.new_session()
        prof = {"Data": {"Name": "测试用户"}}
        favs = await zhihu_auth.get_favorites("fake_oauth_token_abc")
        zhihu_auth.save_session(sid, prof, favs, mock=False)
        sess = zhihu_auth.get_session(sid)
        ok = sess and len(sess.get("favorites", [])) == 2 and not sess.get("mock")
        check("建立真实会话", ok, f"sid={sid[:8]}… favs={len(sess.get('favorites',[])) if sess else 0}")
    except Exception as e:
        check("建立真实会话", False, str(e))

    print("=" * 60)
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"OAuth 全链路: {passed}/{len(results)} 通过")
    return passed == len(results)


if __name__ == "__main__":
    ok = asyncio.run(main())
    sys.exit(0 if ok else 1)
