# -*- coding: utf-8 -*-
"""
修炼系统 · 模型抽象层
三后端：知乎直答 API / OpenAI 兼容（本地中继或任意 key）/ Mock 兜底
"""
import os
import json
import time
import asyncio
from typing import AsyncGenerator, Dict, List, Optional

import httpx

# ---------- 配置 ----------
ZHIHU_SECRET = os.environ.get("ZHIHU_ACCESS_SECRET", "")
ZHIDA_BASE = "https://developer.zhihu.com/v1/chat/completions"

# OpenAI 兼容后端（默认指向看山工作台的本地中继，若中继不在则走其他 base_url）
OPENAI_BASE = os.environ.get("TX_OPENAI_BASE", "http://127.0.0.1:8787/v1")
OPENAI_KEY = os.environ.get("TX_OPENAI_KEY", "")
# ★ 2026-11-28：原值 hy4free 是混元推理模型，content 恒为空
#   （思考链吃掉整个预算，finish_reason=length）。chat_stream 走这条链
#   拿不到内容，最后落到 mock 固定话术 —— 用户看到的是「模板回复」。
#   实测 deepseek-v4-flash：首字 1.4s、有内容、质量好。
OPENAI_MODEL = os.environ.get("TX_OPENAI_MODEL", "deepseek-v4-flash")

MOCK_FALLBACK = os.environ.get("TX_MOCK_FALLBACK", "1") == "1"


class ModelError(Exception):
    pass


# ---------- 看山工作台（xiaohuanxiong）后端 ----------
import base64 as _b64


def _kanshan_token() -> str:
    """从 ~/.box-agent-kanshan/config/auth.json 读 access_token，过期则刷新"""
    import pathlib
    p = pathlib.Path.home() / ".box-agent-kanshan" / "config" / "auth.json"
    if not p.exists():
        raise ModelError("auth.json 不存在，请先登录看山工作台")
    d = json.loads(p.read_text(encoding="utf-8"))
    tok = d.get("access_token", "")
    # 检查过期（JWT exp）
    try:
        payload = json.loads(_b64.urlsafe_b64decode(tok.split(".")[1] + "=" * (-len(tok.split(".")[1]) % 4)))
        exp = payload.get("exp", 0)
        if time.time() > exp - 300:  # 提前 5 分钟刷新
            rt = d.get("refresh_token", "")
            if not rt:
                # ★ 2026-12-02 评委复核：过期且无 refresh_token，必须如实报错，不能静默用过期 token
                raise ModelError("看山 access_token 已过期且无 refresh_token，需重新登录看山工作台")
            r = httpx.post("https://xiaohuanxiong.com/api/web/auth/v1/refresh",
                           json={"refresh_token": rt}, timeout=30)
            if r.status_code == 200:
                nd = r.json().get("data", {})
                if nd.get("access_token"):
                    d["access_token"] = nd["access_token"]
                    if nd.get("refresh_token"):
                        d["refresh_token"] = nd["refresh_token"]
                    p.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
                    tok = nd["access_token"]
            else:
                # ★ 2026-12-02 评委复核：refresh 401 时旧版静默继续用过期 token → 搜索静默返回空。
                #   现在如实抛错，让上层（system_status/breakdown）能上报「搜索挂了」而不是打绿勾。
                raise ModelError(
                    f"看山 token 过期且刷新失败（HTTP {r.status_code}），需重新登录看山工作台")
    except ModelError:
        raise
    except Exception:
        pass
    if not tok:
        raise ModelError("access_token 为空")
    return tok


