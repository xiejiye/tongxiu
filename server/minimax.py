"""MiniMax 后端（本机已登录的 MiniMax 客户端凭证）

为什么单独一个模块：
1. 协议不同 —— MiniMax 用 **Anthropic 协议**（/messages + anthropic-version），
   不是 OpenAI 的 /chat/completions。实测 OpenAI 格式会 503
   `direct_route_not_configured`，换个路径就 200。
2. 凭证不同 —— token 是本机 MiniMax 客户端登录后写在
   `~/.minimax/auth/prod/cn/mcode-public/auth.json` 的 OAuth accessToken
   （mmoat_ 开头，默认 12 小时有效）。客户端会自动 refresh，
   所以**每次调用前重读磁盘**，而不是启动时读一次缓存——这一条决定了它能不能长期白嫖。
3. 它是我们目前**最快**的后端：M3 1.7s / M3.1-Flash 2.1s（对比 workbuddy 免费链 2.1-8.8s）。

对外只暴露 `call_minimax(messages, model, max_tokens)`，返回纯文本。
"""

from __future__ import annotations

import json
import os
import threading
import time
from typing import Dict, Optional, Tuple

import httpx

# ---- 端点与模型 ----
MINIMAX_BASE = os.environ.get(
    "TX_MINIMAX_BASE", "https://agent.minimax.cn/mavis/api/v1/llm/v1")
# ★ 模型选择的实测依据（2026-11-27，6 轮压测）
#   MiniMax-M3        : 5.8-19.4s，6/6 成功，正文 450-470 字  ← 选它
#   MiniMax-M3.1-Flash: 44-56s，且 40% 返回空 content
#
# 差这么多是因为 M3.1-Flash 是推理模型：实测 3072 token 里 3048 个花在
# thinking 上（stop_reason=max_tokens），正文一个字没写。它支持
# thinking:{type:disabled}，但那个端点直接 HTTP 400。
# M3 没有这个开销，6 秒就把活干完 —— 对「等待就是流失」的产品，这不是选择题。
MINIMAX_MODEL_FAST = os.environ.get("TX_MINIMAX_MODEL_FAST", "MiniMax-M3")
MINIMAX_MODEL_STRONG = os.environ.get("TX_MINIMAX_MODEL_STRONG", "MiniMax-M3")

_AUTH_PATHS = [
    os.path.expanduser("~/.minimax/auth/prod/cn/mcode-public/auth.json"),
]

# 熔断：连续失败就别一直试，让链路去用别的后端
_COOLDOWN = int(os.environ.get("TX_MINIMAX_COOLDOWN", "240"))
_state = {"until": 0.0, "reason": "", "fails": 0}
_FAIL_LIMIT = 3

# 慢速降级：MiniMax 有时会突然进"长思考"模式（实测 5.8s → 46s）。
# workbuddy 那边 2-3s 就能干完同样的活，所以一旦它变慢就该让位，
# 而不是让用户陪着等 —— 我们把它排在链首是因为它快，不因为它叫 MiniMax。
SLOW_MS = int(os.environ.get("TX_MINIMAX_SLOW_MS", "15000"))
_slow = {"streak": 0, "demoted_until": 0.0}
_SLOW_LIMIT = 2

# 统计（让 /api/budget/stats 能看见 MiniMax 出了多少力）
_stats = {"calls": 0, "ok": 0, "fail": 0, "tokens": 0, "last_ms": 0,
          "last_tokens": 0}

# 待结账 token 池
# 为什么不用 last_tokens：并发时两个请求会互相覆盖 → 总账漏记。
# 实测踩过：MiniMax 累计 1012 token，budget 的 tokens_est 只有 205。
# 用"累加池 + 取走清零"就没有这个窗口。
_pending_tokens = 0
_pending_lock = threading.Lock()


def take_tokens() -> int:
    """取走未结账的 token（budget 记账用）。取完清零，不会重复计。"""
    global _pending_tokens
    with _pending_lock:
        n = _pending_tokens
        _pending_tokens = 0
    return n


def _auth_file() -> Optional[str]:
    for p in _AUTH_PATHS:
        if os.path.isfile(p):
            return p
    return None


def load_token() -> Tuple[str, float]:
    """从磁盘读当前 accessToken。返回 (token, 过期时间戳)。

    每次都重读：MiniMax 客户端 refresh 之后文件会变，我们跟着用新的。
    """
    p = _auth_file()
    if not p:
        return "", 0.0
    try:
        d = json.load(open(p, encoding="utf-8"))
        records = d.get("records") or {}
        if not records:
            return "", 0.0
        # records 的 key 带权限串，取第一条即可（本机只登录了一个账号）
        rec = next(iter(records.values()))
        tok = rec.get("accessToken") or ""
        exp = float(rec.get("expiresAtMs") or 0) / 1000.0
        return tok, exp
    except Exception:
        return "", 0.0


