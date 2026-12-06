# -*- coding: utf-8 -*-
"""
认知修炼系统 · Token 合理使用系统
原则：免费优先、看山兜底、缓存去重、预算可见、关键任务才用付费模型。

路由层：
  free    -> hy4free (WorkBuddy 反代免费混元)   成本 0
  kanshan -> zh-hackathon-model-1 (看山积分池)   不花 WorkBuddy
  paid    -> 需显式允许才用（deepseek-v4-pro 等）
  mock    -> 零成本兜底
"""
import os
import asyncio
import time
import hashlib
import threading
from typing import Dict, List, Optional

import httpx

WORKBUDDY_BASE = "http://127.0.0.1:8787/v1"

# ★ 主模型改为非推理模型（2026-11-27 实测后调整）
# 事故原因：原来 FREE_MODEL=hy4free（混元推理模型），它把 token 预算花在
# reasoning_content 上，content 会返回空。实测 20 次连续调用有 2 次空内容（10%），
# 且它排在链首，一空就要重试下一个 → 用户感知为「模型报错」。
# deepseek-v4.1-flash 实测 20/20 有内容、2.6s。
# ★ 2026-11-28 实测重定（用户问「日常可以接混元4啊」）：
#   逐个真实请求测了 8 个模型，结论是混元 4 全系在「对话」场景不可用：
#     hy4flash / hy4std / hy4-preview-exp / hy4-preview-ctrl
#     → content 恒为空，finish_reason=length
#     → 它们把整个 token 预算花在 reasoning_content 的思考链上，
#        还没开始写答案就被截断。max_tokens 抬到 7168 也一样。
#   可用且快的（真实场景：带 system prompt + 期望 3 句回答）：
#     deepseek-v4.1-flash  首字 1.5s / 总 2.0s  质量好
#     deepseek-v4-flash    首字 1.4s / 总 1.7s  质量好
#     glm-5.3-flash        首字 6.5s / 总 12.6s 质量好但慢
#   所以主模型切到 deepseek-v4-flash；混元留在链尾当「万一」。
#   混元一旦恢复产 content，改 TX_FREE_MODEL 即可切回，不烧代码。
FREE_MODEL = os.environ.get("TX_FREE_MODEL", "deepseek-v4-flash")

# 免费层 failover 链：稳定模型在前，推理模型垫底
# 2026-11-27 用户明确指示：「看山和 MiniMax 都接到 Alma 了，省着点用，主要用免费混元」
# 所以混元提到链首；DS/MiniMax 退居备份，只在混元连续失败/空内容时接管。
FREE_CHAIN = [
    m.strip() for m in os.environ.get(
        "TX_FREE_CHAIN",
        "deepseek-v4-flash,deepseek-v4.1-flash,glm-5.3-flash,"
        "hy4flash,hy4std,hy4free"
    ).split(",") if m.strip()
]

# 快速链：只要非推理模型（实测 2-3s vs 推理模型 30-50s）
# 给「找结构/抽字段」这类不需要深度推理的任务用
FAST_CHAIN = os.environ.get(
    "TX_FAST_CHAIN",
    "deepseek-v4-flash,deepseek-v4.1-flash,glm-5.3-flash,hy4flash,hy4std"
).split(",")

# 推理模型名单：这些模型可能把 max_tokens 全花在 reasoning 上导致 content 为空
# 2026-11-27 实测深度负载：hy4flash reasoning 吃 5400 token（content 2/3 为空），
# hy4std 吃 5100+（3/3 空），hy4free 也吃 5400（1/3 空）。
# 原来的名单漏了 hy4flash / hy4std —— 它们现在在链首，必须一起抬高下限。
REASONING_MODELS = {"hy4free", "hy4flash", "hy4flash-free", "hy4std"}
# 实测：deepseek-v4-pro 返回 400（额度/权限问题），deepseek-v4.1-flash 可用且快(2.1s)
PAID_MODEL = os.environ.get("TX_PAID_MODEL", "deepseek-v4.1-flash")
ZH_MODEL = "zh-hackathon-model-1"

# ---- MiniMax（本机客户端凭证，Anthropic 协议）----
# 实测最快：M3 1.7s / M3.1-Flash 2.1s，比 workbuddy 免费链还快
# 放在免费链最前面：同样一份活，能 2s 出结果就不该等 8s
MINIMAX_FIRST = os.environ.get("TX_MINIMAX_FIRST", "0") == "1"

# 任务分级 -> 默认层
TIER_MODEL = {
    "ask_light": FREE_MODEL,
    "judge_light": FREE_MODEL,
    "ask_mid": FREE_MODEL,
    "judge_mid": FREE_MODEL,
    "ask_heavy": FREE_MODEL,
    "judge_heavy": FREE_MODEL,   # 关键判卷也用免费，质量不够再手动切
    "breakdown": FREE_MODEL,
    "stance": FREE_MODEL,
    "mindmap": FREE_MODEL,
    "chat": FREE_MODEL,
}

PAID_TASKS = set()  # 显式加入才用付费模型（如 {"judge_heavy"}）