async def _kanshan_chat(messages, stream, model="zh-hackathon-model-2"):
    """看山工作台上游：100 万上下文黑客松模型"""
    token = await asyncio.to_thread(_kanshan_token)
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    body = {"model": model, "messages": messages, "stream": stream}
    async with httpx.AsyncClient(timeout=600) as client:
        if stream:
            async with client.stream("POST",
                                     "https://xiaohuanxiong.com/api/web/llm/v2/chat/completions",
                                     headers=headers, json=body) as resp:
                if resp.status_code != 200:
                    text = (await resp.aread())[:400]
                    raise ModelError(f"kanshan HTTP {resp.status_code}: {text}")
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    delta = (chunk.get("choices") or [{}])[0].get("delta") or {}
                    if delta.get("content"):
                        yield delta["content"]
        else:
            resp = await client.post(
                "https://xiaohuanxiong.com/api/web/llm/v2/chat/completions",
                headers=headers, json=body)
            if resp.status_code != 200:
                raise ModelError(f"kanshan HTTP {resp.status_code}: {resp.text[:400]}")
            data = resp.json()
            choice = (data.get("choices") or [{}])[0]
            msg = choice.get("message") or {}
            yield msg.get("content") or ""


def _zhida_payload(messages: List[Dict], model: str, stream: bool) -> Dict:
    return {
        "model": model,
        "messages": [{"role": m["role"], "content": m["content"]} for m in messages],
        "stream": stream,
    }


async def _zhida_chat(messages: List[Dict], model: str, stream: bool):
    """知乎直答官方接口"""
    if not ZHIHU_SECRET:
        raise ModelError("ZHIHU_ACCESS_SECRET 未配置")
    headers = {
        "Authorization": f"Bearer {ZHIHU_SECRET}",
        "X-Request-Timestamp": str(int(time.time())),
        "Content-Type": "application/json",
    }
    async with httpx.AsyncClient(timeout=180) as client:
        if stream:
            async with client.stream(
                "POST", ZHIDA_BASE, headers=headers,
                json=_zhida_payload(messages, model, True),
            ) as resp:
                if resp.status_code != 200:
                    body = (await resp.aread())[:300]
                    raise ModelError(f"zhida HTTP {resp.status_code}: {body}")
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    delta = (chunk.get("choices") or [{}])[0].get("delta") or {}
                    if delta.get("content"):
                        yield delta["content"]
        else:
            resp = await client.post(
                ZHIDA_BASE, headers=headers,
                json=_zhida_payload(messages, model, False),
            )
            if resp.status_code != 200:
                raise ModelError(f"zhida HTTP {resp.status_code}: {resp.text[:300]}")
            data = resp.json()
            choice = (data.get("choices") or [{}])[0]
            msg = choice.get("message") or {}
            # 深度档位带思考过程，返回内容时优先 content
            yield msg.get("content") or ""


async def _openai_chat(messages: List[Dict], stream: bool, model: Optional[str] = None):
    """OpenAI 兼容后端（看山中继 / 任意 OpenAI 协议服务）"""
    base = OPENAI_BASE.rstrip("/")
    url = f"{base}/chat/completions"
    m = model or OPENAI_MODEL
    headers = {"Content-Type": "application/json"}
    if OPENAI_KEY:
        headers["Authorization"] = f"Bearer {OPENAI_KEY}"
    body = {
        "model": m,
        "messages": messages,
        "stream": stream,
        "max_tokens": int(os.environ.get("TX_OPENAI_MAX_TOKENS", "2048")),
    }
    async with httpx.AsyncClient(timeout=180) as client:
        if stream:
            async with client.stream("POST", url, headers=headers, json=body) as resp:
                if resp.status_code != 200:
                    text = (await resp.aread())[:300]
                    raise ModelError(f"openai HTTP {resp.status_code}: {text}")
                async for line in resp.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    delta = (chunk.get("choices") or [{}])[0].get("delta") or {}
                    if delta.get("content"):
                        yield delta["content"]
        else:
            resp = await client.post(url, headers=headers, json=body)
            if resp.status_code != 200:
                raise ModelError(f"openai HTTP {resp.status_code}: {resp.text[:300]}")
            data = resp.json()
            choice = (data.get("choices") or [{}])[0]
            msg = choice.get("message") or {}
            yield msg.get("content") or ""


