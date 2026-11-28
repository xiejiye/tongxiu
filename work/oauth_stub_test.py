# -*- coding: utf-8 -*-
"""OAuth 全链路端到端验证（用本地模拟授权服务器）。

为什么要这个：真凭证要等赛事 12.05 发放。但「等」不等于「没验证」——
用本地 stub 把 authorize → token → profile → favorites 整条路径跑通，
证明凭证到位后唯一的变化就是环境变量，代码不用改。

这一步的意义：把「未接通」从「不知道能不能通」降级为「只差凭证」。
"""
import sys, os, json, threading, time
from http.server import BaseHTTPRequestHandler, HTTPServer

PORT = 8791
BASE = f"http://127.0.0.1:{PORT}"

# ★ 必须在 import zhihu_auth 之前设好（模块在导入时读环境变量）
os.environ["ZHIHU_OAUTH_APP_ID"] = "stub-app-id"
os.environ["ZHIHU_OAUTH_APP_KEY"] = "stub-app-key"
os.environ["ZHIHU_OAUTH_REDIRECT_URI"] = "http://127.0.0.1:8000/api/zhihu/oauth-callback"
os.environ["ZHIHU_ACCESS_SECRET"] = "stub-access-secret"
os.environ["ZHIHU_OAUTH_BASE"] = BASE
os.environ["ZHIHU_USER_API"] = BASE + "/user"

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "server"))

NOW = int(time.time())
FAV_ITEMS = [
    {"Title": "费曼学习法：为什么教是最好的学", "Url": "https://zhuanlan.zhihu.com/p/1",
     "Type": "article", "Created": NOW - 400 * 86400, "Excerpt": "讲不清就是没懂"},
    {"Title": "为什么商场一楼永远卖化妆品", "Url": "https://www.zhihu.com/question/2",
     "Type": "answer", "Created": NOW - 30 * 86400, "Excerpt": "冲动消费买最贵铺位"},
]


class Stub(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _json(self, obj, code=200):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n).decode() if n else ""
        if self.path.startswith("/access_token"):
            # 必须真的收到 app_id / code，才发 token（验证请求体组装正确）
            if "code=stub-code" in raw and "app_id=stub-app-id" in raw:
                return self._json({"access_token": "stub-token", "expires_in": 7200})
            return self._json({"error": "bad request body", "raw": raw[:80]}, 400)
        return self._json({"error": "not found"}, 404)

    def do_GET(self):
        # ★ 顺序要紧：/user/collections 必须先判，否则被 /user 前缀吃掉
        if self.path.startswith("/user/collections"):
            return self._json({"Data": {"Items": FAV_ITEMS, "Total": len(FAV_ITEMS)}})
        if self.path.startswith("/user"):
            return self._json({"Data": {"Name": "站桩用户", "Headline": "用 stub 验证 OAuth 链路"}})
        return self._json({"error": "not found"}, 404)


rows = []


def check(name, ok, detail=""):
    rows.append((name, ok, detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name} | {detail}")


def main():
    srv = HTTPServer(("127.0.0.1", PORT), Stub)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.3)

    import asyncio
    import zhihu_auth as Z

    check("凭证齐备时 oauth_configured()=True", Z.oauth_configured() is True,
          f"app_id={Z.ZHIHU_OAUTH_APP_ID}")

    # ① 授权 URL 组装
    url = Z.build_authorize_url("sess-1")
    check("授权 URL 可生成且含 app_id", "app_id=stub-app-id" in url and "response_type=code" in url,
          url[:70])

    # ② code 换 token（stub 会校验请求体）
    async def flow():
        tok = await Z.exchange_code("stub-code")
        prof = await Z.get_profile(tok.get("access_token") or "stub-token")
        favs = await Z.get_favorites(tok.get("access_token") or "stub-token", limit=20)
        return tok, prof, favs

    tok, prof, favs = asyncio.run(flow())
    check("code 换到 token", bool(tok.get("access_token")), str(tok)[:60])
    check("拿到用户资料", bool(prof), str(prof)[:60])
    check("拿到收藏夹条目", len(favs) == 2, f"{len(favs)} 条")

    if favs:
        f0 = favs[0]
        check("收藏条目有标题与真实链接",
              bool(f0.get("title")) and "zhihu.com" in (f0.get("url") or ""),
              f"{(f0.get('title') or '')[:20]} / {(f0.get('url') or '')[:32]}")
        check("Created 时间戳换算成 days_ago",
              isinstance(f0.get("days_ago"), int) and 390 <= f0["days_ago"] <= 410,
              f"days_ago={f0.get('days_ago')}")
        check("类型被规范化", f0.get("type") in ("article", "answer"), str(f0.get("type")))

    srv.shutdown()
    ok = sum(1 for _, o, _ in rows if o)
    print("=" * 62)
    print(f"OAuth 全链路（模拟服务）：{ok}/{len(rows)} 通过")
    # 回归器用 GBK 捕获子进程输出，中文括号/全角字符可能被破坏，
    # 所以另起一行纯 ASCII 结果给它解析。
    print(f"OAUTH_STUB_RESULT {ok}/{len(rows)}")
    for n, o, d in rows:
        if not o:
            print(f"  失败: {n} — {d}")
    return 0 if ok == len(rows) else 1


if __name__ == "__main__":
    sys.exit(main())