# ---- 付费模型的日配额（省着用） ----
PAID_DAILY_LIMIT = int(os.environ.get("TX_PAID_DAILY_LIMIT", "30"))
_paid_today = {"date": None, "count": 0}

# 免费层熔断：连续失败达到阈值后，冷却期内直接走本地兜底（不让用户干等）
FREE_FAIL_LIMIT = int(os.environ.get("TX_FREE_FAIL_LIMIT", "6"))
FREE_COOLDOWN = int(os.environ.get("TX_FREE_COOLDOWN", "45"))   # 秒
_free_fail = {"count": 0, "until": 0.0}

# 看山熔断：账号异常（429/200108）时短期跳过，避免每次都白等
KANSHAN_COOLDOWN = int(os.environ.get("TX_KANSHAN_COOLDOWN", "300"))
_kanshan_down = {"until": 0.0, "reason": ""}


def _kanshan_ok() -> bool:
    return time.time() >= _kanshan_down["until"]


def _kanshan_mark_down(reason: str = ""):
    with _lock:
        _kanshan_down["until"] = time.time() + KANSHAN_COOLDOWN
        _kanshan_down["reason"] = reason[:120]


def _free_circuit_open() -> bool:
    return time.time() < _free_fail["until"]


def _free_fail_inc():
    with _lock:
        _free_fail["count"] += 1
        if _free_fail["count"] >= FREE_FAIL_LIMIT:
            _free_fail["until"] = time.time() + FREE_COOLDOWN
            _free_fail["count"] = 0


def _free_fail_reset():
    with _lock:
        _free_fail["count"] = 0

# 需要高质量的关键任务：免费输出不合格时自动升级
QUALITY_CRITICAL = {"judge_heavy", "breakdown", "mindmap"}


def _paid_quota_ok() -> bool:
    """检查今日付费额度是否还有余"""
    import datetime
    today = datetime.date.today().isoformat()
    with _lock:
        if _paid_today["date"] != today:
            _paid_today["date"] = today
            _paid_today["count"] = 0
        return _paid_today["count"] < PAID_DAILY_LIMIT


def _use_paid():
    with _lock:
        _paid_today["count"] += 1


def paid_quota() -> dict:
    import datetime
    today = datetime.date.today().isoformat()
    with _lock:
        used = _paid_today["count"] if _paid_today["date"] == today else 0
    return {"used": used, "limit": PAID_DAILY_LIMIT, "remaining": PAID_DAILY_LIMIT - used}


def _looks_bad(text: str) -> bool:
    """判断免费模型输出是否不合格（需要升级到 DS）"""
    if not text or len(text.strip()) < 8:
        return True
    # 明显没回答
    bad_markers = ["暂不可用", "（模型", "抱歉", "无法回答", "I cannot"]
    if any(m in text for m in bad_markers):
        return True
    return False

# 统计
_stats = {"calls": 0, "free": 0, "kanshan": 0, "zhida": 0, "paid": 0, "mock": 0,
          "minimax": 0, "minimax_fail": 0,
          "cache_hits": 0, "errors": 0, "tokens_est": 0,
          "fallback_used": 0, "started": time.time()}
_cache: Dict[str, tuple] = {}
_lock = threading.Lock()
CACHE_TTL = int(os.environ.get("TX_CACHE_TTL", "3600"))  # 默认 1 小时

# ---- 知乎官方直答 & 云端 OpenAI 兼容大模型（SCF 云端主力）----
ZHIDA_FAST_MODEL = os.environ.get("TX_ZHIDA_FAST_MODEL", "zhida-fast-1p5")
ZHIDA_DEEP_MODEL = os.environ.get("TX_ZHIDA_DEEP_MODEL", "zhida-thinking-1p5")
ZHIDA_DEEP_TASKS = {"depth_read", "insight_chain", "fav_chain", "insight_gaps", "extensions"}
ZHIDA_DAILY_CAP = int(os.environ.get("TX_ZHIDA_CAP", "95"))
_zhida_day = {"date": "", "used": 0}
_zhida_down = {"until": 0.0, "reason": ""}


def _cloud_openai_cfg() -> tuple:
    """读取云端 OpenAI 兼容配置（如智谱 GLM-4-Flash / DeepSeek / 混元 / 硅基流动）。
    只要配了 TX_OPENAI_KEY 且 base 不是本机 127.0.0.1，即视作可用云端主力。
    """
    try:
        from models import _get_openai_cfg
        base, key, model = _get_openai_cfg()
    except Exception:
        base = (os.environ.get("TX_OPENAI_BASE") or "").strip().rstrip("/")
        key = (os.environ.get("TX_OPENAI_KEY") or "").strip()
        model = (os.environ.get("TX_OPENAI_MODEL") or FREE_MODEL).strip()
    if key and base and "127.0.0.1" not in base and "localhost" not in base:
        return base, key, model
    return "", "", ""


def _cloud_openai_ready() -> bool:
    base, key, _ = _cloud_openai_cfg()
    return bool(base and key)