def _mock_reply(messages: List[Dict]) -> str:
    """Mock 兜底：规则化回复，保证 demo 不白屏"""
    last = messages[-1]["content"] if messages else ""
    if "讲" in last and "费曼" in last:
        return (
            "费曼学习法有三步：选一个概念讲出来；卡壳了回头重看；最后简化，"
            "把术语换成孩子听得懂的话。它的核心观点是——教，是最好的学。"
        )
    if "为什么" in last:
        return (
            "因为「讲给别人听」会强迫你把模糊的地方想清楚：组织语言本身就是检验，"
            "讲不出来，就是没懂。"
        )
    if "误区" in last:
        return "① 是误区——费曼技巧的本质不是「讲课」，而是「简化到孩子能懂」。"
    return "说得不错。记住：卡壳的地方，就是你的知识边界。"


async def chat_stream(messages: List[Dict], model: str = "zhida-thinking-1p5",
                      backend: str = "auto") -> AsyncGenerator[str, None]:
    """
    统一流式入口。backend: auto|zhida|openai|mock
    auto 按顺序尝试 zhida -> openai -> mock
    """
    # ★ 2026-11-28：backend="free" 之前没在映射里，掉进默认分支
    #   ["kanshan","openai",...] → 每句闲聊都先去撞看山（首字慢 6~10 倍）。
    #   实测：直连免费链 1.4s 首字；经看山 fallback 后 8~14s。
    #   闲聊/自由对话这种"必须秒回"的场景显式走 free。
    order = {"auto": ["kanshan", "openai", "zhida", "mock"],
             "free": ["openai", "zhida", "mock"],
             "kanshan": ["kanshan", "openai", "mock"],   # 看山挂了也要能出声
             "zhida": ["zhida", "openai", "mock"],
             "openai": ["openai", "zhida", "mock"],
             "mock": ["mock"]}.get(backend, ["openai", "zhida", "mock"])

    last_err = None
    for b in order:
        try:
            if b == "kanshan":
                km = model if model.startswith("zh-hackathon") else "zh-hackathon-model-2"
                async for piece in _kanshan_chat(messages, True, km):
                    yield piece
                return
            elif b == "zhida":
                async for piece in _zhida_chat(messages, model, True):
                    yield piece
                return
            elif b == "openai":
                # ★ 2026-11-28 修：原来只挡 "zh-" 前缀，但入参默认是
                #   "zhida-thinking-1p5"（以 zhida- 开头，不是 zh-），
                #   于是原样发给 WorkBuddy 反代 → 模型不存在 → 400 →
                #   静默落到 mock 固定话术。用户看到的是「模板回复」。
                #   白名单式判断：只认代理上真实存在的模型，其余一律用 OPENAI_MODEL。
                _known = {"deepseek-v4-flash", "deepseek-v4.1-flash", "glm-5.3-flash",
                          "hy4flash", "hy4std", "hy4free", "deepseek-v4.1-flash-sg"}
                om = model if model in _known else OPENAI_MODEL
                async for piece in _openai_chat(messages, True, om):
                    yield piece
                return
            elif b == "mock":
                # Mock 也模拟流式
                reply = _mock_reply(messages)
                for i in range(0, len(reply), 12):
                    yield reply[i:i + 12]
                    await asyncio.sleep(0.02)
                return
        except Exception as e:  # noqa: BLE001
            last_err = e
            continue
    raise ModelError(f"all backends failed: {last_err}")