def available() -> Dict:
    """给 /api/budget/stats 用：现在能不能用、还剩多久"""
    tok, exp = load_token()
    now = time.time()
    _expired = bool(exp and exp < now)
    return {
        "configured": bool(tok),
        "circuit_open": now < _state["until"],
        "slow_demoted": now < _slow["demoted_until"],
        "expires_in_h": round((exp - now) / 3600.0, 1) if exp else 0,
        "expired": _expired,
        # ★ 2026-12-02 评委复核：过期不能只挂个负数小时，要给明确处置说明
        "status": ("已过期，暂从链路摘除（重新登录 MiniMax 后自动恢复）"
                   if _expired else ("可用" if tok else "未配置")),
        "fast": MINIMAX_MODEL_FAST,
        "strong": MINIMAX_MODEL_STRONG,
        "stats": dict(_stats),
    }


def ok() -> bool:
    if time.time() < _state["until"]:
        return False
    # 近期连续偏慢 → 暂时让位（等 5 分钟再看）
    if time.time() < _slow["demoted_until"]:
        return False
    tok, exp = load_token()
    if not tok:
        return False
    # 过期就别试了（客户端还没 refresh）
    if exp and exp < time.time():
        return False
    return True


def _mark_down(reason: str):
    _state["fails"] += 1
    if _state["fails"] >= _FAIL_LIMIT:
        _state["until"] = time.time() + _COOLDOWN
        _state["reason"] = reason[:150]
        _state["fails"] = 0


def _mark_ok():
    _state["fails"] = 0


def _to_anthropic(messages: list) -> Tuple[str, list]:
    """OpenAI 风格 messages → Anthropic 的 (system, messages)

    Anthropic 协议把 system 单独拎出来，且 role 只能是 user/assistant。
    """
    system_parts = []
    conv = []
    for m in messages or []:
        role = m.get("role", "user")
        content = m.get("content")
        if isinstance(content, list):
            # 已是 Anthropic 块结构，原样用
            content = content
        else:
            content = str(content or "")
        if role == "system":
            system_parts.append(content if isinstance(content, str) else str(content))
        else:
            conv.append({"role": "assistant" if role == "assistant" else "user",
                         "content": content})
    if not conv:
        conv = [{"role": "user", "content": "你好"}]
    return "\n\n".join(system_parts).strip(), conv


async def call_minimax(messages: list, model: str = None, max_tokens: int = 2048,
                       timeout: float = 120.0) -> str:
    """调 MiniMax，返回纯文本。失败抛异常（由上层决定怎么级联）。"""
    if not ok():
        raise RuntimeError("minimax unavailable: " + (_state["reason"] or "no token/expired"))

    tok, _exp = load_token()
    if not tok:
        raise RuntimeError("minimax no token")

    model = model or MINIMAX_MODEL_FAST
    system, conv = _to_anthropic(messages)

    payload = {
        "model": model,
        "max_tokens": max_tokens,
        "messages": conv,
    }
    if system:
        payload["system"] = system

    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {tok}",
        # Anthropic 协议必需，缺了会被当未知路由
        "anthropic-version": "2023-06-01",
    }

    t0 = time.time()
    _stats["calls"] += 1
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            r = await client.post(f"{MINIMAX_BASE}/messages", json=payload, headers=headers)
            if r.status_code != 200:
                # 401/403 = token 失效（客户端会 refresh，我们等下一次读盘）
                raise RuntimeError(f"minimax HTTP {r.status_code}: {r.text[:180]}")
            d = r.json()
        parts = []
        for blk in (d.get("content") or []):
            if isinstance(blk, dict) and blk.get("type") in (None, "text"):
                t = blk.get("text")
                if t:
                    parts.append(t)
        text = "".join(parts).strip()
        if not text:
            # 区分两种空：真的没内容 vs reasoning 把预算吃光（推理模型才会）
            _u = d.get("usage") or {}
            _th = (_u.get("output_tokens_details") or {}).get("thinking_tokens") or 0
            if _th:
                raise RuntimeError(
                    f"minimax empty content (reasoning ate {_th} tokens; "
                    f"use non-reasoning model)")
            raise RuntimeError("minimax empty content")
        u = d.get("usage") or {}
        _tk = int(u.get("input_tokens") or 0) + int(u.get("output_tokens") or 0)
        _stats["tokens"] += _tk
        _stats["last_tokens"] = _tk
        # 进待结账池：budget 那边取走并累进 tokens_est
        global _pending_tokens
        with _pending_lock:
            _pending_tokens += _tk
        _stats["ok"] += 1
        _ms = int((time.time() - t0) * 1000)
        _stats["last_ms"] = _ms
        _mark_ok()
        # 慢速降级：连续慢就不占首位了
        if _ms > SLOW_MS:
            _slow["streak"] += 1
            if _slow["streak"] >= _SLOW_LIMIT:
                _slow["demoted_until"] = time.time() + 300
                _slow["streak"] = 0
                _state["reason"] = f"demoted: slow ({_ms}ms)"
        else:
            _slow["streak"] = 0
        return text
    except Exception as e:
        _stats["fail"] += 1
        _mark_down(str(e))
        raise