async def _cloud_openai_call(messages: list, max_tokens: int = 2048,
                             timeout: float = 15.0, total_budget: float = 16.0) -> str:
    """调用云端 OpenAI 兼容接口（带 Bearer 鉴权、硬时间预算防叠罗汉超时与真实 token 统计）。"""
    base, key, model = _cloud_openai_cfg()
    if not (base and key):
        return ""
    candidates = [model]
    if "bigmodel.cn" in base:
        for alt in ("glm-4-flash", "glm-4-flash-250414", "glm-4-flashx"):
            if alt not in candidates:
                candidates.append(alt)
    candidates = candidates[:2]
    deadline = time.monotonic() + max(3.0, total_budget)

    for m in candidates:
        rem = deadline - time.monotonic()
        if rem < 2.2:
            break
        per_to = min(timeout, rem)
        _t0 = time.time()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(per_to, connect=min(3.5, per_to))) as client:
                r = await client.post(
                    f"{base}/chat/completions",
                    headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
                    json={"model": m, "messages": messages, "stream": False, "max_tokens": max_tokens},
                )
                if r.status_code != 200:
                    _health_rec(f"cloud:{m}", False, (time.time() - _t0) * 1000)
                    with _lock:
                        _stats["last_fallback_model"] = f"cloud-http-{r.status_code}:{m}"
                    continue
                d = r.json()
                txt = ((d.get("choices") or [{}])[0].get("message", {}).get("content", "") or "").strip()
                if not txt:
                    _health_rec(f"cloud:{m}", False, (time.time() - _t0) * 1000)
                    continue
                tok = int((d.get("usage") or {}).get("total_tokens") or 0)
                if not tok:
                    in_c = sum(len(str(mm.get("content") or "")) for mm in messages)
                    tok = max(1, (in_c + len(txt)) // 2)
                _free_fail_reset()
                _health_rec(f"cloud:{m}", True, (time.time() - _t0) * 1000)
                with _lock:
                    _stats["free"] += 1
                    _stats["tokens_est"] += tok
                    _stats["last_fallback_model"] = f"cloud:{m}"
                return txt
        except Exception as _ce:
            _health_rec(f"cloud:{m}", False, (time.time() - _t0) * 1000)
            with _lock:
                _stats["last_fallback_model"] = f"cloud-err:{type(_ce).__name__}:{m}"
            continue
    return ""


def _zhida_quota_left() -> int:
    today = time.strftime("%Y-%m-%d")
    with _lock:
        if _zhida_day["date"] != today:
            _zhida_day["date"] = today
            _zhida_day["used"] = 0
        return ZHIDA_DAILY_CAP - _zhida_day["used"]


def _zhida_quota_use() -> None:
    today = time.strftime("%Y-%m-%d")
    with _lock:
        if _zhida_day["date"] != today:
            _zhida_day["date"] = today
            _zhida_day["used"] = 0
        _zhida_day["used"] += 1


def _zhida_available() -> bool:
    if time.time() < _zhida_down["until"]:
        return False
    if _zhida_quota_left() <= 0:
        return False
    try:
        from models import _get_zhihu_secret
        return bool(_get_zhihu_secret())
    except Exception:
        return bool(os.environ.get("ZHIHU_ACCESS_SECRET", "").strip())


def _is_cloud_zhida() -> bool:
    """云端 SCF 且未配置外部云端 API Key 时，直走知乎直答（已配置云端 Key 则云端 Key 优先，保护直答 2 次/天额度）。"""
    if _cloud_openai_ready():
        return False
    if not _zhida_available():
        return False
    if os.environ.get("TX_PREFER_ZHIDA") == "1":
        return True
    if (os.environ.get("TENCENTCLOUD_RUNENV")
            or os.environ.get("SCF_FUNCTIONNAME")
            or os.environ.get("SCF_RUNTIME")):
        return True
    return False


def _zhida_model_for(task: str) -> str:
    return ZHIDA_DEEP_MODEL if task in ZHIDA_DEEP_TASKS else ZHIDA_FAST_MODEL


def record_zhida(tokens: int = 0, model: str = "") -> None:
    """供 models.chat_stream 记录直答流式调用，让技术透明度账本真实反映直答消耗。"""
    _zhida_quota_use()
    with _lock:
        _stats["calls"] += 1
        _stats["zhida"] = _stats.get("zhida", 0) + 1
        _stats["tokens_est"] += max(0, int(tokens or 0))
        if model:
            _stats["last_fallback_model"] = f"zhida:{model}"


def record_external_chat(tokens: int = 0) -> None:
    """供 models.chat_stream 记录云端/本机 OpenAI 流式对话消耗。"""
    with _lock:
        _stats["calls"] += 1
        _stats["free"] += 1
        _stats["tokens_est"] += max(0, int(tokens or 0))


async def _zhida_budget_call(messages: list, task: str = "chat", fallback: bool = False) -> str:
    """调用知乎官方直答（遇到 429 额度耗尽立刻熔断 10 分钟；兜底模式硬控 9s 防超时）。"""
    if not _zhida_available():
        return ""
    from models import zhida_call
    if fallback:
        models_to_try = [ZHIDA_FAST_MODEL]
    else:
        primary = _zhida_model_for(task)
        models_to_try = [primary] if primary == ZHIDA_FAST_MODEL else [primary, ZHIDA_FAST_MODEL]
    for _m in models_to_try:
        _t0 = time.time()
        _to = 6.0 if fallback else (18.0 if _m == ZHIDA_DEEP_MODEL else 12.0)
        try:
            _txt, _tok = await zhida_call(messages, model=_m, timeout=_to)
            if _txt and len(_txt.strip()) >= 4:
                _zhida_quota_use()
                _health_rec(_m, True, (time.time() - _t0) * 1000)
                with _lock:
                    _stats["zhida"] = _stats.get("zhida", 0) + 1
                    _stats["tokens_est"] += _tok
                    _stats["last_fallback_model"] = f"zhida:{_m}"
                return _txt.strip()
            _health_rec(_m, False, (time.time() - _t0) * 1000)
        except Exception as _ze:
            _msg = str(_ze)
            _health_rec(_m, False, (time.time() - _t0) * 1000)
            with _lock:
                _stats["last_fallback_model"] = f"zhida-err:{_msg[:40]}"
            if "429" in _msg or "quota" in _msg.lower():
                _zhida_down["until"] = time.time() + 600
                _zhida_down["reason"] = "quota_exhausted"
                return ""
    return ""


def _key(task: str, messages: list, requested: str = "auto") -> str:
    """缓存 key 必须带 backend 维度

    为什么：L3/L4 竞速会同时发 free 和 kanshan 两个请求，
    如果 key 不含 backend，第二个请求会直接命中第一个的缓存 → 竞速失效。
    """
    raw = (requested + "|" + task + "|"
           + "|".join(m.get("content", "")[:2000] for m in messages))
    return hashlib.md5(raw.encode()).hexdigest()


def cache_get(task: str, messages: list, requested: str = "auto"):
    k = _key(task, messages, requested)
    with _lock:
        hit = _cache.get(k)
        if hit and time.time() - hit[0] < CACHE_TTL:
            _stats["cache_hits"] += 1
            return hit[1]
    return None


def cache_put(task: str, messages: list, value, requested: str = "auto"):
    with _lock:
        _cache[_key(task, messages, requested)] = (time.time(), value)


# ============ 模型健康巡检 ============

# 每个模型的健康记录：{model: {"ok": n, "fail": n, "last_fail": ts, "last_ms": ms}}
_MODEL_HEALTH: Dict[str, Dict] = {}


def _health_rec(model: str, ok: bool, ms: float = 0.0):
    """记录一次调用结果"""
    with _lock:
        h = _MODEL_HEALTH.setdefault(
            model, {"ok": 0, "fail": 0, "last_fail": 0.0, "last_ms": 0.0})
        if ok:
            h["ok"] += 1
            h["last_ms"] = ms
        else:
            h["fail"] += 1
            h["last_fail"] = time.time()


def health_snapshot() -> Dict:
    """当前各模型健康状态（供 /api/models/health 用）"""
    now = time.time()
    out = {}
    with _lock:
        items = {k: dict(v) for k, v in _MODEL_HEALTH.items()}
    for m, h in items.items():
        total = h["ok"] + h["fail"]
        rate = h["ok"] / total if total else 1.0
        # 最近 5 分钟内有失败且成功率 <60% → 判定为 degraded
        recent_fail = h["last_fail"] > 0 and (now - h["last_fail"] < 300)
        out[m] = {
            "calls": total, "ok": h["ok"], "fail": h["fail"],
            "success_rate": round(rate, 3),
            "last_ms": h["last_ms"],
            "degraded": bool(recent_fail and rate < 0.6),
        }
    return out


def healthy_chain(chain: List[str]) -> List[str]:
    """按健康状态重排链路：degraded 的排到最后

    为什么在运行时重排而不是写死顺序：
    模型可用性是会变的（今天 hy4free 空内容率 10%，明天可能恢复）。
    写死顺序意味着每次都要人工排查；按实测成功率动态排，服务能自愈。
    """
    snap = health_snapshot()
    def score(m):
        h = snap.get(m)
        if not h:
            return (0, 0)          # 没历史 → 优先试（可能是新模型）
        if h["degraded"]:
            return (2, -h["success_rate"])   # 降级 → 排最后
        return (1, -h["success_rate"])
    return sorted(chain, key=score)


def stats() -> Dict:
    with _lock:
        d = dict(_stats)
    d["uptime_s"] = int(time.time() - d.pop("started"))
    d["cache_entries"] = len(_cache)
    d["paid_quota"] = paid_quota()
    d["free_circuit_open"] = _free_circuit_open()
    # 排障字段：空内容次数 + 当前链路（模型挂了好定位）
    d.setdefault("empty_content", 0)
    d["free_model"] = FREE_MODEL
    d["kanshan_quota_left"] = _kanshan_quota_left()
    d["kanshan_daily_cap"] = KANSHAN_DAILY_CAP
    d["zhida_quota_left"] = _zhida_quota_left()
    d["zhida_daily_cap"] = ZHIDA_DAILY_CAP
    d["cloud_zhida"] = _is_cloud_zhida()
    d["cloud_openai"] = _cloud_openai_ready()
    d["free_chain"] = FREE_CHAIN
    # MiniMax 的真实状态（token 还剩多久、熔断与否、出了多少力）
    try:
        import minimax as _mm
        d["minimax"] = _mm.available()
    except Exception:
        pass
    return d


def reset_stats():
    with _lock:
        for k in ["calls", "free", "kanshan", "zhida", "paid", "mock", "cache_hits", "errors", "tokens_est", "fallback_used", "empty_content"]:
            _stats[k] = 0


def _eff_max_tokens(model: str, max_tokens: int) -> int:
    """推理模型要额外留额度给 reasoning_content，否则 content 会是空串

    实测：hy4free 在 max_tokens=512 时约 10% 概率返回空 content，
    因为额度全被 reasoning 吃掉。抬到 1024 以上基本不再出现。
    """
    if model in REASONING_MODELS:
        # 深度 prompt 下 reasoning 稳定吃 5000-6500 token，
        # 低于 7168 就会出现「HTTP 200 但 content 空」
        return max(max_tokens, 7168)
    return max_tokens


async def _free_chain_call(messages: list, max_tokens: int = 2048,
                          fast: bool = False, task: str = "chat") -> str:
    """沿免费 failover 链依次尝试，返回第一个有内容的回复

    Args:
        fast: True 用快速链（非推理模型优先）。
              不需要深度推理的任务（找结构/抽字段）用它，实测快 10 倍。
    """
    # ★ 优先 1：已配置云端 OpenAI 兼容 API（如智谱免费 glm-4-flash / DeepSeek），云端零额度焦虑
    if _cloud_openai_ready():
        _ct = await _cloud_openai_call(messages, max_tokens=max_tokens)
        if _ct:
            return _ct
    # ★ 优先 2：无外部云端 Key 时的云端 SCF，直走知乎官方直答（不白撞本机 127.0.0.1:8787）
    if _is_cloud_zhida():
        _zt = await _zhida_budget_call(messages, task=task)
        if _zt:
            return _zt
    # ★ MiniMax 优先（最快，且不消耗 workbuddy 积分）
    # 这是用户的核心诉求：workbuddy 积分要见底了，能白嫖的先白嫖
    if MINIMAX_FIRST:
        try:
            import minimax as _mm
            if _mm.ok():
                _txt = await _mm.call_minimax(
                    messages,
                    model=_mm.MINIMAX_MODEL_FAST,
                    max_tokens=max_tokens,
                    timeout=90.0 if fast else 150.0,
                )
                if _txt:
                    with _lock:
                        _stats["minimax"] += 1
                        # ★ MiniMax 的 token 也要进总账：它接管了绝大多数调用，
                        #   不记的话 /api/budget/stats 的 tokens_est 永远是 0，
                        #   看起来像"没有消耗"，实际是"看不见消耗"（E2E 抓到过）
                        _stats["tokens_est"] += _mm.take_tokens()
                    return _txt
        except Exception as _me:
            # MiniMax 挂了不阻断，继续走 workbuddy 链
            with _lock:
                _stats["minimax_fail"] = _stats.get("minimax_fail", 0) + 1
                _stats["last_fallback_model"] = f"minimax->wb ({str(_me)[:44]})"

    chain = (FAST_CHAIN if fast else FREE_CHAIN) or [FREE_MODEL]
    if _free_circuit_open():
        chain = chain[-2:]
    # ★ 自愈：按实测成功率重排，degraded 的排最后
    # 这样某个模型开始出问题时会自动被后续请求绕开，不需要人工改代码
    chain = healthy_chain(chain)
    last_err = ""
    for _m in chain:
        _t0 = time.time()
        # ★ 混元是推理模型，偶尔会陷入 100s+ 的长思考（实测 132s）。
        #   演示时用户早走了。给混元 25s 硬超时，超时就让链里下一个接管；
        #   其它模型保持 90s。省 token 不能以"用户等到天荒地老"为代价。
        _to = 25.0 if str(_m).startswith("hy") else 90.0
        try:
            async with httpx.AsyncClient(timeout=_to) as client:
                r = await client.post(f"{WORKBUDDY_BASE}/chat/completions", json={
                    "model": _m, "messages": messages,
                    "stream": False,
                    "max_tokens": _eff_max_tokens(_m, max_tokens),
                })
                if r.status_code != 200:
                    last_err = f"{_m} HTTP {r.status_code}"
                    _health_rec(_m, False, (time.time() - _t0) * 1000)
                    continue
                d = r.json()
                _t = (d.get("choices", [{}])[0]
                      .get("message", {}).get("content", "") or "").strip()
                # 空内容特殊处理：推理模型偶尔把额度全花在 reasoning 上
                # 只重试同模型一次（抬高 token 后基本不再出现），再空就换下一个
                if not _t and _m in REASONING_MODELS:
                    r2 = await client.post(f"{WORKBUDDY_BASE}/chat/completions", json={
                        "model": _m, "messages": messages,
                        "stream": False, "max_tokens": max(_eff_max_tokens(_m, max_tokens), 2560),
                    })
                    if r2.status_code == 200:
                        d = r2.json()
                        _t = (d.get("choices", [{}])[0]
                              .get("message", {}).get("content", "") or "").strip()
                if not _t:
                    last_err = f"{_m} empty"
                    _health_rec(_m, False, (time.time() - _t0) * 1000)
                    with _lock:
                        _stats["empty_content"] = _stats.get("empty_content", 0) + 1
                    continue
                _free_fail_reset()
                _health_rec(_m, True, (time.time() - _t0) * 1000)
                with _lock:
                    _stats["free"] += 1
                    _stats["tokens_est"] += (d.get("usage") or {}).get("total_tokens", 0)
                    _stats["fallback_used"] += 1
                    _stats["last_fallback_model"] = _m
                return _t
        except Exception as e:
            last_err = f"{_m} {type(e).__name__}"
            _health_rec(_m, False, (time.time() - _t0) * 1000)
            continue
    _free_fail_inc()
    # ★ 最后防线 1：免费链全挂（空内容/超时/熔断）时，试一次 MiniMax。
    #   兜底永远允许，即使 MINIMAX_FIRST=0（默认非链首）
    try:
        import minimax as _mm
        if _mm.ok():
            _txt = await _mm.call_minimax(messages, max_tokens=max_tokens, timeout=60.0)
            if _txt:
                with _lock:
                    _stats["minimax"] += 1
                    _stats["last_fallback_model"] = "free_exhausted->minimax"
                return _txt
    except Exception:
        with _lock:
            _stats["minimax_fail"] = _stats.get("minimax_fail", 0) + 1
    # ★ 最后防线 2：云端/任意无本机中继环境，自动回落知乎官方直答，绝不直接退回假 Mock
    if _zhida_available():
        _zt = await _zhida_budget_call(messages, task=task, fallback=True)
        if _zt:
            with _lock:
                _stats["fallback_used"] += 1
            return _zt
    return ""


# 看山可用性说明（2026-11-27 实测）：
#   model-2 5.3s / model-1 8.6s 均 200，之前记录的 429 已恢复
# 但实测看山比免费链慢 1.4 倍（74s vs 52s），所以**不做默认首选**，
# 只在「用户已经决定深入」的场景（L3/L4）用它 —— 那时他愿意等，也更在乎质量。
# 分层策略在 engine.depth_read 里按 layer 决定，这里只保留显式请求。
# ★ 分级策略（2026-11-28 恢复）：看山 = 比赛资源，用在"用户愿意等、也更在乎质量"的环节。
#   实测看山 9.2s 返回、质量明显优于免费 flash 模型。但积分有限，必须设上限。
#   高价值任务走看山；日常判卷/轻问答继续免费，失败自动回落。
KANSHAN_PREFERRED_TASKS: set = {
    "depth_read",        # 深读精讲 —— 用户愿意等，最吃模型质量
    "insight_chain",     # 认知链洞察 —— 跨文章连接，评委核心看点
    "fav_chain",         # 冷启动收藏夹洞察链（engine.favorites_chain 的真实 task 名）
    "extensions",        # 更高维度延伸解读 —— "颅内高潮"那一层
    "insight_gaps",      # 认知缺口诊断
    "judge_heavy",       # 重档判卷（不是轻/中档）
}

# 每日看山配额：超过后自动回落免费（防演示当天烧光积分）
KANSHAN_DAILY_CAP = int(os.environ.get("TX_KANSHAN_CAP", "120"))
# 演示可用性：看山超时就回落免费，不让评委干等
KANSHAN_FIRST_TOKEN_TIMEOUT = float(os.environ.get("TX_KANSHAN_FIRST_TOKEN", "25"))
KANSHAN_TOTAL_TIMEOUT = float(os.environ.get("TX_KANSHAN_TOTAL", "45"))
_kanshan_day = {"date": "", "used": 0}


def _kanshan_quota_left() -> int:
    """今天还能用几次看山。跨天自动重置。"""
    today = time.strftime("%Y-%m-%d")
    with _lock:
        if _kanshan_day["date"] != today:
            _kanshan_day["date"] = today
            _kanshan_day["used"] = 0
        return KANSHAN_DAILY_CAP - _kanshan_day["used"]


def _kanshan_quota_use() -> None:
    with _lock:
        _kanshan_day["used"] += 1


def resolve_model(task: str, requested: str = "auto") -> tuple:
    """返回 (backend, model)"""
    if requested in ("mock",):
        return "mock", "mock"
    if _cloud_openai_ready() and requested not in ("zhida",):
        _, _, _cm = _cloud_openai_cfg()
        return "cloud_openai", _cm
    if requested == "zhida" or _is_cloud_zhida():
        return "zhida", _zhida_model_for(task)
    if requested == "kanshan":
        # ★ 兼容降级（2026-11-28）：用户要求看山省着用，已退出常态链路。
        #   但大量历史测试/E2E 仍写 backend="kanshan"（16+ 处），
        #   每次都真发看山 → 单步 200s 超时 → E2E 卡 1064s。
        #   默认把 kanshan 当"高质量档"别名映射到免费链；
        #   真要测看山链路本身时设 TX_ALLOW_KANSHAN=1。
        if os.environ.get("TX_ALLOW_KANSHAN", "0") == "1":
            return "kanshan", ZH_MODEL
        return "openai", FREE_MODEL
    if requested == "minimax":
        return "minimax", "minimax-fast"
    if (requested in ("auto", None) and task in KANSHAN_PREFERRED_TASKS
            and _kanshan_ok() and _kanshan_quota_left() > 0):
        return "kanshan", ZH_MODEL
    if requested == "paid" or task in PAID_TASKS:
        return "openai", PAID_MODEL
    if requested == "free":
        return "openai", FREE_MODEL
    # 默认：免费优先
    return "openai", TIER_MODEL.get(task, FREE_MODEL)


def allow_paid_for(task: str, enable: bool = True):
    if enable:
        PAID_TASKS.add(task)
    else:
        PAID_TASKS.discard(task)


async def call(messages: list, task: str = "chat", requested: str = "auto",
               max_tokens: int = 2048) -> str:
    """统一调用入口：免费优先 + 缓存 + 预算统计"""
    cached = cache_get(task, messages, requested)
    if cached:
        return cached

    backend, model = resolve_model(task, requested)
    # 真的要用看山了才扣配额（resolve 里只是判断"能不能用"）
    if backend == "kanshan":
        _kanshan_quota_use()
    with _lock:
        _stats["calls"] += 1

    text = ""
    try:
        if backend == "mock":
            text = "（演示模式）说得不错。卡壳的地方，就是你的知识边界。"
            with _lock:
                _stats["mock"] += 1
        elif backend == "cloud_openai":
            text = await _cloud_openai_call(messages, max_tokens=max_tokens, timeout=15.0, total_budget=16.0)
            if not text and _zhida_available():
                text = await _zhida_budget_call(messages, task=task, fallback=True)
            if not text:
                raise RuntimeError("cloud_openai unavailable")
        elif backend == "zhida":
            text = await _zhida_budget_call(messages, task=task)
            if not text and _cloud_openai_ready():
                text = await _cloud_openai_call(messages, max_tokens=max_tokens)
            if not text:
                raise RuntimeError("zhida empty or unavailable")
        elif backend == "minimax":
            import minimax as _mm
            try:
                text = await _mm.call_minimax(messages, max_tokens=max_tokens)
                with _lock:
                    _stats["minimax"] += 1
                    _stats["tokens_est"] += _mm.take_tokens()
            except Exception as _me:
                with _lock:
                    _stats["last_fallback_model"] = f"minimax->free ({str(_me)[:40]})"
                text = await _free_chain_call(messages, max_tokens)
        elif backend == "kanshan":
            if not _kanshan_ok():
                raise RuntimeError("kanshan circuit open: " + _kanshan_down["reason"])
            from models import _kanshan_chat
            # ★ 演示可用性护栏（2026-11-28）：看山实测 9~88s 不等。
            #   评委不会为一个洞察等 90 秒。给两层保护：
            #   ① 首个字 25s 内没出来 → 直接放弃，回落免费
            #   ② 总时长 45s 硬上限 → 拿到部分结果也收，不干等
            #   这两层只在"慢"时触发；看山正常 9~25s 时体验完全不受影响。
            async def _kanshan_guarded():
                """用 wait_for 做真超时，而不是在协程里自查时间——后者拦不住
                "一个 chunk 都不来"的挂起（永远进不了循环体）。"""
                agen = _kanshan_chat(messages, True, model)
                try:
                    while True:
                        try:
                            piece = await asyncio.wait_for(
                                agen.__anext__(),
                                timeout=KANSHAN_FIRST_TOKEN_TIMEOUT if not _buf[0]
                                        else KANSHAN_TOTAL_TIMEOUT)
                        except StopAsyncIteration:
                            return
                        except asyncio.TimeoutError:
                            raise RuntimeError(
                                "kanshan slow: " + ("first_token" if not _buf[0] else "total"))
                        _buf[0].append(piece)
                finally:
                    try:
                        await agen.aclose()
                    except Exception:
                        pass

            _buf = ([],)
            _slow = ""
            try:
                await _kanshan_guarded()
                text = "".join(_buf[0])
                if len(text.strip()) < 20:
                    raise RuntimeError("kanshan slow: empty")
                with _lock:
                    _stats["kanshan"] += 1
            except Exception as _ke:
                text = "".join(_buf[0])
                _msg = str(_ke)
                if "slow" in _msg:
                    # 慢不是坏——不标记 down，只这次回落
                    with _lock:
                        _stats["last_fallback_model"] = f"kanshan-slow->free"
                else:
                    _kanshan_mark_down(_msg)
                # ★ 看山挂了/慢了都不能直接放弃——级联到免费链
                _tail = await _free_chain_call(messages, max_tokens, task=task)
                # 已经拿到部分看山内容时，保留它 + 补免费链结论
                text = (text + chr(10) + _tail) if text.strip() else _tail
        else:
            # 付费模型：先试一次，失败就级联到免费链
            # 为什么不直接 raise：用户不该为「付费模型抽风」看到「连不上模型」
            if model != FREE_MODEL:
                # 需要快速响应的任务给短超时：超了立刻走免费快速链
                # （洞察链等 180s 用户早跑了，45s 内必须有结果）
                _fast_tasks = {"insight_chain", "extensions", "insight_gaps", "fav_chain"}
                _timeout = 40 if task in _fast_tasks else 180
                try:
                    async with httpx.AsyncClient(timeout=_timeout) as client:
                        r = await client.post(f"{WORKBUDDY_BASE}/chat/completions", json={
                            "model": model, "messages": messages,
                            "stream": False, "max_tokens": max_tokens,
                        })
                        if r.status_code != 200:
                            raise RuntimeError(f"HTTP {r.status_code}: {r.text[:150]}")
                        d = r.json()
                        text = (d.get("choices", [{}])[0]
                                .get("message", {}).get("content", "") or "").strip()
                        if text:
                            with _lock:
                                _stats["tokens_est"] += (d.get("usage") or {}).get("total_tokens", 0)
                                _stats["paid"] += 1
                        else:
                            raise RuntimeError("paid empty content")
                except Exception as _pe:
                    # 级联：付费挂了用免费顶上，总比给用户看兜底强
                    with _lock:
                        _stats["last_fallback_model"] = f"paid->free ({str(_pe)[:40]})"
                    text = await _free_chain_call(messages, max_tokens)
            else:
                # 免费层：统一走 _free_chain_call（内部含 MiniMax 优先 + 健康重排）
                # ★ 为什么删掉这里的 40 行内联循环：原来有两份重复实现，
                #   只有 _free_chain_call 接了 MiniMax，这条内联路径绕过了它 →
                #   MiniMax calls 一直是 0（明明能白嫖却没用上）。
                #   重复的 fallback 逻辑是 bug 温床，合成一份才是对的。
                _fast_tasks = {"insight_chain", "extensions", "insight_gaps", "fav_chain"}
                text = await _free_chain_call(
                    messages, max_tokens, fast=(task in _fast_tasks), task=task)
                if not text:
                    raise RuntimeError("free chain exhausted")
    except Exception as _e:
        with _lock:
            _stats["errors"] += 1
        _free_fail_inc()
        # 第一层降级：kanshan 挂了 -> 立刻试免费混元（不停在这里）
        if backend == "kanshan":
            try:
                async with httpx.AsyncClient(timeout=60) as client:
                    r = await client.post(f"{WORKBUDDY_BASE}/chat/completions", json={
                        "model": FREE_MODEL, "messages": messages,
                        "stream": False, "max_tokens": max_tokens,
                    })
                    if r.status_code == 200:
                        _d = r.json()
                        _t = (_d.get("choices", [{}])[0]
                              .get("message", {}).get("content", "") or "")
                        if _t.strip():
                            text = _t
                            with _lock:
                                _stats["free"] += 1
                                _stats["tokens_est"] += (_d.get("usage") or {}).get("total_tokens", 0)
                                _stats["fallback_used"] += 1
            except Exception:
                pass
        if not text:
            # 第二层降级：连免费层都不行 -> 有意义的本地兜底
            text = ("（现在连不上模型）不过验证不等人——"
                    "先用你自己的话把这篇文章的核心讲一遍，"
                    "讲不通的地方就是你没懂的地方。")
            with _lock:
                _stats["mock"] += 1

    # 自动升级：关键任务 + 免费输出不合格 + 还有付费额度 -> 用 DS 重跑一次
    if backend == "openai" and model == FREE_MODEL and task in QUALITY_CRITICAL             and _looks_bad(text) and _paid_quota_ok():
        try:
            async with httpx.AsyncClient(timeout=240) as client:
                r = await client.post(f"{WORKBUDDY_BASE}/chat/completions", json={
                    "model": PAID_MODEL, "messages": messages,
                    "stream": False, "max_tokens": max_tokens,
                })
                if r.status_code == 200:
                    d = r.json()
                    alt = d.get("choices", [{}])[0].get("message", {}).get("content", "") or ""
                    if not _looks_bad(alt):
                        text = alt
                        _use_paid()
                        with _lock:
                            _stats["paid"] += 1
                            _stats["tokens_est"] += d.get("usage", {}).get("total_tokens", 0)
        except Exception:
            pass

    # ★ 只缓存「有用的」结果。失败/兜底内容缓存 1 小时会让功能看起来坏了——
    # 用户点「再深一层」拿到一句「连不上模型」，然后一小时都好不了。
    if _cacheable(text):
        cache_put(task, messages, text, requested)
    return text


def _cacheable(text: str) -> bool:
    """判断这个结果值不值得缓存"""
    if not text or len(text.strip()) < 30:
        return False
    BAD = ("现在连不上模型", "模型暂不可用", "free chain exhausted", "（演示模式）")
    if any(b in text for b in BAD):
        return False
    return True