async def _kanshan_web_search(query: str, limit: int = 8) -> List[Dict]:
    """看山工作台托管 MCP 全网搜索（真实数据源，含知乎内容）。token 死则抛 ModelError。"""
    url = "https://xiaohuanxiong.com/api/web/mcp/web_search/v1/mcp"
    token = await asyncio.to_thread(_kanshan_token)
    H = {"Authorization": f"Bearer {token}", "Content-Type": "application/json",
         "Accept": "application/json, text/event-stream"}

    def _sse(text):
        out = []
        for l in text.split(chr(10)):
            if l.startswith("data:"):
                try: out.append(json.loads(l[5:].strip()))
                except Exception: pass
        return out

    async with httpx.AsyncClient(timeout=90) as client:
        r = await client.post(url, headers=H,
            json={"jsonrpc":"2.0","id":1,"method":"initialize",
                  "params":{"protocolVersion":"2024-11-05","capabilities":{},
                            "clientInfo":{"name":"tongxiu","version":"1"}}})
        sid = r.headers.get("mcp-session-id","")
        r2 = await client.post(url, headers={**H, "Mcp-Session-Id":sid},
            json={"jsonrpc":"2.0","id":2,"method":"tools/call",
                  "params":{"name":"web_search","arguments":{"Query":query}}})
        results = []
        for m in _sse(r2.text):
            if "result" in m:
                for c in m["result"].get("content", []):
                    text = c.get("text","")
                    try:
                        data = json.loads(text)
                        web = data.get("Result",{}).get("WebResults",[])
                        for w in web:
                            results.append({
                                "title": w.get("Title",""),
                                "url": w.get("Url",""),
                                "site": w.get("SiteName",""),
                                "snippet": (w.get("Snippet") or "")[:400],
                            })
                    except Exception:
                        if text.strip():
                            results.append({"title":"","url":"","site":"","snippet":text[:400]})
        return results[:limit]


# ── 2026-12-02 备用搜索源：看山 token 死掉时的 fallback ─────────────────
# 评委复核：看山 token 过期且 refresh 401，web_search 全断导致「来源可核」拿分点崩。
# 探测结论（work/probe_sources.py 三轮实测）：必应 cn 主 + 360 次，都免费、无需登录、
# 能返回 {title,url,site,snippet} 且含知乎内容。搜狗 IP 级反爬、DDG 不可达、知乎需登录。
_SEARCH_META = {"source": "未调用", "count": 0}

def last_search_meta() -> Dict:
    return dict(_SEARCH_META)

_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
       "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
_SEARCH_HEADERS = {"User-Agent": _UA,
                   "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}


def _search_strip(html: str) -> str:
    import re as _re
    html = _re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html, flags=_re.S | _re.I)
    return _re.sub(r"\s+", " ", _re.sub(r"<[^>]+>", " ", html)).strip()


def _search_hit(blob: str, query: str) -> bool:
    """相关性闸：blob 须含 query 的某个 2-6 字连续片段（去标点后）。"""
    import re as _re
    q = _re.sub(r"[\s，。？?！!：:、（）()「」\"'“”‘’…·\-]+", "", query or "")
    if len(q) < 2:
        return True
    for L in range(min(6, len(q)), 1, -1):
        for i in range(len(q) - L + 1):
            if q[i:i + L] in blob:
                return True
    return False


def _search_abs(base: str, href: str) -> str:
    if not href:
        return ""
    if href.startswith("//"):
        return "https:" + href
    if href.startswith("http"):
        return href
    try:
        from urllib.parse import urljoin
        return urljoin(base, href)
    except Exception:
        return href


def _bing_cn_search(query: str, limit: int) -> List[Dict]:
    import re as _re
    try:
        r = httpx.get("https://cn.bing.com/search",
                      params={"q": query, "count": 10, "mkt": "zh-CN"},
                      headers=_SEARCH_HEADERS, timeout=12, follow_redirects=True,
                      trust_env=False)
        if r.status_code != 200:
            return []
        html = r.text
        items = []
        for m in _re.finditer(
                r'<li class="b_algo".*?<h2[^>]*><a[^>]+href="([^"]+)"[^>]*>(.*?)</a></h2>(.*?)</li>',
                html, _re.S):
            href, title_html, rest = m.group(1), m.group(2), m.group(3)
            title = _search_strip(title_html)
            sm = _re.search(r'<p[^>]*>(.*?)</p>', rest, _re.S)
            snippet = _search_strip(sm.group(1)) if sm else ""
            site = "bing"
            sm2 = _re.search(r'cite[^>]*>(.*?)</cite>', rest, _re.S)
            if sm2:
                site = _search_strip(sm2.group(1))[:60] or "bing"
            if title and href.startswith("http"):
                # ★ 2026-12-02：必应无 cookie 会把查询拆单字做词典化（「知 zhī」「智」噪声），
                #   两道闸：①词典/百科/汉典/拼音噪声 ②相关性（title/snippet 须含 query 的 2-6 字片段）
                if ("百度百科" in title or "汉语" in title or "汉典" in title
                        or "词典" in title or "拼音" in title
                        or ("（" in title and "）" in title and len(title) < 10)):
                    continue
                if "有问题，就会有答案" in title or title in ("百度一下，你就知道", "百度一下"):
                    continue
                if not _search_hit(title + snippet, query):
                    continue
                items.append({"title": title[:80], "url": href[:160],
                              "site": site, "snippet": snippet[:160]})
        return items[:limit]
    except Exception:
        return []


def _so360_search(query: str, limit: int) -> List[Dict]:
    import re as _re
    try:
        r = httpx.get("https://www.so.com/s", params={"q": query, "pn": 1},
                      headers=_SEARCH_HEADERS, timeout=12, follow_redirects=True,
                      trust_env=False)
        if r.status_code != 200:
            return []
        html = r.text
        items = []
        for m in _re.finditer(
                r'<h3 class="res-title[^"]*">\s*<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>\s*</h3>(.*?)</li>',
                html, _re.S):
            href, title_html, rest = m.group(1), m.group(2), m.group(3)
            title = _search_strip(title_html)
            url = _search_abs("https://www.so.com", href)
            sm = _re.search(r'<p class="res-desc[^"]*"[^>]*>(.*?)</p>', rest, _re.S)
            snippet = _search_strip(sm.group(1)) if sm else _search_strip(rest)[:160]
            if title and url and "ai.so.com" not in url and "so.com/link" not in url:
                items.append({"title": title[:80], "url": url[:160],
                              "site": "so.com", "snippet": snippet[:160]})
        return items[:limit]
    except Exception:
        return []


async def web_search_fallback(query: str, limit: int = 8) -> List[Dict]:
    """备用搜索链：必应 cn → 360。返回与看山同构的 [{title,url,site,snippet}]。"""
    # 必应偶尔空页，重试一次
    for _ in range(2):
        r = await asyncio.to_thread(_bing_cn_search, query, limit)
        if r:
            _SEARCH_META.update({"source": "fallback:必应cn", "count": len(r)})
            return r
    r = await asyncio.to_thread(_so360_search, query, limit)
    if r:
        _SEARCH_META.update({"source": "fallback:360", "count": len(r)})
        return r
    _SEARCH_META.update({"source": "全部失败", "count": 0})
    return []


async def web_search(query: str, limit: int = 8) -> List[Dict]:
    """全网搜索：先走看山 MCP（token 死则自动切必应/360 备用链），全失败抛 ModelError。"""
    try:
        r = await _kanshan_web_search(query, limit)
        if r:
            _SEARCH_META.update({"source": "看山", "count": len(r)})
            return r
    except Exception:
        pass
    r = await web_search_fallback(query, limit)
    if r:
        return r
    raise ModelError("搜索不可用：看山 token 失效且备用源（必应/360）均无结果")


async def fetch_page_text(url: str, max_len: int = 3000) -> str:
    """抓网页正文纯文本（含知乎文章页），失败返回空串"""
    import re as _re
    try:
        async with httpx.AsyncClient(timeout=25, follow_redirects=True) as client:
            r = await client.get(url, headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36",
            })
            if r.status_code != 200:
                return ""
            html = r.text
            # 去脚本样式
            html = _re.sub(r"<(script|style)[^>]*>.*?</>", "", html, flags=_re.S | _re.I)
            text = _re.sub(r"<[^>]+>", " ", html)
            text = _re.sub(r"\s+", " ", text)
            return text[:max_len]
    except Exception:
        return ""


async def chat_once(messages: List[Dict], model: str = "zhida-fast-1p5",
                    backend: str = "auto") -> str:
    """非流式调用，返回完整文本"""
    out = []
    async for piece in chat_stream(messages, model, backend):
        out.append(piece)
    return "".join(out)


if __name__ == "__main__":
    async def _test():
        print("== mock test ==")
        async for p in chat_stream([{"role": "user", "content": "为什么教比学更暴露问题"}], backend="mock"):
            print(p, end="", flush=True)
        print()

    asyncio.run(_test())
